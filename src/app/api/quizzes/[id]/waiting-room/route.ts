import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { effectiveStatus } from '@/lib/services/quiz-schedule';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/quizzes/{id}/waiting-room
 *
 * Menampilkan judul quiz, peserta yang sudah join, dan siapa saja yang belum,
 * sebagai dasar guru memutuskan kapan menekan tombol Start.
 * Endpoint ini dirancang untuk di-poll setiap beberapa detik oleh klien.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      createdById: true,
      status: true,
      joinCode: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      maxViolations: true,
      shuffleQuestions: true,
      targets: { select: { classroom: { select: { id: true, name: true } } } },
      _count: { select: { questions: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId: id },
    orderBy: [{ joinedAt: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      status: true,
      joinedAt: true,
      lastSeenAt: true,
      deviceId: true,
      student: {
        select: {
          id: true,
          fullName: true,
          nis: true,
          avatarUrl: true,
          enrollments: { select: { classroom: { select: { id: true, name: true } } } },
        },
      },
    },
  });

  const mapped = participants.map((p) => ({
    participantId: p.id,
    status: p.status,
    joinedAt: p.joinedAt,
    lastSeenAt: p.lastSeenAt,
    deviceId: p.deviceId,
    student: {
      id: p.student.id,
      fullName: p.student.fullName,
      nis: p.student.nis,
      avatarUrl: p.student.avatarUrl,
      classrooms: p.student.enrollments.map((e) => e.classroom),
    },
  }));

  const joined = mapped.filter((p) => p.status !== ParticipantStatus.INVITED);
  const notJoined = mapped.filter((p) => p.status === ParticipantStatus.INVITED);

  return ok({
    quiz: {
      id: quiz.id,
      title: quiz.title,
      status: quiz.status,
      effectiveStatus: effectiveStatus(quiz),
      joinCode: quiz.joinCode,
      scheduledStartAt: quiz.scheduledStartAt,
      scheduledEndAt: quiz.scheduledEndAt,
      durationMinutes: quiz.durationMinutes,
      maxViolations: quiz.maxViolations,
      shuffleQuestions: quiz.shuffleQuestions,
      questionCount: quiz._count.questions,
      classrooms: quiz.targets.map((t) => t.classroom),
    },
    summary: {
      invited: mapped.length,
      joined: joined.length,
      notJoined: notJoined.length,
      // Tombol Start baru bermakna kalau ada yang sudah menunggu.
      canStart: quiz.status === 'SCHEDULED' && joined.length > 0 && quiz._count.questions > 0,
    },
    joined,
    notJoined,
  });
});
