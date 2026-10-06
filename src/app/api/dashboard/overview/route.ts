import { ParticipantStatus, Prisma, QuizStatus, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { requireAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Field ringkas untuk kartu quiz di dashboard. */
const quizCardSelect = {
  id: true,
  title: true,
  status: true,
  joinCode: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  durationMinutes: true,
  subject: { select: { id: true, code: true, name: true } },
} satisfies Prisma.QuizSelect;

/** Salam berbahasa Indonesia berdasarkan jam server. */
function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

/**
 * Lengkapi hitungan per status agar setiap status selalu muncul (default 0).
 * Bentuk _count dibuat longgar karena tipe hasil groupBy melebar saat dipakai
 * di dalam prisma.$transaction([...]).
 */
function toStatusCounts(
  groups: ReadonlyArray<{ status: QuizStatus; _count?: { _all?: number | null } | boolean | null }>,
): Record<QuizStatus, number> {
  const counts: Record<QuizStatus, number> = {
    [QuizStatus.DRAFT]: 0,
    [QuizStatus.SCHEDULED]: 0,
    [QuizStatus.ONGOING]: 0,
    [QuizStatus.COMPLETED]: 0,
    [QuizStatus.CANCELLED]: 0,
  };
  for (const group of groups) {
    const count = group._count;
    if (count && typeof count === 'object') counts[group.status] = count._all ?? 0;
  }
  return counts;
}

/**
 * GET /api/dashboard/overview - kartu ringkasan beranda.
 *
 * Isi kartu dibatasi per peran: admin melihat agregat sekolah, guru hanya
 * miliknya, siswa melihat jadwal serta hasil pribadinya. Hitungan digabung
 * dalam satu transaksi agar hemat round-trip ke database.
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireAuth(request);
  const now = new Date();
  const welcome = {
    fullName: auth.user.fullName,
    role: auth.user.role,
    greeting: greetingForHour(now.getHours()),
  };

  if (auth.user.role === Role.ADMIN) {
    const [
      activeStudents,
      activeTeachers,
      totalClassrooms,
      totalQuestions,
      totalQuizzes,
      quizStatusGroups,
      recentQuizzes,
      upcomingQuizzes,
    ] = await prisma.$transaction([
      prisma.user.count({ where: { role: Role.STUDENT, isActive: true } }),
      prisma.user.count({ where: { role: Role.TEACHER, isActive: true } }),
      prisma.classroom.count(),
      prisma.question.count(),
      prisma.quiz.count(),
      prisma.quiz.groupBy({ by: ['status'], _count: { _all: true }, orderBy: { status: 'asc' } }),
      prisma.quiz.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { ...quizCardSelect, createdBy: { select: { id: true, fullName: true } } },
      }),
      prisma.quiz.findMany({
        where: { status: QuizStatus.SCHEDULED, scheduledStartAt: { gte: now } },
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
        select: { ...quizCardSelect, createdBy: { select: { id: true, fullName: true } } },
      }),
    ]);

    return ok({
      welcome,
      stats: {
        activeStudents,
        activeTeachers,
        totalClassrooms,
        totalQuestions,
        totalQuizzes,
        quizByStatus: toStatusCounts(quizStatusGroups),
      },
      recentQuizzes,
      upcomingQuizzes,
    });
  }

  if (auth.user.role === Role.TEACHER) {
    const me = auth.user.id;
    const [questionsCreated, quizStatusGroups, ongoingQuizzes, upcomingQuizzes] =
      await prisma.$transaction([
        prisma.question.count({ where: { createdById: me } }),
        prisma.quiz.groupBy({
          by: ['status'],
          where: { createdById: me },
          _count: { _all: true },
          orderBy: { status: 'asc' },
        }),
        prisma.quiz.findMany({
          where: { createdById: me, status: QuizStatus.ONGOING },
          orderBy: { startedAt: 'desc' },
          select: quizCardSelect,
        }),
        prisma.quiz.findMany({
          where: { createdById: me, status: QuizStatus.SCHEDULED, scheduledStartAt: { gte: now } },
          orderBy: { scheduledStartAt: 'asc' },
          take: 5,
          select: quizCardSelect,
        }),
      ]);

    return ok({
      welcome,
      stats: {
        questionsCreated,
        quizByStatus: toStatusCounts(quizStatusGroups),
      },
      ongoingQuizzes,
      upcomingQuizzes,
    });
  }

  // STUDENT - hanya data pribadi siswa.
  const me = auth.user.id;
  const [joinedQuizzes, scoreAgg, violationAgg, upcomingQuizzes, recentResults] =
    await prisma.$transaction([
      prisma.quizParticipant.count({ where: { studentId: me } }),
      prisma.quizParticipant.aggregate({
        where: { studentId: me, status: ParticipantStatus.SUBMITTED },
        _avg: { score: true },
      }),
      prisma.quizParticipant.aggregate({
        where: { studentId: me },
        _sum: { totalViolations: true },
      }),
      // Quiz terjadwal untuk kelas yang diikuti siswa.
      prisma.quiz.findMany({
        where: {
          status: QuizStatus.SCHEDULED,
          scheduledStartAt: { gte: now },
          targets: { some: { classroom: { enrollments: { some: { studentId: me } } } } },
        },
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
        select: quizCardSelect,
      }),
      prisma.quizParticipant.findMany({
        where: { studentId: me, status: ParticipantStatus.SUBMITTED },
        orderBy: { submittedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          score: true,
          correctCount: true,
          wrongCount: true,
          submittedAt: true,
          quiz: { select: { id: true, title: true, passingScore: true } },
        },
      }),
    ]);

  return ok({
    welcome,
    stats: {
      joinedQuizzes,
      // score adalah Decimal; dikonversi ke number agar ringkas di sisi klien.
      averageScore: scoreAgg._avg.score ? Number(scoreAgg._avg.score) : 0,
      totalViolations: violationAgg._sum.totalViolations ?? 0,
    },
    upcomingQuizzes,
    recentResults: recentResults.map(({ score, ...rest }) => ({ ...rest, score: Number(score) })),
  });
});
