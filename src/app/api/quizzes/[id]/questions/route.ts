import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { z } from 'zod';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const replaceSchema = z.object({
  questions: z
    .array(
      z.object({
        sourceQuestionId: z.number().int().min(1),
        points: z.coerce.number().min(0.25).max(1000).optional(),
      }),
    )
    .min(1, 'Pilih minimal satu soal')
    .max(200),
});

/** GET /api/quizzes/{id}/questions - susunan soal (snapshot) sebuah quiz. */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const questions = await prisma.quizQuestion.findMany({
    where: { quizId },
    select: {
      id: true,
      sourceQuestionId: true,
      questionOrder: true,
      type: true,
      content: true,
      points: true,
      options: {
        select: { id: true, optionLabel: true, optionText: true, isCorrect: true },
        orderBy: { optionLabel: 'asc' },
      },
    },
    orderBy: { questionOrder: 'asc' },
  });

  return ok(questions.map((question) => ({ ...question, points: Number(question.points) })));
});

/**
 * PUT /api/quizzes/{id}/questions - ganti susunan soal (hanya draft/scheduled).
 * Snapshot disalin ulang dari bank soal; setelah publish endpoint ini menolak.
 */
export const PUT = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);
  const body = await parseBody(request, replaceSchema);

  const existing = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, status: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, existing.createdBy);
  if (existing.status === 'ongoing' || existing.status === 'completed') {
    throw ApiError.conflict('Susunan soal tidak dapat diubah setelah quiz berlangsung');
  }

  const sources = await prisma.question.findMany({
    where: { id: { in: body.questions.map((pick) => pick.sourceQuestionId) } },
    select: { id: true, type: true, content: true, points: true, explanation: true, imageUrl: true },
  });
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  await prisma.$transaction(async (tx) => {
    await tx.quizQuestion.deleteMany({ where: { quizId } });
    let order = 1;
    for (const pick of body.questions) {
      const source = sourceById.get(pick.sourceQuestionId);
      if (!source) throw ApiError.unprocessable(`Soal id ${pick.sourceQuestionId} tidak ditemukan`);
      await tx.quizQuestion.create({
        data: {
          quizId,
          sourceQuestionId: source.id,
          type: source.type,
          content: source.content,
          explanation: source.explanation,
          imageUrl: source.imageUrl,
          points: pick.points ?? Number(source.points),
          questionOrder: order,
        },
      });
      order += 1;
    }
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.questions_sync',
    entityType: 'quiz',
    entityId: quizId,
    metadata: { count: body.questions.length },
    request,
  });

  return ok({ message: 'Susunan soal disimpan' });
});
