import { QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { writeAudit } from '@/lib/audit';
import { invalidateQuizPayload } from '@/lib/services/quiz-payload';
import { syncQuizQuestionsSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/quizzes/{id}/questions - susunan soal beserta bobotnya. */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, createdById: true },
  });
  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  const questions = await prisma.quizQuestion.findMany({
    where: { quizId: id },
    orderBy: { orderIndex: 'asc' },
    select: {
      id: true,
      orderIndex: true,
      points: true,
      question: {
        select: {
          id: true,
          text: true,
          type: true,
          difficulty: true,
          imageUrl: true,
          subject: { select: { id: true, code: true, name: true } },
          options: {
            orderBy: { orderIndex: 'asc' },
            select: { id: true, label: true, text: true, isCorrect: true },
          },
        },
      },
    },
  });

  return ok({
    questions,
    totalQuestions: questions.length,
    totalPoints: questions.reduce((sum, q) => sum + q.points, 0),
  });
});

/**
 * PUT /api/quizzes/{id}/questions - ganti seluruh susunan soal sekaligus.
 *
 * Replace-all dipilih ketimbang add/remove per item karena urutan soal ikut
 * ditentukan di sini; frontend cukup mengirim daftar final hasil drag-and-drop.
 */
export const PUT = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  const body = await parseBody(request, syncQuizQuestionsSchema);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, createdById: true, status: true },
  });
  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  if (quiz.status === QuizStatus.ONGOING || quiz.status === QuizStatus.COMPLETED) {
    throw ApiError.conflict(
      `Soal tidak dapat diubah saat quiz berstatus ${quiz.status}`,
    );
  }

  const questionIds = body.questions.map((q) => q.questionId);
  if (new Set(questionIds).size !== questionIds.length) {
    throw ApiError.unprocessable('Terdapat soal yang dipilih lebih dari sekali');
  }

  const questions = await prisma.question.findMany({
    where: { id: { in: questionIds }, isActive: true },
    select: { id: true, points: true },
  });
  if (questions.length !== questionIds.length) {
    throw ApiError.unprocessable('Terdapat soal yang tidak ditemukan atau sudah nonaktif');
  }
  const pointsById = new Map(questions.map((q) => [q.id, q.points]));

  await prisma.$transaction([
    prisma.quizQuestion.deleteMany({ where: { quizId: id } }),
    prisma.quizQuestion.createMany({
      data: body.questions.map((q, index) => ({
        quizId: id,
        questionId: q.questionId,
        orderIndex: index,
        points: q.points ?? pointsById.get(q.questionId) ?? 1,
      })),
    }),
  ]);

  // Susunan berubah -> payload cache per-quiz harus dibangun ulang.
  invalidateQuizPayload(id);

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.questions_sync',
    entityType: 'quiz',
    entityId: id,
    metadata: { questionCount: body.questions.length },
    request,
  });

  const totalPoints = body.questions.reduce(
    (sum, q) => sum + (q.points ?? pointsById.get(q.questionId) ?? 1),
    0,
  );

  return ok({
    message: 'Susunan soal diperbarui',
    totalQuestions: body.questions.length,
    totalPoints,
  });
});
