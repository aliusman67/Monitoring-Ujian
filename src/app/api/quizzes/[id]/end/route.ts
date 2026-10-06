import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { closeExpiredParticipants } from '@/lib/services/participant';
import { publishQuizEvent } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/quizzes/{id}/end - ongoing -> completed.
 *
 * Batch (bukan loop per peserta): yang masih mengerjakan jadi timed_out,
 * yang tidak pernah join jadi absent, lalu skor dihitung ulang satu kali
 * per quiz lewat groupBy.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, status: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  if (quiz.status !== 'ongoing') {
    throw ApiError.conflict('Hanya quiz yang sedang berlangsung yang dapat diakhiri');
  }

  await prisma.$transaction(async (tx) => {
    await closeExpiredParticipants(tx, quizId);
    await tx.quiz.update({ where: { id: quizId }, data: { status: 'completed', endedAt: new Date() } });
  });

  await publishQuizEvent(quizId, 'quiz.ended', { quizId, endedBy: auth.user.id });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.end',
    entityType: 'quiz',
    entityId: quizId,
    request,
  });

  return ok({ message: 'Ujian diakhiri' });
});
