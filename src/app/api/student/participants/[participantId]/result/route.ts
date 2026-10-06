import { ParticipantStatus, QuizStatus, type ViolationType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { groupByCategory } from '@/lib/violations';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * GET /api/student/participants/{participantId}/result - hasil milik siswa.
 *
 * Pembahasan dan kunci jawaban hanya dibuka setelah pengerjaan selesai DAN
 * guru mengizinkan lewat opsi `showResult`.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  const { participantId } = await params;
  assertUuid(participantId, 'Data hasil tidak ditemukan');
  await rateLimit(`result:${participantId}`, 30, 60);

  const participant = await prisma.quizParticipant.findUnique({
    where: { id: participantId },
    select: {
      id: true,
      studentId: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      wrongCount: true,
      unansweredCount: true,
      totalViolations: true,
      startedAt: true,
      submittedAt: true,
      kickReason: true,
      quiz: {
        select: {
          id: true,
          title: true,
          showResult: true,
          passingScore: true,
          status: true,
          scheduledEndAt: true,
          subject: { select: { code: true, name: true } },
          _count: { select: { questions: true } },
        },
      },
    },
  });

  if (!participant) throw ApiError.notFound('Data hasil tidak ditemukan');
  if (participant.studentId !== auth.user.id) {
    throw ApiError.forbidden('Anda hanya dapat melihat hasil milik sendiri');
  }

  const finishedStatuses: ParticipantStatus[] = [
    ParticipantStatus.SUBMITTED,
    ParticipantStatus.ABANDONED,
    ParticipantStatus.KICKED,
    ParticipantStatus.DISQUALIFIED,
  ];
  const finished = finishedStatuses.includes(participant.status);

  if (!finished) {
    throw ApiError.unprocessable('Hasil baru tersedia setelah Anda mengumpulkan jawaban');
  }

  const violationCounts = await prisma.violationLog.groupBy({
    by: ['type'],
    where: { participantId },
    _count: { _all: true },
  });

  const base = {
    participantId: participant.id,
    status: participant.status,
    quiz: {
      id: participant.quiz.id,
      title: participant.quiz.title,
      subject: participant.quiz.subject,
      questionCount: participant.quiz._count.questions,
      passingScore: participant.quiz.passingScore,
    },
    startedAt: participant.startedAt,
    submittedAt: participant.submittedAt,
    kickReason: participant.kickReason,
    violations: {
      total: participant.totalViolations,
      categories: groupByCategory(
        violationCounts.map((c) => ({ type: c.type as ViolationType, count: c._count._all })),
      ),
    },
  };

  if (!participant.quiz.showResult) {
    return ok({
      ...base,
      result: null,
      message: 'Nilai belum dipublikasikan oleh pengajar',
    });
  }

  // Pembahasan & kunci jawaban TIDAK boleh keluar selama quiz masih berlangsung.
  // Siswa yang submit lebih awal tidak boleh menerima isCorrect/explanation/opsi
  // benar, karena dapat menyebarkannya ke rekan yang masih mengerjakan. Nilai
  // (skor) tetap boleh ditampilkan; yang dikunci adalah bagian `review`.
  //
  // `showResult` adalah gerbang guru, gerbang ini adalah integritas quiz: review
  // baru dikirim bila quiz sudah COMPLETED atau jadwal selesainya sudah lewat.
  const quizStillLive =
    participant.quiz.status === QuizStatus.ONGOING ||
    (participant.quiz.status === QuizStatus.SCHEDULED &&
      participant.quiz.scheduledEndAt > new Date());
  if (quizStillLive) {
    return ok({
      ...base,
      result: {
        score: Number(participant.score),
        rawPoints: participant.rawPoints,
        maxPoints: participant.maxPoints,
        correctCount: participant.correctCount,
        wrongCount: participant.wrongCount,
        unansweredCount: participant.unansweredCount,
        isPassed: Number(participant.score) >= participant.quiz.passingScore,
      },
      review: null,
      message: 'Pembahasan dan kunci jawaban baru dibuka setelah quiz berakhir',
    });
  }

  const answers = await prisma.answer.findMany({
    where: { participantId },
    orderBy: { answeredAt: 'asc' },
    select: {
      id: true,
      isCorrect: true,
      pointsAwarded: true,
      textAnswer: true,
      selectedOptionId: true,
      selectedOptionIds: true,
      question: {
        select: {
          id: true,
          text: true,
          type: true,
          explanation: true,
          options: {
            orderBy: { orderIndex: 'asc' },
            select: { id: true, label: true, text: true, isCorrect: true },
          },
        },
      },
    },
  });

  return ok({
    ...base,
    result: {
      score: Number(participant.score),
      rawPoints: participant.rawPoints,
      maxPoints: participant.maxPoints,
      correctCount: participant.correctCount,
      wrongCount: participant.wrongCount,
      unansweredCount: participant.unansweredCount,
      isPassed: Number(participant.score) >= participant.quiz.passingScore,
    },
    review: answers,
  });
});
