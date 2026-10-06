import type { ViolationType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { groupByCategory, VIOLATION_CATALOG } from '@/lib/violations';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; participantId: string }> };

/**
 * GET /api/quizzes/{id}/participants/{participantId}
 *
 * Detail satu peserta: ringkasan nilai, rincian pelanggaran per kategori, dan
 * linimasa kejadian. Dipakai panel samping di Live Monitoring maupun bagian
 * collapsible di halaman hasil.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id, participantId } = await params;
  assertUuid(id, 'Peserta tidak ditemukan pada quiz ini');
  assertUuid(participantId, 'Peserta tidak ditemukan pada quiz ini');
  await rateLimit(`participant-detail:${participantId}`, 60, 60);

  const participant = await prisma.quizParticipant.findUnique({
    where: { id: participantId },
    select: {
      id: true,
      quizId: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      wrongCount: true,
      unansweredCount: true,
      totalViolations: true,
      lastViolationAt: true,
      joinedAt: true,
      startedAt: true,
      deadlineAt: true,
      submittedAt: true,
      lastSeenAt: true,
      kickedAt: true,
      kickReason: true,
      ipAddress: true,
      userAgent: true,
      deviceId: true,
      student: {
        select: {
          id: true,
          fullName: true,
          nis: true,
          email: true,
          avatarUrl: true,
          enrollments: { select: { classroom: { select: { id: true, name: true } } } },
        },
      },
      kickedBy: { select: { id: true, fullName: true } },
      quiz: {
        select: {
          id: true,
          title: true,
          createdById: true,
          passingScore: true,
          maxViolations: true,
          _count: { select: { questions: true } },
        },
      },
    },
  });

  if (!participant || participant.quizId !== id) {
    throw ApiError.notFound('Peserta tidak ditemukan pada quiz ini');
  }
  assertOwnerOrAdmin(auth, participant.quiz.createdById);

  const [counts, timeline, answers] = await Promise.all([
    prisma.violationLog.groupBy({
      by: ['type'],
      where: { participantId },
      _count: { _all: true },
    }),
    prisma.violationLog.findMany({
      where: { participantId },
      orderBy: { detectedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        type: true,
        severity: true,
        durationMs: true,
        metadata: true,
        screenshotUrl: true,
        detectedAt: true,
      },
    }),
    prisma.answer.findMany({
      where: { participantId },
      orderBy: { answeredAt: 'asc' },
      select: {
        id: true,
        questionId: true,
        isCorrect: true,
        pointsAwarded: true,
        isFlagged: true,
        timeSpentSeconds: true,
        answeredAt: true,
        question: { select: { text: true, type: true } },
      },
    }),
  ]);

  const normalizedCounts = counts.map((c) => ({
    type: c.type as ViolationType,
    count: c._count._all,
  }));

  return ok({
    participant: {
      id: participant.id,
      status: participant.status,
      student: {
        id: participant.student.id,
        fullName: participant.student.fullName,
        nis: participant.student.nis,
        email: participant.student.email,
        avatarUrl: participant.student.avatarUrl,
        classrooms: participant.student.enrollments.map((e) => e.classroom),
      },
      joinedAt: participant.joinedAt,
      startedAt: participant.startedAt,
      deadlineAt: participant.deadlineAt,
      submittedAt: participant.submittedAt,
      lastSeenAt: participant.lastSeenAt,
      kickedAt: participant.kickedAt,
      kickReason: participant.kickReason,
      kickedBy: participant.kickedBy,
      device: {
        ipAddress: participant.ipAddress,
        userAgent: participant.userAgent,
        deviceId: participant.deviceId,
      },
    },
    result: {
      score: Number(participant.score),
      rawPoints: participant.rawPoints,
      maxPoints: participant.maxPoints,
      correctCount: participant.correctCount,
      wrongCount: participant.wrongCount,
      unansweredCount: participant.unansweredCount,
      totalQuestions: participant.quiz._count.questions,
      passingScore: participant.quiz.passingScore,
      isPassed: Number(participant.score) >= participant.quiz.passingScore,
    },
    violations: {
      total: participant.totalViolations,
      lastAt: participant.lastViolationAt,
      maxAllowed: participant.quiz.maxViolations,
      categories: groupByCategory(normalizedCounts),
      timeline: timeline.map((v) => ({
        ...v,
        label: VIOLATION_CATALOG[v.type].label,
        category: VIOLATION_CATALOG[v.type].category,
      })),
    },
    answers,
  });
});
