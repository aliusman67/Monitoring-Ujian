import { ParticipantStatus, type ViolationType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { autoSubmitExpired } from '@/lib/services/participant';
import { groupByCategory } from '@/lib/violations';
import { effectiveStatus } from '@/lib/services/quiz-schedule';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/quizzes/{id}/results - detail History: informasi quiz + leaderboard.
 *
 * Leaderboard diurutkan skor menurun lalu waktu submit menaik, sehingga pada
 * skor sama peserta yang selesai lebih cepat berada di atas.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  await rateLimit(`results:${auth.user.id}`, 60, 60);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      createdById: true,
      status: true,
      joinCode: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      maxViolations: true,
      shuffleQuestions: true,
      passingScore: true,
      startedAt: true,
      endedAt: true,
      createdAt: true,
      subject: { select: { id: true, code: true, name: true } },
      createdBy: { select: { id: true, fullName: true } },
      targets: { select: { classroom: { select: { id: true, name: true } } } },
      questions: { select: { points: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  // Pastikan tidak ada peserta yang tertinggal berstatus IN_PROGRESS.
  await autoSubmitExpired(id);

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId: id, status: { not: ParticipantStatus.INVITED } },
    orderBy: [{ score: 'desc' }, { submittedAt: 'asc' }],
    select: {
      id: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      wrongCount: true,
      unansweredCount: true,
      totalViolations: true,
      lastViolationAt: true,
      startedAt: true,
      submittedAt: true,
      kickReason: true,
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

  const participantIds = participants.map((p) => p.id);

  const violationCounts = participantIds.length
    ? await prisma.violationLog.groupBy({
        by: ['participantId', 'type'],
        where: { participantId: { in: participantIds } },
        _count: { _all: true },
      })
    : [];

  const countsByParticipant = new Map<string, Array<{ type: ViolationType; count: number }>>();
  for (const row of violationCounts) {
    const list = countsByParticipant.get(row.participantId) ?? [];
    list.push({ type: row.type, count: row._count._all });
    countsByParticipant.set(row.participantId, list);
  }

  const leaderboard = participants.map((p, index) => ({
    rank: index + 1,
    participantId: p.id,
    student: {
      id: p.student.id,
      fullName: p.student.fullName,
      nis: p.student.nis,
      avatarUrl: p.student.avatarUrl,
      classrooms: p.student.enrollments.map((e) => e.classroom),
    },
    status: p.status,
    score: Number(p.score),
    rawPoints: p.rawPoints,
    maxPoints: p.maxPoints,
    correctCount: p.correctCount,
    wrongCount: p.wrongCount,
    unansweredCount: p.unansweredCount,
    isPassed: Number(p.score) >= quiz.passingScore,
    totalAlerts: p.totalViolations,
    lastAlertAt: p.lastViolationAt,
    // Struktur untuk komponen collapsible kategori pelanggaran.
    violationCategories: groupByCategory(countsByParticipant.get(p.id) ?? []),
    durationSeconds:
      p.startedAt && p.submittedAt
        ? Math.round((p.submittedAt.getTime() - p.startedAt.getTime()) / 1000)
        : null,
    startedAt: p.startedAt,
    submittedAt: p.submittedAt,
    kickReason: p.kickReason,
  }));

  const scores = leaderboard.map((row) => row.score);
  const sorted = [...scores].sort((a, b) => a - b);
  const median =
    sorted.length === 0
      ? 0
      : sorted.length % 2 === 1
        ? sorted[(sorted.length - 1) / 2]!
        : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;

  const round2 = (value: number) => Math.round(value * 100) / 100;

  return ok({
    quiz: {
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      status: quiz.status,
      effectiveStatus: effectiveStatus(quiz),
      joinCode: quiz.joinCode,
      subject: quiz.subject,
      createdBy: quiz.createdBy,
      classrooms: quiz.targets.map((t) => t.classroom),
      scheduledStartAt: quiz.scheduledStartAt,
      scheduledEndAt: quiz.scheduledEndAt,
      startedAt: quiz.startedAt,
      endedAt: quiz.endedAt,
      durationMinutes: quiz.durationMinutes,
      maxViolations: quiz.maxViolations,
      shuffleQuestions: quiz.shuffleQuestions,
      passingScore: quiz.passingScore,
      questionCount: quiz.questions.length,
      totalPoints: quiz.questions.reduce((sum, q) => sum + q.points, 0),
    },
    statistics: {
      participantCount: leaderboard.length,
      submittedCount: leaderboard.filter((r) => r.status === ParticipantStatus.SUBMITTED).length,
      kickedCount: leaderboard.filter(
        (r) =>
          r.status === ParticipantStatus.KICKED || r.status === ParticipantStatus.DISQUALIFIED,
      ).length,
      passedCount: leaderboard.filter((r) => r.isPassed).length,
      averageScore: scores.length ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : 0,
      medianScore: round2(median),
      highestScore: scores.length ? Math.max(...scores) : 0,
      lowestScore: scores.length ? Math.min(...scores) : 0,
      totalAlerts: leaderboard.reduce((sum, r) => sum + r.totalAlerts, 0),
      participantsWithAlerts: leaderboard.filter((r) => r.totalAlerts > 0).length,
    },
    leaderboard,
  });
});
