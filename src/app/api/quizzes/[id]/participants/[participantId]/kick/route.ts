import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { writeAudit } from '@/lib/audit';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant, TERMINAL_STATUSES } from '@/lib/services/participant';
import { kickParticipantSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; participantId: string }> };

/**
 * POST /api/quizzes/{id}/participants/{participantId}/kick - tombol "Kick".
 *
 * Peserta dikeluarkan, bukan dihapus: jawaban dan jejak pelanggarannya tetap
 * disimpan dan nilainya dikunci apa adanya, sehingga keputusan guru dapat
 * ditinjau ulang jika disanggah.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  await assertSignedRequest(request, auth);
  const { id, participantId } = await params;
  assertUuid(id, 'Peserta tidak ditemukan pada quiz ini');
  assertUuid(participantId, 'Peserta tidak ditemukan pada quiz ini');
  const body = await parseBody(request, kickParticipantSchema);

  const participant = await prisma.quizParticipant.findUnique({
    where: { id: participantId },
    select: {
      id: true,
      quizId: true,
      status: true,
      student: { select: { id: true, fullName: true, nis: true } },
      quiz: { select: { id: true, createdById: true, title: true } },
    },
  });

  if (!participant || participant.quizId !== id) {
    throw ApiError.notFound('Peserta tidak ditemukan pada quiz ini');
  }
  assertOwnerOrAdmin(auth, participant.quiz.createdById);

  if (TERMINAL_STATUSES.includes(participant.status)) {
    throw ApiError.conflict(
      `Peserta sudah berstatus ${participant.status} dan tidak dapat dikeluarkan lagi`,
    );
  }

  // finalizeParticipant atomik (updateMany kondisional). Cek hasilnya: bila
  // FALSE, peserta keburu submit/diskualifikasi oleh proses lain di antara
  // pembacaan status di atas dan finalisasi ini. Tanpa pemeriksaan, handler
  // mengirim event 'participant.kicked' PALSU ke monitoring dan audit
  // mencatat pemaksaan yang sebenarnya tidak terjadi.
  const finalized = await finalizeParticipant({
    participantId,
    status: ParticipantStatus.KICKED,
    kickedById: auth.user.id,
    kickReason: body.reason,
  });

  const updated = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { id: true, status: true, score: true, kickedAt: true, kickReason: true },
  });

  if (!finalized) {
    throw ApiError.conflict(
      `Status peserta berubah menjadi ${updated.status} sebelum kick dieksekusi; tidak ada yang diubah`,
    );
  }

  publish(id, 'participant.kicked', {
    participantId,
    studentId: participant.student.id,
    studentName: participant.student.fullName,
    reason: body.reason,
    kickedBy: auth.user.fullName,
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'participant.kick',
    entityType: 'quiz_participant',
    entityId: participantId,
    metadata: {
      quizId: id,
      quizTitle: participant.quiz.title,
      studentId: participant.student.id,
      reason: body.reason,
    },
    request,
  });

  return ok({
    message: `${participant.student.fullName} telah dikeluarkan dari quiz`,
    participant: { ...updated, score: Number(updated.score) },
  });
});
