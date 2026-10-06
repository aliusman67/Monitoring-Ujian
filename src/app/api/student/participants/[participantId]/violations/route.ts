import { ParticipantStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { writeAudit } from '@/lib/audit';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant, getOwnParticipant, TERMINAL_STATUSES } from '@/lib/services/participant';
import { rateLimit } from '@/lib/rate-limit';
import { bulkViolationsSchema, recordViolationSchema } from '@/lib/validators/quiz';
import { defaultSeverity, VIOLATION_CATALOG } from '@/lib/violations';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * Terima bentuk tunggal maupun batch dalam satu endpoint. Body dibatasi agar
 * tidak ada payload tak-terbatas masuk sebelum auth dijalankan.
 */
const payloadSchema = z
  .union([
    bulkViolationsSchema,
    recordViolationSchema.transform((violation) => ({ violations: [violation] })),
  ])
  .refine((val) => val.violations.length <= 50, 'Maksimal 50 pelanggaran per request');

/**
 * POST /api/student/participants/{participantId}/violations
 *
 * Perekaman pelanggaran dari klien (pindah tab, keluar fullscreen, copy/paste,
 * devtools, anomali kamera). Mendukung pengiriman batch untuk klien mobile
 * yang sempat kehilangan koneksi.
 *
 * Perlu dicatat: deteksi terjadi di sisi klien, jadi data ini adalah indikator
 * untuk pengawas - bukan bukti yang tidak terbantahkan. Server hanya memastikan
 * pencatatannya konsisten dan tidak dapat dimanipulasi setelah tersimpan.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  // Endpoint paling rawan penyalahgunaan anti-kecurangan: signature diwajibkan
  // (pada mode jwt/all) supaya pelanggaran tidak bisa dipalsukan/disuntik ulang.
  await assertSignedRequest(request, auth);
  const { participantId } = await params;
  assertUuid(participantId);

  // Klien yang rusak atau sengaja membanjiri endpoint dibatasi lajunya.
  await rateLimit(`violation:${participantId}`, 120, 60);

  // Batasi ukuran body SEBELUM dibaca penuh (clone tidak menghabiskan stream
  // yang akan dibaca request.json()).
  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > 128 * 1024) {
    throw ApiError.payloadTooLarge('Body pelanggaran maksimal 128 KB');
  }

  const raw = await request.json().catch(() => {
    throw ApiError.unprocessable('Body harus berupa JSON yang valid');
  });
  const { violations } = payloadSchema.parse(raw);

  const participant = await getOwnParticipant(participantId, auth.user.id);

  // Pelanggaran tetap dicatat meski peserta sudah submit beberapa detik lalu
  // (event bisa datang terlambat), tapi tidak untuk sesi yang sudah ditutup.
  if (TERMINAL_STATUSES.includes(participant.status) && participant.status !== ParticipantStatus.SUBMITTED) {
    throw ApiError.unprocessable('Sesi Anda sudah ditutup');
  }

  const now = new Date();

  // Jam perangkat TIDAK dipercaya. Batas bawah = awal sesi (startedAt, jatuh ke
  // joinedAt/createdAt); di atasnya ditolak (dinormalkan ke now). Mencegah
  // timeline pelanggaran diisi ulang ke waktu sebelum pengerjaan dimulai.
  const earliestAllowed =
    participant.startedAt ?? participant.joinedAt ?? now;

  const records = violations.map((violation) => {
    let detectedAt = now;
    if (violation.detectedAt) {
      if (violation.detectedAt > now) detectedAt = now; // masa depan -> normalisasi
      else if (violation.detectedAt < earliestAllowed) detectedAt = earliestAllowed; // terlalu lampau
      else detectedAt = violation.detectedAt;
    }
    return {
      participantId,
      type: violation.type,
      severity: violation.severity ?? defaultSeverity(violation.type),
      durationMs: violation.durationMs ?? null,
      metadata: (violation.metadata ?? undefined) as never,
      screenshotUrl: violation.screenshotUrl ?? null,
      detectedAt,
    };
  });

  const [, updated] = await prisma.$transaction([
    prisma.violationLog.createMany({ data: records }),
    prisma.quizParticipant.update({
      where: { id: participantId },
      data: {
        totalViolations: { increment: records.length },
        lastViolationAt: now,
        lastSeenAt: now,
      },
      select: {
        id: true,
        totalViolations: true,
        status: true,
        quiz: { select: { id: true, maxViolations: true, autoKickOnMax: true } },
      },
    }),
  ]);

  const { maxViolations, autoKickOnMax } = updated.quiz;
  const limitReached = maxViolations > 0 && updated.totalViolations >= maxViolations;
  let disqualified = false;

  if (limitReached && autoKickOnMax && !TERMINAL_STATUSES.includes(updated.status)) {
    const finalized = await finalizeParticipant({
      participantId,
      status: ParticipantStatus.DISQUALIFIED,
      kickReason: `Melewati batas maksimal ${maxViolations} pelanggaran`,
    });
    // Sesuaikan respons dengan hasil transisi sebenarnya: bila sesi keburu
    // ditutup proses lain, DISQUALIFIED tidak terjadi dan event tidak dipalsukan.
    disqualified = finalized;

    if (finalized) {
      publish(updated.quiz.id, 'participant.disqualified', {
        participantId,
        studentId: auth.user.id,
        studentName: auth.user.fullName,
        totalViolations: updated.totalViolations,
        maxViolations,
      });

      writeAudit({
        actorId: auth.user.id,
        action: 'participant.auto_disqualified',
        entityType: 'quiz_participant',
        entityId: participantId,
        metadata: { totalViolations: updated.totalViolations, maxViolations },
        request,
      });
    }
  }

  const last = records[records.length - 1]!;
  publish(updated.quiz.id, 'violation.recorded', {
    participantId,
    studentId: auth.user.id,
    studentName: auth.user.fullName,
    type: last.type,
    label: VIOLATION_CATALOG[last.type].label,
    category: VIOLATION_CATALOG[last.type].category,
    severity: last.severity,
    count: records.length,
    totalViolations: updated.totalViolations,
  });

  return ok({
    recorded: records.length,
    totalViolations: updated.totalViolations,
    maxViolations,
    remainingAllowance: maxViolations > 0 ? Math.max(0, maxViolations - updated.totalViolations) : null,
    warningLevel: limitReached ? 'EXCEEDED' : maxViolations > 0 && updated.totalViolations >= maxViolations - 1 ? 'FINAL_WARNING' : 'NORMAL',
    disqualified,
    message: disqualified
      ? `Anda didiskualifikasi karena melewati batas ${maxViolations} pelanggaran`
      : null,
  });
});
