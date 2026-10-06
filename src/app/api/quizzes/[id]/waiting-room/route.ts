import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { participantSelect } from '@/lib/services/snapshot';

export const dynamic = 'force-dynamic';

/** GET /api/quizzes/{id}/waiting-room - siapa saja yang sudah hadir. */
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
      scheduledStartAt: true,
      scheduledEndAt: true,
      createdBy: true,
    },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const [participants, counts] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId },
      select: participantSelect,
      orderBy: { id: 'asc' },
    }),
    prisma.quizParticipant.groupBy({
      by: ['status'],
      where: { quizId },
      _count: true,
      orderBy: { status: 'asc' },
    }) as unknown as Promise<Array<{ status: string; _count: number }>>,
  ]);

  const countOf = (status: string) => counts.find((row) => row.status === status)?._count ?? 0;

  return ok({
    quiz,
    counts: {
      invited: countOf('invited'),
      joined: countOf('joined'),
      inProgress: countOf('in_progress'),
      total: participants.length,
    },
    participants: participants.map((participant) => ({
      id: participant.id,
      status: participant.status,
      joinedAt: participant.joinedAt,
      classId: participant.classId,
      user: participant.user,
    })),
  });
});
