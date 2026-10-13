import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createQuestionGroupSchema, listQuestionGroupsSchema } from '@/lib/validators/question';
import { writeAudit } from '@/lib/audit';
import { assertSubjectExists } from '@/lib/services/subjects';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** GET /api/question-groups - daftar kelompok bank soal. */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listQuestionGroupsSchema);

  const where: Prisma.QuestionGroupWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.subjectId ? { subjectId: query.subjectId } : {}),
    ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [total, groups] = await prisma.$transaction([
    prisma.questionGroup.count({ where }),
    prisma.questionGroup.findMany({
      where,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        subjectId: true,
        createdAt: true,
        creator: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        _count: { select: { questions: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
    }),
  ]);

  return paginated(
    groups.map(({ _count, ...rest }) => ({ ...rest, questionCount: _count.questions })),
    buildPageMeta(query.page, query.perPage, total),
  );
});

/** POST /api/question-groups - buat kelompok soal (guru/admin). */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createQuestionGroupSchema);
  await assertSubjectExists(body.subjectId);

  const group = await prisma.questionGroup.create({
    data: {
      title: body.title,
      description: body.description,
      subjectId: body.subjectId ?? null,
      createdBy: auth.user.id,
    },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      subjectId: true,
      subject: { select: { id: true, name: true } },
    },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'question_group.create',
    entityType: 'question_group',
    entityId: group.id,
    request,
  });

  return created(group);
});
