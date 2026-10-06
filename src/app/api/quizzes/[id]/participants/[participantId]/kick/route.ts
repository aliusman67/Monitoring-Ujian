import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { kickParticipantSchema } from '@/lib/validators/quiz';
import { finalizeParticipant } from '@/lib/services/participant';
import { publish } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/quizzes/{id}/participants/{participantId}/kick - keluarkan peserta
 * secara manual beserta alasan (ditampilkan ke siswa & terekam di export).
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string; participantId: string }> }) => {
  const auth = await requireStaff(request);
  const { id, participantId: rawParticipant } = await context.params;
  const quizId = assertId(id);
  const participantId = assertId(rawParticipant);
  const body = await parseBody(request, kickParticipantSchema);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const moved = await prisma.$transaction(async (tx) => {
    const participant = await tx.quizParticipant.findFirst({
      where: { id: participantId, quizId },
      select: { id: true, userId: true },
    });
    if (!participant) throw ApiError.notFound();
    const changed = await finalizeParticipant(tx, participantId, 'kicked', {
      kickedBy: { connect: { id: auth.user.id } },
      kickedAt: new Date(),
      kickReason: body.reason,
    });
    return changed ? participant.userId : null;
  });

  if (moved === null) {
    throw ApiError.conflict('Peserta sudah berada pada status terminal');
  }

  publish(quizId, 'participant.kicked', {
    quizId,
    participantId,
    userId: moved,
    reason: body.reason,
    kickedBy: auth.user.id,
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'participant.kick',
    entityType: 'quiz_participant',
    entityId: participantId,
    metadata: { reason: body.reason },
    request,
  });

  return ok({ message: 'Peserta dikeluarkan' });
});
