import { ParticipantStatus, QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { publish } from '@/lib/services/event-bus';
import { TERMINAL_STATUSES } from '@/lib/services/participant';
import { shuffle } from '@/lib/services/scoring';
import { joinQuizSchema } from '@/lib/validators/quiz';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/student/quizzes/join - siswa masuk ke waiting room lewat kode join.
 *
 * Jika quiz sudah ONGOING, siswa yang terlambat langsung berstatus
 * IN_PROGRESS dengan deadline dihitung dari saat ini, tapi tetap dibatasi
 * jadwal selesai quiz supaya tidak melampaui sesi ujian.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStudent(request);
  await assertSignedRequest(request, auth);
  const body = await parseBody(request, joinQuizSchema);

  // Tebakan kode join dibatasi agar bank kode 6 karakter tidak bisa disapu.
  await rateLimit(`join:${auth.user.id}`, 15, 300);

  const quiz = await prisma.quiz.findUnique({
    where: { joinCode: body.joinCode },
    select: {
      id: true,
      title: true,
      status: true,
      durationMinutes: true,
      maxViolations: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      targets: { select: { classroomId: true } },
      _count: { select: { questions: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Kode quiz tidak ditemukan');

  if (quiz.status === QuizStatus.DRAFT) {
    throw ApiError.unprocessable('Quiz belum dibuka oleh pengajar');
  }
  if (quiz.status === QuizStatus.COMPLETED || quiz.status === QuizStatus.CANCELLED) {
    throw ApiError.unprocessable('Quiz sudah berakhir');
  }
  if (new Date() > quiz.scheduledEndAt) {
    throw ApiError.unprocessable('Jadwal quiz sudah terlewat');
  }

  const enrollment = await prisma.classEnrollment.findFirst({
    where: {
      studentId: auth.user.id,
      classroomId: { in: quiz.targets.map((t) => t.classroomId) },
    },
    select: { id: true },
  });
  if (!enrollment) {
    throw ApiError.forbidden('Anda tidak terdaftar pada kelas peserta quiz ini');
  }

  const existing = await prisma.quizParticipant.findUnique({
    where: { quizId_studentId: { quizId: quiz.id, studentId: auth.user.id } },
    select: { id: true, status: true, startedAt: true, deadlineAt: true, questionOrder: true },
  });

  if (existing && TERMINAL_STATUSES.includes(existing.status)) {
    throw ApiError.conflict('Anda sudah menyelesaikan atau dikeluarkan dari quiz ini');
  }

  const now = new Date();
  const isOngoing = quiz.status === QuizStatus.ONGOING;

  // Deadline tidak boleh melewati jadwal selesai quiz.
  const rawDeadline = new Date(now.getTime() + quiz.durationMinutes * 60 * 1000);
  const deadlineAt = rawDeadline > quiz.scheduledEndAt ? quiz.scheduledEndAt : rawDeadline;

  let questionOrder = existing?.questionOrder ?? [];
  if (isOngoing && questionOrder.length === 0) {
    const ids = (
      await prisma.quizQuestion.findMany({
        where: { quizId: quiz.id },
        orderBy: { orderIndex: 'asc' },
        select: { questionId: true },
      })
    ).map((q) => q.questionId);
    questionOrder = quiz.shuffleQuestions ? shuffle(ids) : ids;
  }

  const participant = await prisma.quizParticipant.upsert({
    where: { quizId_studentId: { quizId: quiz.id, studentId: auth.user.id } },
    create: {
      quizId: quiz.id,
      studentId: auth.user.id,
      status: isOngoing ? ParticipantStatus.IN_PROGRESS : ParticipantStatus.JOINED,
      joinedAt: now,
      lastSeenAt: now,
      ...(isOngoing ? { startedAt: now, deadlineAt, questionOrder } : {}),
      ipAddress: clientIp(request),
      userAgent: userAgent(request),
      deviceId: body.deviceId,
    },
    update: {
      status: isOngoing ? ParticipantStatus.IN_PROGRESS : ParticipantStatus.JOINED,
      joinedAt: existing?.startedAt ? undefined : now,
      lastSeenAt: now,
      // Peserta yang menyambung ulang mempertahankan deadline awalnya.
      ...(isOngoing && !existing?.startedAt ? { startedAt: now, deadlineAt, questionOrder } : {}),
      ipAddress: clientIp(request),
      userAgent: userAgent(request),
      deviceId: body.deviceId,
    },
    select: {
      id: true,
      status: true,
      joinedAt: true,
      startedAt: true,
      deadlineAt: true,
      totalViolations: true,
    },
  });

  publish(quiz.id, isOngoing ? 'participant.started' : 'participant.joined', {
    participantId: participant.id,
    studentId: auth.user.id,
    studentName: auth.user.fullName,
  });

  return ok({
    participantId: participant.id,
    status: participant.status,
    joinedAt: participant.joinedAt,
    startedAt: participant.startedAt,
    deadlineAt: participant.deadlineAt,
    remainingSeconds: participant.deadlineAt
      ? Math.max(0, Math.floor((participant.deadlineAt.getTime() - Date.now()) / 1000))
      : null,
    totalViolations: participant.totalViolations,
    quiz: {
      id: quiz.id,
      title: quiz.title,
      status: quiz.status,
      durationMinutes: quiz.durationMinutes,
      maxViolations: quiz.maxViolations,
      questionCount: quiz._count.questions,
      shuffleOptions: quiz.shuffleOptions,
      scheduledEndAt: quiz.scheduledEndAt,
    },
    serverTime: now.toISOString(),
  });
});
