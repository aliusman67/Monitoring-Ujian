import { prisma } from '@/lib/prisma';
import { assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, finalizeParticipant, recomputeParticipantScore } from '@/lib/services/participant';
import { publish } from '@/lib/services/event-bus';

export const dynamic = 'force-dynamic';

const HEARTBEAT_WRITE_THROTTLE_MS = 20_000;

/**
 * POST /api/student/participants/{participantId}/heartbeat - penanda hidup.
 * Menulis last_seen_at paling sering 20 detik; bila jendela quiz sudah lewat,
 * sesi peserta ditutup sebagai timed_out pada tempatnya.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      id: true,
      status: true,
      lastSeenAt: true,
      quizId: true,
      quiz: { select: { status: true, scheduledEndAt: true } },
    },
  });

  const now = new Date();
  const expired = participant.quiz.scheduledEndAt <= now || participant.quiz.status === 'completed';

  if (expired && participant.status === 'in_progress') {
    await prisma.$transaction(async (tx) => {
      const moved = await finalizeParticipant(tx, participantId, 'timed_out', { submittedAt: now });
      if (moved) await recomputeParticipantScore(tx, participantId);
    });
    publish(participant.quizId, 'participant.submitted', {
      quizId: participant.quizId,
      participantId,
      userId: auth.user.id,
      reason: 'timed_out',
    });
  } else if (
    participant.status === 'in_progress' &&
    (!participant.lastSeenAt || now.getTime() - participant.lastSeenAt.getTime() > HEARTBEAT_WRITE_THROTTLE_MS)
  ) {
    await prisma.quizParticipant.update({ where: { id: participantId }, data: { lastSeenAt: now } });
    publish(participant.quizId, 'participant.heartbeat', { quizId: participant.quizId, participantId, at: now });
  }

  const fresh = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { status: true },
  });

  return ok({
    status: fresh.status,
    serverTime: now,
    remainingSeconds: Math.max(0, Math.floor((participant.quiz.scheduledEndAt.getTime() - now.getTime()) / 1000)),
  });
});
