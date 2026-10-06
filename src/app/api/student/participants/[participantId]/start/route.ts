import { prisma } from '@/lib/prisma';
import { assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, startAttempt } from '@/lib/services/participant';
import { publish } from '@/lib/services/event-bus';

export const dynamic = 'force-dynamic';

/**
 * POST /api/student/participants/{participantId}/start - mulai mengerjakan.
 * Membuat baris quiz_answers (position + option_order) bila belum ada;
 * idempoten bila guru sudah memulai peserta secara batch.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const { started } = await prisma.$transaction(async (tx) => {
    const result = await startAttempt(tx, participantId);
    return result;
  });

  if (started) {
    const participant = await prisma.quizParticipant.findUniqueOrThrow({
      where: { id: participantId },
      select: { quizId: true },
    });
    publish(participant.quizId, 'participant.started', {
      quizId: participant.quizId,
      participantId,
      userId: auth.user.id,
      name: auth.user.name,
    });
  }

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { id: true, status: true, startedAt: true, quiz: { select: { scheduledEndAt: true } } },
  });

  return ok({ participant: { id: participant.id, status: participant.status, startedAt: participant.startedAt }, serverTime: new Date(), scheduledEndAt: participant.quiz.scheduledEndAt });
});
