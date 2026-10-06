import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { startAttempt } from '@/lib/services/participant';
import { publishQuizEvent } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/quizzes/{id}/start - scheduled -> ongoing.
 *
 * Semua peserta berstatus joined langsung dimulai (batch startAttempt membuat
 * baris jawaban dengan urutan/acak masing-masing); yang masih invited tetap
 * bisa join terlambat selama jendela quiz belum berakhir.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, status: true, createdBy: true, scheduledStartAt: true, scheduledEndAt: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  if (quiz.status !== 'scheduled') {
    throw ApiError.conflict('Hanya quiz terjadwal yang dapat dimulai');
  }
  if (quiz.scheduledEndAt <= new Date()) {
    throw ApiError.unprocessable('Jendela waktu quiz sudah lewat; quiz tidak dapat dimulai');
  }

  const started = await prisma.$transaction(async (tx) => {
    await tx.quiz.update({
      where: { id: quizId },
      data: { status: 'ongoing', startedAt: new Date() },
    });
    const joined = await tx.quizParticipant.findMany({
      where: { quizId, status: 'joined' },
      select: { id: true },
    });
    for (const participant of joined) {
      await startAttempt(tx, participant.id);
    }
    return joined.length;
  });

  await publishQuizEvent(quizId, 'quiz.started', {
    quizId,
    startedBy: auth.user.id,
    startedCount: started,
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.start',
    entityType: 'quiz',
    entityId: quizId,
    metadata: { startedParticipants: started },
    request,
  });

  return ok({ message: 'Ujian dimulai', startedParticipants: started });
});
