import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createQuestionSchema, listQuestionsSchema } from '@/lib/validators/question';
import { skipTake } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const SORTABLE = new Set(['createdAt', 'updatedAt', 'difficulty', 'points', 'type', 'gradeLevel']);

/**
 * GET /api/questions - bank soal yang dipakai bersama seluruh staf.
 *
 * Guru TIDAK dibatasi hanya soal miliknya karena bank soal bersifat kolektif;
 * filter createdById tetap tersedia bila ingin menyaring. Opsi jawaban sengaja
 * tidak di-expose di endpoint list (apalagi isCorrect) agar kunci tidak bocor -
 * hanya jumlah opsi yang dikembalikan.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listQuestionsSchema);

  const where: Prisma.QuestionWhereInput = {};
  if (query.subjectId) where.subjectId = query.subjectId;
  if (query.type) where.type = query.type;
  if (query.difficulty) where.difficulty = query.difficulty;
  if (query.gradeLevel !== undefined) where.gradeLevel = query.gradeLevel;
  if (query.createdById) where.createdById = query.createdById;
  if (query.isActive !== undefined) where.isActive = query.isActive;
  if (query.search) {
    const term = query.search;
    // Prisma tidak punya pencarian array case-insensitive, jadi tag dicocokkan
    // dengan beberapa varian kapitalisasi sebagai pendekatan.
    const tagVariants = [...new Set([term, term.toLowerCase(), term.toUpperCase()])];
    where.OR = [
      { text: { contains: term, mode: 'insensitive' } },
      { tags: { hasSome: tagVariants } },
    ];
  }

  const sortBy = query.sortBy && SORTABLE.has(query.sortBy) ? query.sortBy : 'createdAt';
  // cast: key pengurutan dinamis tidak bisa diketik statis.
  const orderBy = { [sortBy]: query.sortDir } as unknown as Prisma.QuestionOrderByWithRelationInput;

  const [items, total] = await Promise.all([
    prisma.question.findMany({
      where,
      orderBy,
      ...skipTake(query),
      select: {
        id: true,
        type: true,
        difficulty: true,
        gradeLevel: true,
        text: true,
        points: true,
        tags: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        subject: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
        // options = jumlah opsi; quizQuestions = berapa quiz memakai soal ini.
        _count: { select: { options: true, quizQuestions: true } },
      },
    }),
    prisma.question.count({ where }),
  ]);

  return paginated(items, buildPageMeta(query.page, query.perPage, total));
});

/**
 * POST /api/questions - buat soal baru beserta opsinya dalam satu transaksi,
 * sehingga soal tidak pernah tersimpan tanpa opsi (atau sebaliknya).
 * createdById diambil dari identitas pembuat, bukan dari body.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createQuestionSchema);

  const question = await prisma.$transaction(async (tx) => {
    const row = await tx.question.create({
      data: {
        subjectId: body.subjectId ?? null,
        createdById: auth.user.id,
        type: body.type,
        difficulty: body.difficulty,
        gradeLevel: body.gradeLevel ?? null,
        text: body.text,
        imageUrl: body.imageUrl ?? null,
        points: body.points,
        explanation: body.explanation ?? null,
        answerKey: body.answerKey ?? null,
        tags: body.tags,
      },
      select: { id: true },
    });

    if (body.options.length > 0) {
      await tx.questionOption.createMany({
        // orderIndex mengikuti urutan array opsi yang dikirim klien.
        data: body.options.map((opt, index) => ({
          questionId: row.id,
          label: opt.label.toUpperCase(),
          text: opt.text,
          imageUrl: opt.imageUrl ?? null,
          isCorrect: opt.isCorrect,
          orderIndex: index,
        })),
      });
    }

    return row;
  });

  const full = await prisma.question.findUnique({
    where: { id: question.id },
    include: {
      options: { orderBy: { orderIndex: 'asc' } },
      subject: { select: { id: true, code: true, name: true } },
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

  return created(full);
});
