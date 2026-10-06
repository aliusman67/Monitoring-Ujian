import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/results - peringkat & statistik nilai.
 * Agregat dihitung on-the-fly (kolon agregat tidak lagi disimpan di peserta).
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      id: true,
      title: true,
      status: true,
      passingScore: true,
      showResultToStudent: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      endedAt: true,
      createdBy: true,
    },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const [participants, agg, essayPending] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId },
      select: {
        id: true,
        status: true,
        score: true,
        submittedAt: true,
        violationCount: true,
        user: { select: { id: true, name: true, username: true } },
        class: { select: { name: true } },
      },
      orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
    }),
    prisma.quizParticipant.aggregate({
      where: { quizId, score: { not: null } },
      _avg: { score: true },
      _max: { score: true },
      _min: { score: true },
    }),
    prisma.quizAnswer.groupBy({
      by: ['quizParticipantId'],
      where: { quizQuestion: { quizId, type: 'essay' }, isCorrect: null },
      _count: true,
      orderBy: { quizParticipantId: 'asc' },
    }) as unknown as Promise<Array<{ quizParticipantId: number; _count: number }>>,
  ]);

  const pendingBy = new Map(essayPending.map((row) => [row.quizParticipantId, row._count]));
  const graded = participants.filter((p) => p.score !== null);
  const passedCount = graded.filter((p) => Number(p.score) >= quiz.passingScore).length;

  return ok({
    quiz,
    stats: {
      participantCount: participants.length,
      gradedCount: graded.length,
      passedCount,
      average: agg._avg.score === null ? null : Math.round(Number(agg._avg.score) * 100) / 100,
      highest: agg._max.score === null ? null : Number(agg._max.score),
      lowest: agg._min.score === null ? null : Number(agg._min.score),
    },
    participants: participants.map((participant) => ({
      id: participant.id,
      status: participant.status,
      score: participant.score === null ? null : Number(participant.score),
      isPassed: participant.score === null ? null : Number(participant.score) >= quiz.passingScore,
      submittedAt: participant.submittedAt,
      violationCount: participant.violationCount,
      essayPending: pendingBy.get(participant.id) ?? 0,
      user: participant.user,
      className: participant.class?.name ?? null,
    })),
  });
});
