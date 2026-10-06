import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { requireAuth } from '@/lib/auth';
import { RoleName } from '@/lib/roles';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

interface QuizRingkas {
  id: number;
  title: string;
  status: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  participantCount: number;
}

const QUIZ_RINGKAS_SELECT = {
  id: true,
  title: true,
  status: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  _count: { select: { participants: true } },
} satisfies Prisma.QuizSelect;

function toRingkas(quiz: Prisma.QuizGetPayload<{ select: typeof QUIZ_RINGKAS_SELECT }>): QuizRingkas {
  const { _count, ...rest } = quiz;
  return { ...rest, participantCount: _count.participants };
}

/**
 * GET /api/dashboard/overview - kartu ringkasan sesuai role + quiz
 * berlangsung/mendatang.
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireAuth(request);
  const now = new Date();

  const ongoingWhere: Prisma.QuizWhereInput = { status: 'ongoing' };
  const upcomingWhere: Prisma.QuizWhereInput = {
    status: 'scheduled',
    scheduledStartAt: { gte: now },
  };

  if (auth.user.role === RoleName.STUDENT) {
    const participantWhere = { userId: auth.user.id };
    const [upcoming, ongoing, submitted, scores] = await prisma.$transaction([
      prisma.quizParticipant.count({ where: { ...participantWhere, status: 'invited' } }),
      prisma.quizParticipant.count({ where: { ...participantWhere, status: { in: ['joined', 'in_progress'] } } }),
      prisma.quizParticipant.count({ where: { ...participantWhere, status: { in: ['submitted', 'timed_out'] } } }),
      prisma.quizParticipant.aggregate({
        where: { ...participantWhere, score: { not: null } },
        _avg: { score: true },
      }),
    ]);

    const quizzes = await prisma.quizParticipant.findMany({
      where: { ...participantWhere, quiz: { OR: [ongoingWhere, upcomingWhere] } },
      select: { quiz: { select: QUIZ_RINGKAS_SELECT } },
    });

    return ok({
      role: auth.user.role,
      cards: [
        { key: 'upcoming', label: 'Ujian mendatang', value: upcoming },
        { key: 'active', label: 'Sedang berjalan', value: ongoing },
        { key: 'done', label: 'Sudah dikerjakan', value: submitted },
        {
          key: 'average',
          label: 'Rata-rata nilai',
          value: scores._avg.score ? Math.round(Number(scores._avg.score) * 100) / 100 : 0,
        },
      ],
      ongoing: quizzes.map((entry) => toRingkas(entry.quiz)),
      upcoming: [],
    });
  }

  const scopeWhere: Prisma.QuizWhereInput =
    auth.user.role === RoleName.TEACHER ? { createdBy: auth.user.id } : {};

  const [userCounts, classCount, questionCount, quizByStatus, quizLists] = await Promise.all([
    prisma.user.groupBy({
      by: ['roleId'],
      _count: true,
      where: { status: 'active' },
      orderBy: { roleId: 'asc' },
    }) as unknown as Promise<Array<{ roleId: number; _count: number }>>,
    prisma.class.count({ where: { status: 'active' } }),
    prisma.question.count(),
    prisma.quiz.groupBy({
      by: ['status'],
      _count: true,
      where: scopeWhere,
      orderBy: { status: 'asc' },
    }) as unknown as Promise<Array<{ status: string; _count: number }>>,
    prisma.$transaction([
      prisma.quiz.findMany({
        where: { ...scopeWhere, ...ongoingWhere },
        select: QUIZ_RINGKAS_SELECT,
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
      }),
      prisma.quiz.findMany({
        where: { ...scopeWhere, ...upcomingWhere },
        select: QUIZ_RINGKAS_SELECT,
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
      }),
    ]),
  ]);
  const [ongoing, upcoming] = quizLists;

  const statusCount = (status: string) =>
    quizByStatus.find((row) => row.status === status)?._count ?? 0;

  if (auth.user.role === RoleName.TEACHER) {
    return ok({
      role: auth.user.role,
      cards: [
        { key: 'quizzes', label: 'Total quiz saya', value: quizByStatus.reduce((sum, row) => sum + (row._count), 0) },
        { key: 'ongoing', label: 'Sedang berlangsung', value: statusCount('ongoing') },
        { key: 'scheduled', label: 'Terjadwal', value: statusCount('scheduled') },
        { key: 'completed', label: 'Selesai', value: statusCount('completed') },
      ],
      ongoing: ongoing.map(toRingkas),
      upcoming: upcoming.map(toRingkas),
    });
  }

  // Admin: hitung pengguna aktif per role lewat tabel roles.
  const roles = await prisma.role.findMany({ select: { id: true, name: true } });
  const countByRole = (name: string) =>
    userCounts.find((row) => row.roleId === roles.find((role) => role.name === name)?.id)?._count ?? 0;

  return ok({
    role: auth.user.role,
    cards: [
      { key: 'students', label: 'Siswa aktif', value: countByRole(RoleName.STUDENT) },
      { key: 'teachers', label: 'Guru aktif', value: countByRole(RoleName.TEACHER) },
      { key: 'classes', label: 'Kelas aktif', value: classCount },
      { key: 'questions', label: 'Bank soal', value: questionCount },
      { key: 'ongoing', label: 'Ujian berlangsung', value: statusCount('ongoing') },
    ],
    ongoing: ongoing.map(toRingkas),
    upcoming: upcoming.map(toRingkas),
  });
});
