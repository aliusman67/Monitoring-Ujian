import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { participantSelect } from '@/lib/services/snapshot';
import { groupByCategory, loadViolationTypes } from '@/lib/violations';

export const dynamic = 'force-dynamic';

const STALE_AFTER_MS = 45_000;

/**
 * GET /api/quizzes/{id}/monitor - tabel live monitoring.
 * Agregat jawaban diambil SATU groupBy untuk seluruh quiz (bukan per peserta).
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
      scheduledStartAt: true,
      scheduledEndAt: true,
      startedAt: true,
      maxViolations: true,
      createdBy: true,
      _count: { select: { questions: true } },
    },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const [participants, answerAgg, violationAgg] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId },
      select: {
        ...participantSelect,
        class: { select: { name: true } },
      },
      orderBy: { id: 'asc' },
    }),
    prisma.quizAnswer.groupBy({
      by: ['quizParticipantId', 'isCorrect'],
      where: { quizQuestion: { quizId }, answeredAt: { not: null } },
      _count: true,
      orderBy: { quizParticipantId: 'asc' },
    }) as unknown as Promise<Array<{ quizParticipantId: number; isCorrect: boolean | null; _count: number }>>,
    prisma.violation.groupBy({
      by: ['typeCode'],
      where: { quizId },
      _count: true,
      orderBy: { typeCode: 'asc' },
    }) as unknown as Promise<Array<{ typeCode: string; _count: number }>>,
  ]);
  const catalog = await loadViolationTypes();

  const answeredBy = new Map<number, number>();
  const correctBy = new Map<number, number>();
  for (const row of answerAgg) {
    const total = answeredBy.get(row.quizParticipantId) ?? 0;
    answeredBy.set(row.quizParticipantId, total + row._count);
    if (row.isCorrect === true) {
      correctBy.set(row.quizParticipantId, (correctBy.get(row.quizParticipantId) ?? 0) + row._count);
    }
  }

  const now = Date.now();
  return ok({
    quiz: { ...quiz, questionCount: quiz._count.questions },
    participants: participants.map((participant) => {
      const { class: kelas, ...rest } = participant;
      return {
        ...rest,
        score: participant.score === null ? null : Number(participant.score),
        className: kelas?.name ?? null,
        answeredCount: answeredBy.get(participant.id) ?? 0,
        correctCount: correctBy.get(participant.id) ?? 0,
        isStale:
          participant.status === 'in_progress' &&
          (!participant.lastSeenAt || now - participant.lastSeenAt.getTime() > STALE_AFTER_MS),
      };
    }),
    violationTotals: violationAgg.map((row) => ({
      code: row.typeCode,
      label: catalog.get(row.typeCode)?.label ?? row.typeCode,
      category: catalog.get(row.typeCode)?.category ?? 'OTHER',
      count: row._count,
    })),
    violationCategories: groupByCategory(
      violationAgg.map((row) => ({ typeCode: row.typeCode, count: row._count })),
      catalog,
    ),
  });
});
