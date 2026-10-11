import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, finalizeParticipant } from '@/lib/services/participant';
import { loadViolationTypes } from '@/lib/violations';
import { publish } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';
import { env } from '@/lib/env';
import { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** Kode keluar aplikasi (mobile) yang divalidasi terhadap toleransi. */
const APP_BACKGROUND = 'APP_BACKGROUND';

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

  // Keluar aplikasi singkat (di bawah toleransi) bukan pelanggaran: server yang
  // memutuskan, bukan klien. Event tanpa durationMs tetap dicatat (perilaku lama).
  const toleranceMs = env.appExitToleranceMs;
  const counted = body.violations.filter(
    (item) =>
      !(item.typeCode === APP_BACKGROUND && item.durationMs !== undefined && item.durationMs < toleranceMs),
  );
  const ignored = body.violations.length - counted.length;
  if (counted.length === 0) {
    return ok({ recorded: 0, ignored, violationCount: participant.violationCount, terminated: false });
  }

  const rows = counted.map((item) => {
    const occurredAt = item.occurredAt && item.occurredAt > earliest && item.occurredAt <= now
      ? item.occurredAt
      : now;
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
  });

  const result = await prisma.$transaction(async (tx) => {
    const created = await tx.violation.createMany({ data: rows, skipDuplicates: true });
    if (created.count === 0) return { recorded: 0, violationCount: participant.violationCount, terminated: false };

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

    return { recorded: created.count, violationCount: updated.violationCount, terminated };
  });

  for (const item of counted.slice(0, 5)) {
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
    ignored,
    violationCount: result.violationCount,
    terminated: result.terminated,
  });
});
