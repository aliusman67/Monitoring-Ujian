import { ParticipantStatus, Prisma, QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { buildPageMeta, handle, paginated, parseQuery } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { skipTake } from '@/lib/validators/common';
import { listQuizzesSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

/**
 * GET /api/student/quizzes - daftar quiz milik siswa.
 *
 * Mencakup quiz yang akan datang untuk kelasnya maupun riwayat yang sudah
 * diikuti, lengkap dengan status partisipasi agar klien mobile tahu apakah
 * tombolnya "Ikuti", "Lanjutkan", atau "Lihat hasil".
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireStudent(request);
  const query = parseQuery(request, listQuizzesSchema);

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: auth.user.id },
    select: { classroomId: true },
  });
  const classroomIds = enrollments.map((e) => e.classroomId);

  const where: Prisma.QuizWhereInput = {
    // Siswa hanya melihat quiz yang ditujukan ke kelasnya, dan tidak pernah DRAFT.
    status: query.status ?? { in: [QuizStatus.SCHEDULED, QuizStatus.ONGOING, QuizStatus.COMPLETED] },
    OR: [
      { targets: { some: { classroomId: { in: classroomIds } } } },
      { participants: { some: { studentId: auth.user.id } } },
    ],
    ...(query.subjectId ? { subjectId: query.subjectId } : {}),
    ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
    ...(query.from || query.to
      ? {
          scheduledStartAt: {
            ...(query.from ? { gte: query.from } : {}),
            ...(query.to ? { lte: query.to } : {}),
          },
        }
      : {}),
  };

  const [total, quizzes] = await prisma.$transaction([
    prisma.quiz.count({ where }),
    prisma.quiz.findMany({
      where,
      ...skipTake(query),
      orderBy: { scheduledStartAt: query.sortDir },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        durationMinutes: true,
        maxViolations: true,
        passingScore: true,
        showResult: true,
        subject: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
        _count: { select: { questions: true } },
        participants: {
          where: { studentId: auth.user.id },
          select: {
            id: true,
            status: true,
            score: true,
            totalViolations: true,
            deadlineAt: true,
            submittedAt: true,
          },
        },
      },
    }),
  ]);

  const items = quizzes.map(({ participants, _count, ...quiz }) => {
    const me = participants[0] ?? null;
    const canJoin =
      quiz.status === QuizStatus.SCHEDULED || quiz.status === QuizStatus.ONGOING;
    const isFinished =
      me?.status === ParticipantStatus.SUBMITTED ||
      me?.status === ParticipantStatus.ABANDONED ||
      me?.status === ParticipantStatus.KICKED ||
      me?.status === ParticipantStatus.DISQUALIFIED;

    return {
      ...quiz,
      questionCount: _count.questions,
      participation: me
        ? {
            participantId: me.id,
            status: me.status,
            // Nilai disembunyikan bila guru mematikan opsi tampilkan hasil.
            score: quiz.showResult && isFinished ? Number(me.score) : null,
            totalViolations: me.totalViolations,
            deadlineAt: me.deadlineAt,
            submittedAt: me.submittedAt,
          }
        : null,
      action: isFinished
        ? 'VIEW_RESULT'
        : me?.status === ParticipantStatus.IN_PROGRESS
          ? 'CONTINUE'
          : canJoin
            ? 'JOIN'
            : 'LOCKED',
    };
  });

  return paginated(items, buildPageMeta(query.page, query.perPage, total));
});
