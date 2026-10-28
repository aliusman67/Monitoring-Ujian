import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, noContent, ok, parseBody } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createQuestionSchema } from '@/lib/validators/question';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** GET /api/questions/{id} - detail soal lengkap dengan opsi (staf). */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  await requireStaff(request);
  const { id } = await context.params;
  const questionId = assertId(id);

  const question = await prisma.question.findUnique({
    where: { id: questionId },
    select: {
      id: true,
      type: true,
      content: true,
      points: true,
      explanation: true,
      imageUrl: true,
      createdAt: true,
      updatedAt: true,
      group: { select: { id: true, title: true, status: true } },
      options: {
        select: { id: true, optionLabel: true, optionText: true, isCorrect: true },
        orderBy: { optionLabel: 'asc' },
      },
    },
  });
  if (!question) throw ApiError.notFound();

  return ok({ ...question, points: Number(question.points) });
});

/**
 * PUT /api/questions/{id} - ganti isi soal + opsi secara penuh.
 *
 * Quiz yang sudah dipublish aman: mereka memakai snapshot sendiri, jadi edit
 * bank soal tidak mengubah ujian yang sedang/akan berlangsung.
 */
export const PUT = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const questionId = assertId(id);
  const body = await parseBody(request, createQuestionSchema);

  const existing = await prisma.question.findUnique({
    where: { id: questionId },
    select: { id: true, type: true },
  });
  if (!existing) throw ApiError.notFound();
  // Esai lama tetap dapat diedit, tetapi tidak ada konversi MC → esai.
  if (body.type === 'essay' && existing.type !== 'essay') {
    throw ApiError.unprocessable('Tipe esai dinonaktifkan; soal tidak dapat diubah menjadi esai.');
  }

  const question = await prisma.$transaction(async (tx) => {
    await tx.questionOption.deleteMany({ where: { questionId } });
    return tx.question.update({
      where: { id: questionId },
      data: {
        questionGroupId: body.questionGroupId,
        type: body.type,
        content: body.content,
        points: body.points,
        explanation: body.explanation,
        imageUrl: body.imageUrl,
        options: body.options?.length
          ? {
              create: body.options.map((option) => ({
                optionLabel: option.optionLabel.toUpperCase(),
                optionText: option.optionText,
                isCorrect: option.isCorrect,
              })),
            }
          : undefined,
      },
      select: {
        id: true,
        type: true,
        content: true,
        points: true,
        explanation: true,
        options: { select: { id: true, optionLabel: true, optionText: true, isCorrect: true } },
      },
    });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'question.update',
    entityType: 'question',
    entityId: questionId,
    request,
  });

  return ok({ ...question, points: Number(question.points) });
});

/**
 * DELETE /api/questions/{id} - hapus dari bank soal. Snapshot quiz yang sudah
 * terbit tetap utuh (source_question_id menjadi NULL).
 */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const questionId = assertId(id);

  await prisma.question.delete({ where: { id: questionId } });

  writeAudit({
    actorId: auth.user.id,
    action: 'question.delete',
    entityType: 'question',
    entityId: questionId,
    request,
  });

  return noContent();
});
