import { prisma } from '@/lib/prisma';
import { ApiError, assertId, clientIp, handle, ok, userAgent } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant } from '@/lib/services/participant';
import { publish } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/student/participants/{participantId}/join - masuk ruang tunggu
 * (invited -> joined). Baris peserta sudah ada sejak quiz dipublish.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { id: true, status: true, quizId: true, quiz: { select: { status: true } } },
  });
  if (participant.quiz.status === 'completed' || participant.quiz.status === 'cancelled') {
    throw ApiError.conflict('Ujian ini sudah berakhir');
  }
  if (participant.status !== 'invited') {
    throw ApiError.conflict('Anda sudah bergabung pada ujian ini');
  }

  const updated = await prisma.quizParticipant.update({
    where: { id: participantId },
    data: {
      status: 'joined',
      joinedAt: new Date(),
      ipAddress: clientIp(request),
      userAgent: userAgent(request),
    },
    select: { id: true, status: true, joinedAt: true },
  });

  publish(participant.quizId, 'participant.joined', {
    quizId: participant.quizId,
    participantId,
    userId: auth.user.id,
    name: auth.user.name,
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'participant.join',
    entityType: 'quiz_participant',
    entityId: participantId,
    request,
  });

  return ok(updated);
});
