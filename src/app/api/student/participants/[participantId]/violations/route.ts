import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, finalizeParticipant } from '@/lib/services/participant';
import { loadViolationTypes } from '@/lib/violations';
import { publish } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';
import { env } from '@/lib/env';
import {
  APP_BACKGROUND,
  applyAppExitTolerance,
  dedupFirstPerType,
  dropRecentTypes,
  effectiveOccurredAt,
  planAppExits,
  type AppExitRow,
} from '@/lib/violation-dedup';
import { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** Baris DB → jangkar; durationMs dibaca dari metadata (disimpan oleh toRow). */
function toAppExitRow(row: { id: bigint; occurredAt: Date; metadata: Prisma.JsonValue }): AppExitRow {
  const meta = row.metadata;
  const duration =
    meta && typeof meta === 'object' && !Array.isArray(meta) && typeof meta.durationMs === 'number'
      ? meta.durationMs
      : null;
  return { id: row.id, occurredAt: row.occurredAt, durationMs: duration };
}

const metadataSchema = z
  .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .refine((value) => Object.keys(value).length <= 20, 'Maksimal 20 kunci metadata')
  .refine((value) => JSON.stringify(value).length <= 2048, 'Metadata maksimal 2 KB');

const violationItemSchema = z.object({
  typeCode: z.string().trim().min(1).max(50),
  clientEventId: z.string().trim().min(1).max(100).optional(),
  occurredAt: z.coerce.date().optional(),
  durationMs: z.number().int().min(0).max(86_400_000).optional(),
  screenshotUrl: z.string().url().max(500).optional(),
  metadata: metadataSchema.optional(),
});

const recordSchema = z.object({
  violations: z.array(violationItemSchema).min(1).max(50),
});

/**
 * POST /api/student/participants/{participantId}/violations - catat pelanggaran.
 *
 * Idempoten lewat client_event_id (unique per peserta): event yang dikirim
 * dua kali hanya tercatat sekali. Saat violation_count mencapai
 * quiz.max_violations, sesi dihentikan otomatis (status terminated).
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);
  const body = await parseBody(request, recordSchema, 131_072);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const catalog = await loadViolationTypes();
  for (const item of body.violations) {
    if (!catalog.has(item.typeCode)) {
      throw ApiError.unprocessable(`Jenis pelanggaran tidak dikenal: ${item.typeCode}`, {
        typeCode: 'Jenis pelanggaran tidak dikenal',
      });
    }
  }

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      id: true,
      status: true,
      startedAt: true,
      joinedAt: true,
      quizId: true,
      violationCount: true,
      quiz: { select: { status: true, maxViolations: true } },
    },
  });
  if (participant.status !== 'in_progress' && participant.status !== 'joined') {
    throw ApiError.conflict('Pelanggaran tidak dapat dicatat pada status sesi saat ini');
  }

  const now = new Date();
  const earliest = participant.startedAt ?? participant.joinedAt ?? now;

  const { counted, ignored: toleranceIgnored } = applyAppExitTolerance(body.violations, env.appExitToleranceMs);
  if (counted.length === 0) {
    return ok({ recorded: 0, ignored: toleranceIgnored, deduped: 0, merged: 0, violationCount: participant.violationCount, terminated: false });
  }

  const dedupWindowMs = env.violationDedupWindowMs;
  // APP_BACKGROUND punya jendela dedup sendiri berbasis occurredAt (planAppExits);
  // tipe lain tetap memakai aturan lama (pertama per tipe + jendela jam server).
  const appExits = counted.filter((item) => item.typeCode === APP_BACKGROUND);
  const others = counted.filter((item) => item.typeCode !== APP_BACKGROUND);
  const { unique, types: seenTypes, dupes: batchDupes } = dedupFirstPerType(others);
  const occurredAtOf = (item: (typeof counted)[number]) => effectiveOccurredAt(item.occurredAt, earliest, now);

  const toRow = (item: (typeof unique)[number]) => {
    const occurredAt = effectiveOccurredAt(item.occurredAt, earliest, now);
    const metadata: Record<string, unknown> = { ...(item.metadata ?? {}) };
    if (item.durationMs !== undefined) metadata.durationMs = item.durationMs;
    if (item.screenshotUrl) metadata.screenshotUrl = item.screenshotUrl;
    return {
      quizId: participant.quizId,
      quizParticipantId: participantId,
      typeCode: item.typeCode,
      clientEventId: item.clientEventId,
      occurredAt,
      metadata: Object.keys(metadata).length > 0 ? (metadata as Prisma.InputJsonObject) : Prisma.JsonNull,
    };
  };

  const result = await prisma.$transaction(async (tx) => {
    // Kunci advisory per peserta: serialisasi request CONCURRENT dari sesi
    // yang sama. Tanpa ini dua POST bersamaan (klien mengirim burst dari
    // transisi AppState) bisa sama-sama lolos cek jendela dedup di bawah dan
    // mencatat aksi fisik yang sama dua kali.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${participantId})`;

    // Dedup LINTAS request: tipe yang sudah tercatat dalam jendela dedup
    // dianggap kejadian fisik yang sama — buang.
    let toRecord = unique;
    let recentDupes = 0;
    let merged = 0;
    if (dedupWindowMs > 0 && seenTypes.size > 0) {
      const recent = await tx.violation.findMany({
        where: {
          quizParticipantId: participantId,
          typeCode: { in: [...seenTypes] },
          occurredAt: { gte: new Date(now.getTime() - dedupWindowMs) },
        },
        select: { typeCode: true },
        distinct: ['typeCode'],
      });
      ({ toRecord, dupes: recentDupes } = dropRecentTypes(unique, new Set(recent.map((row) => row.typeCode))));
    }

    // APP_BACKGROUND: jangkar = baris tercatat yang occurredAt-nya bisa
    // menaungi item batch ini (≤ windowMs sebelum item paling awal).
    if (appExits.length > 0) {
      const starts = appExits.map((item) => occurredAtOf(item).getTime());
      const anchorRows =
        dedupWindowMs > 0
          ? await tx.violation.findMany({
              where: {
                quizParticipantId: participantId,
                typeCode: APP_BACKGROUND,
                occurredAt: {
                  gt: new Date(Math.min(...starts) - dedupWindowMs),
                  lte: new Date(Math.max(...starts)),
                },
              },
              select: { id: true, occurredAt: true, metadata: true },
            })
          : [];
      const plan = planAppExits(appExits, anchorRows.map(toAppExitRow), dedupWindowMs, occurredAtOf);
      toRecord = [...toRecord, ...plan.create];
      merged = plan.inWindow;
      // Gabungkan durasi ke pelanggaran jangkar yang sudah tercatat (C1):
      // violationCount TIDAK bertambah; hanya rentang durationMs yang melebar.
      for (const change of plan.update) {
        const current = anchorRows.find((row) => row.id === change.id)?.metadata;
        const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
        await tx.violation.update({
          where: { id: change.id },
          data: { metadata: { ...base, durationMs: change.durationMs } as Prisma.InputJsonObject },
        });
      }
    }
    // Snapshot `participant.violationCount` dibaca SEBELUM kunci advisory
    // dipegang — request concurrent yang kalah balapan akan melihat angka
    // basi. Baca ulang di dalam tx (sudah memegang kunci) agar respons
    // dedup/skip-duplicate tetap membawa hitungan terkini.
    const freshCount = async () =>
      (
        await tx.quizParticipant.findUniqueOrThrow({
          where: { id: participantId },
          select: { violationCount: true },
        })
      ).violationCount;

    if (toRecord.length === 0) {
      return {
        recorded: 0,
        deduped: batchDupes + recentDupes,
        merged,
        recordedItems: [] as typeof unique,
        violationCount: await freshCount(),
        terminated: false,
      };
    }

    const created = await tx.violation.createMany({ data: toRecord.map(toRow), skipDuplicates: true });
    if (created.count === 0) {
      return {
        recorded: 0,
        deduped: batchDupes + recentDupes,
        merged,
        recordedItems: [] as typeof unique,
        violationCount: await freshCount(),
        terminated: false,
      };
    }

    const updated = await tx.quizParticipant.update({
      where: { id: participantId },
      data: {
        violationCount: { increment: created.count },
        lastViolationAt: now,
      },
      select: { violationCount: true },
    });

    let terminated = false;
    const limit = participant.quiz.maxViolations;
    if (limit > 0 && updated.violationCount >= limit && participant.status === 'in_progress') {
      terminated = await finalizeParticipant(tx, participantId, 'terminated', {
        kickReason: `Melewati batas maksimal ${limit} pelanggaran`,
        submittedAt: now,
      });
      if (terminated) {
        // Tandai pelanggaran pemicu agar tampilan guru jelas.
        const last = await tx.violation.findFirst({
          where: { quizParticipantId: participantId },
          orderBy: { id: 'desc' },
          select: { id: true },
        });
        if (last) {
          await tx.violation.update({ where: { id: last.id }, data: { action: 'terminated' } });
        }
      }
    }

    return {
      recorded: created.count,
      deduped: batchDupes + recentDupes,
      merged,
      recordedItems: toRecord.slice(0, created.count),
      violationCount: updated.violationCount,
      terminated,
    };
  });

  for (const item of result.recordedItems.slice(0, 5)) {
    publish(participant.quizId, 'violation.recorded', {
      quizId: participant.quizId,
      participantId,
      userId: auth.user.id,
      name: auth.user.name,
      typeCode: item.typeCode,
      label: catalog.get(item.typeCode)?.label,
      category: catalog.get(item.typeCode)?.category,
      violationCount: result.violationCount,
    });
  }
  if (result.terminated) {
    publish(participant.quizId, 'participant.terminated', {
      quizId: participant.quizId,
      participantId,
      userId: auth.user.id,
      name: auth.user.name,
      violationCount: result.violationCount,
    });
    writeAudit({
      actorId: auth.user.id,
      action: 'participant.auto_terminated',
      entityType: 'quiz_participant',
      entityId: participantId,
      metadata: { violationCount: result.violationCount },
      request,
    });
  }

  return ok({
    recorded: result.recorded,
    ignored: toleranceIgnored + result.deduped + result.merged,
    deduped: result.deduped,
    merged: result.merged,
    violationCount: result.violationCount,
    terminated: result.terminated,
  });
});
