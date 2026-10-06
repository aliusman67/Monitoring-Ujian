import { Prisma, QuizStatus, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { generateJoinCode } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';
import { skipTake } from '@/lib/validators/common';
import { createQuizSchema, listQuizzesSchema } from '@/lib/validators/quiz';
import { assertNoScheduleConflict, effectiveStatus } from '@/lib/services/quiz-schedule';

export const dynamic = 'force-dynamic';

const SORTABLE = new Set(['createdAt', 'scheduledStartAt', 'title', 'updatedAt']);

/**
 * GET /api/quizzes - daftar quiz untuk halaman Overview dan History.
 *
 * Filter status memakai kolom `status` di database, sementara setiap item juga
 * membawa `effectiveStatus` yang memperhitungkan jadwal yang sudah lewat.
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const query = parseQuery(request, listQuizzesSchema);

  const where: Prisma.QuizWhereInput = {
    // Guru hanya melihat quiz miliknya; admin melihat seluruh quiz.
    // FILTER TIDAK BOLEH DITIMPA QUERY: sebelumnya `query.createdById` dievaluasi
    // setelah scope guru pada object literal yang sama, sehingga `?createdById=<id>`
    // membuat guru A melihat daftar quiz guru B lengkap dengan joinCode-nya.
    ...(auth.user.role === Role.TEACHER
      ? { createdById: auth.user.id }
      : query.createdById
        ? { createdById: query.createdById }
        : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.subjectId ? { subjectId: query.subjectId } : {}),
    ...(query.classroomId ? { targets: { some: { classroomId: query.classroomId } } } : {}),
    ...(query.from || query.to
      ? {
          scheduledStartAt: {
            ...(query.from ? { gte: query.from } : {}),
            ...(query.to ? { lte: query.to } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
            { joinCode: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const sortBy = query.sortBy && SORTABLE.has(query.sortBy) ? query.sortBy : 'createdAt';

  const [total, quizzes] = await prisma.$transaction([
    prisma.quiz.count({ where }),
    prisma.quiz.findMany({
      where,
      ...skipTake(query),
      orderBy: { [sortBy]: query.sortDir },
      select: {
        id: true,
        title: true,
        status: true,
        joinCode: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        durationMinutes: true,
        maxViolations: true,
        shuffleQuestions: true,
        startedAt: true,
        endedAt: true,
        createdAt: true,
        subject: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
        targets: { select: { classroom: { select: { id: true, name: true } } } },
        _count: { select: { questions: true, participants: true } },
      },
    }),
  ]);

  const items = quizzes.map(({ _count, targets, ...quiz }) => ({
    ...quiz,
    effectiveStatus: effectiveStatus(quiz),
    classrooms: targets.map((t) => t.classroom),
    questionCount: _count.questions,
    participantCount: _count.participants,
  }));

  return paginated(items, buildPageMeta(query.page, query.perPage, total));
});

/**
 * POST /api/quizzes - Form Create.
 *
 * Quiz selalu lahir sebagai DRAFT; publikasi dilakukan terpisah lewat
 * /api/quizzes/{id}/publish agar jadwal sempat ditinjau sebelum mengunci slot
 * waktu kelas.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createQuizSchema);

  await assertNoScheduleConflict({
    scheduledStartAt: body.scheduledStartAt,
    scheduledEndAt: body.scheduledEndAt,
    durationMinutes: body.durationMinutes,
    classroomIds: body.classroomIds,
  });

  const classrooms = await prisma.classroom.findMany({
    where: { id: { in: body.classroomIds }, isActive: true },
    select: { id: true },
  });
  if (classrooms.length !== body.classroomIds.length) {
    throw ApiError.unprocessable('Terdapat kelas yang tidak ditemukan atau sudah nonaktif', {
      classroomIds: 'Kelas tidak valid',
    });
  }

  const questionIds = body.questions.map((q) => q.questionId);
  const questions = questionIds.length
    ? await prisma.question.findMany({
        where: { id: { in: questionIds }, isActive: true },
        select: { id: true, points: true },
      })
    : [];

  if (questions.length !== questionIds.length) {
    throw ApiError.unprocessable('Terdapat soal yang tidak ditemukan atau sudah nonaktif', {
      questions: 'Soal tidak valid',
    });
  }

  const pointsById = new Map(questions.map((q) => [q.id, q.points]));

  const quiz = await prisma.$transaction(async (tx) => {
    // Kode join harus unik; tabrakan sangat jarang, tapi tetap dicoba ulang.
    let joinCode = generateJoinCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const exists = await tx.quiz.findUnique({ where: { joinCode }, select: { id: true } });
      if (!exists) break;
      joinCode = generateJoinCode();
    }

    return tx.quiz.create({
      data: {
        title: body.title,
        description: body.description ?? null,
        subjectId: body.subjectId ?? null,
        createdById: auth.user.id,
        status: QuizStatus.DRAFT,
        joinCode,
        scheduledStartAt: body.scheduledStartAt,
        scheduledEndAt: body.scheduledEndAt,
        durationMinutes: body.durationMinutes,
        maxViolations: body.maxViolations,
        autoKickOnMax: body.autoKickOnMax,
        shuffleQuestions: body.shuffleQuestions,
        shuffleOptions: body.shuffleOptions,
        showResult: body.showResult,
        passingScore: body.passingScore,
        targets: {
          create: body.classroomIds.map((classroomId) => ({ classroomId })),
        },
        questions: {
          create: body.questions.map((q, index) => ({
            questionId: q.questionId,
            orderIndex: index,
            points: q.points ?? pointsById.get(q.questionId) ?? 1,
          })),
        },
      },
      select: {
        id: true,
        title: true,
        status: true,
        joinCode: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        durationMinutes: true,
        maxViolations: true,
        shuffleQuestions: true,
        createdAt: true,
        targets: { select: { classroom: { select: { id: true, name: true } } } },
        _count: { select: { questions: true } },
      },
    });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.create',
    entityType: 'quiz',
    entityId: quiz.id,
    metadata: { title: quiz.title },
    request,
  });

  const { targets, _count, ...rest } = quiz;

  return created({
    ...rest,
    classrooms: targets.map((t) => t.classroom),
    questionCount: _count.questions,
  });
});
