import { prisma } from '@/lib/prisma';
import {
  ApiError,
  buildPageMeta,
  created,
  handle,
  ok,
  parseBody,
  parseQuery,
} from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createQuizSchema, listQuizzesSchema } from '@/lib/validators/quiz';
import { findScheduleConflicts } from '@/lib/services/quiz-schedule';
import { writeAudit } from '@/lib/audit';
import { RoleName } from '@/lib/roles';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes - daftar quiz. Guru hanya melihat miliknya; admin semua.
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const query = parseQuery(request, listQuizzesSchema);

  const where: Prisma.QuizWhereInput = {
    ...(auth.user.role === RoleName.TEACHER ? { createdBy: auth.user.id } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  // Cakupan milik (guru hanya miliknya) TANPA filter status/search - dipakai
  // untuk baris ringkasan "1 berlangsung · 5 terjadwal · 2 draft · N selesai"
  // di halaman daftar quiz (desain manajemen-quiz-next).
  const ownerWhere: Prisma.QuizWhereInput =
    auth.user.role === RoleName.TEACHER ? { createdBy: auth.user.id } : {};

  const [total, quizzes, statusGroups] = await prisma.$transaction([
    prisma.quiz.count({ where }),
    prisma.quiz.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        maxViolations: true,
        passingScore: true,
        agama: true,
        createdAt: true,
        creator: { select: { id: true, name: true } },
        _count: { select: { participants: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
    }),
    prisma.quiz.groupBy({
      by: ['status'],
      where: ownerWhere,
      _count: { _all: true },
      orderBy: { status: 'asc' },
    }),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const group of statusGroups) {
    statusCounts[group.status] = typeof group._count === 'object' ? (group._count?._all ?? 0) : 0;
  }

  return ok(
    quizzes.map(({ _count, ...rest }) => ({ ...rest, participantCount: _count.participants })),
    { ...buildPageMeta(query.page, query.perPage, total), statusCounts },
  );
});

/**
 * POST /api/quizzes - buat quiz DRAFT lengkap dengan pick soal & target.
 * Konflik jadwal dengan quiz scheduled/ongoing lain ditolak 409 + detail.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createQuizSchema);

  const conflicts = await findScheduleConflicts({
    scheduledStartAt: body.scheduledStartAt,
    scheduledEndAt: body.scheduledEndAt,
    classIds: body.targets.map((target) => target.classId).filter((v): v is number => v !== undefined),
    studentIds: body.targets.map((target) => target.studentId).filter((v): v is number => v !== undefined),
    agama: body.agama ?? null,
  });
  if (conflicts.length > 0) {
    throw ApiError.conflict('Jadwal bentrok dengan quiz lain', { conflicts });
  }

  const questions = await prisma.question.findMany({
    where: { id: { in: body.questions.map((pick) => pick.sourceQuestionId) } },
    select: { id: true, type: true, content: true, points: true, explanation: true, imageUrl: true },
  });
  const questionById = new Map(questions.map((question) => [question.id, question]));
  // Periode riwayat siswa = tahun ajaran aktif saat quiz dibuat.
  const activeYear = await prisma.academicYear.findFirst({ where: { isActive: true }, select: { id: true } });

  const quiz = await prisma.$transaction(async (tx) => {
    const createdQuiz = await tx.quiz.create({
      data: {
        createdBy: auth.user.id,
        academicYearId: activeYear?.id ?? null,
        title: body.title,
        description: body.description,
        scheduledStartAt: body.scheduledStartAt,
        scheduledEndAt: body.scheduledEndAt,
        maxViolations: body.maxViolations,
        randomizeQuestions: body.randomizeQuestions,
        randomizeAnswers: body.randomizeAnswers,
        passingScore: body.passingScore,
        showResultToStudent: body.showResultToStudent,
        agama: body.agama ?? null,
        status: 'draft',
        targets: {
          create: body.targets.map((target) => ({
            classId: target.classId,
            studentId: target.studentId,
          })),
        },
      },
      select: { id: true },
    });

    let order = 1;
    for (const pick of body.questions) {
      const source = questionById.get(pick.sourceQuestionId);
      if (!source) {
        throw ApiError.unprocessable(`Soal id ${pick.sourceQuestionId} tidak ditemukan`);
      }
      await tx.quizQuestion.create({
        data: {
          quizId: createdQuiz.id,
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

    return tx.quiz.findUniqueOrThrow({ where: { id: createdQuiz.id }, select: { id: true, title: true, status: true } });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.create',
    entityType: 'quiz',
    entityId: quiz.id,
    request,
  });

  return created(quiz);
});
