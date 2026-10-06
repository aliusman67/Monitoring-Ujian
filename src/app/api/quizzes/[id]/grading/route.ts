import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/grading - antrean penilaian esai per peserta
 * (jumlah esai, sudah dinilai, menunggu).
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, createdBy: true, title: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const [participants, essayTotals, gradedTotals] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId, status: { notIn: ['invited', 'joined', 'absent'] } },
      select: {
        id: true,
        status: true,
        score: true,
        user: { select: { id: true, name: true, username: true } },
        class: { select: { name: true } },
      },
      orderBy: { id: 'asc' },
    }),
    prisma.quizAnswer.groupBy({
      by: ['quizParticipantId'],
      where: { quizQuestion: { quizId, type: 'essay' } },
      _count: true,
      orderBy: { quizParticipantId: 'asc' },
    }) as unknown as Promise<Array<{ quizParticipantId: number; _count: number }>>,
    prisma.quizAnswer.groupBy({
      by: ['quizParticipantId'],
      where: { quizQuestion: { quizId, type: 'essay' }, isCorrect: { not: null } },
      _count: true,
      orderBy: { quizParticipantId: 'asc' },
    }) as unknown as Promise<Array<{ quizParticipantId: number; _count: number }>>,
  ]);

  const totalBy = new Map(essayTotals.map((row) => [row.quizParticipantId, row._count]));
  const gradedBy = new Map(gradedTotals.map((row) => [row.quizParticipantId, row._count]));

  return ok(
    participants
      .map((participant) => {
        const essayCount = totalBy.get(participant.id) ?? 0;
        const gradedCount = gradedBy.get(participant.id) ?? 0;
        return {
          participantId: participant.id,
          userName: participant.user.name,
          username: participant.user.username,
          className: participant.class?.name ?? null,
          status: participant.status,
          score: participant.score === null ? null : Number(participant.score),
          essayCount,
          gradedCount,
          pendingCount: Math.max(0, essayCount - gradedCount),
        };
      })
      .filter((row) => row.essayCount > 0),
  );
});
