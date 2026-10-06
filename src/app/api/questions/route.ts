import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createQuestionSchema, listQuestionsSchema } from '@/lib/validators/question';
import { writeAudit } from '@/lib/audit';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/**
 * GET /api/questions - daftar bank soal.
 * Opsi (apalagi isCorrect) TIDAK pernah dibuka di daftar - hanya jumlah opsi,
 * agar kunci jawaban tidak bocor lewat endpoint list.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listQuestionsSchema);

  const where: Prisma.QuestionWhereInput = {
    ...(query.groupId ? { questionGroupId: query.groupId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.search ? { content: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [total, questions] = await prisma.$transaction([
    prisma.question.count({ where }),
    prisma.question.findMany({
      where,
      select: {
        id: true,
        content: true,
        type: true,
        points: true,
        createdAt: true,
        group: { select: { id: true, title: true } },
        _count: { select: { options: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
    }),
  ]);

  return paginated(
    questions.map(({ _count, group, ...rest }) => ({
      ...rest,
      points: Number(rest.points),
      group,
      optionCount: _count.options,
    })),
    buildPageMeta(query.page, query.perPage, total),
  );
});

/** POST /api/questions - tambah soal ke bank (guru/admin). */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createQuestionSchema);

  const question = await prisma.question.create({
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

  writeAudit({
    actorId: auth.user.id,
    action: 'question.create',
    entityType: 'question',
    entityId: question.id,
    metadata: { type: body.type },
    request,
  });

  return created({ ...question, points: Number(question.points) });
});
