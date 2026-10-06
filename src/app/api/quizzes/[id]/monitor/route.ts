import { ParticipantStatus, type ViolationType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { autoSubmitExpired, TERMINAL_STATUSES } from '@/lib/services/participant';
import { groupByCategory } from '@/lib/violations';
import { effectiveStatus } from '@/lib/services/quiz-schedule';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Dianggap tidak responsif bila tidak ada heartbeat selama 45 detik. */
const STALE_HEARTBEAT_MS = 45_000;

/**
 * GET /api/quizzes/{id}/monitor - Live Monitoring.
 *
 * Mengembalikan satu baris per peserta berisi nama, total alert, alert
 * terakhir, skor berjalan, dan rincian pelanggaran per kategori.
 *
 * Rincian pelanggaran diambil lewat satu `groupBy` untuk seluruh peserta,
 * bukan query per peserta, agar jumlah query tetap konstan berapa pun jumlah
 * siswa yang diawasi.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  // Live monitoring idealnya lewat SSE; polling dibatasi agar query berat
  // (satu full-scan peserta + groupBy pelanggaran) tidak bisa digencet.
  await rateLimit(`monitor:${auth.user.id}:${id}`, 120, 60);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      createdById: true,
      status: true,
      startedAt: true,
      endedAt: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      maxViolations: true,
      autoKickOnMax: true,
      _count: { select: { questions: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  // Tutup peserta yang waktunya sudah lewat sebelum menyusun tabel, supaya
  // status yang ditampilkan guru selalu mencerminkan kondisi terkini.
  await autoSubmitExpired(id);

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId: id },
    orderBy: [{ totalViolations: 'desc' }, { score: 'desc' }],
    select: {
      id: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      totalViolations: true,
      lastViolationAt: true,
      joinedAt: true,
      startedAt: true,
      deadlineAt: true,
      submittedAt: true,
      lastSeenAt: true,
      kickReason: true,
      student: { select: { id: true, fullName: true, nis: true, avatarUrl: true } },
      _count: { select: { answers: true } },
    },
  });

  const participantIds = participants.map((p) => p.id);

  const [violationCounts, latestViolations] = await Promise.all([
    participantIds.length
      ? prisma.violationLog.groupBy({
          by: ['participantId', 'type'],
          where: { participantId: { in: participantIds } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    participantIds.length
      ? prisma.violationLog.findMany({
          where: { participantId: { in: participantIds } },
          orderBy: { detectedAt: 'desc' },
          distinct: ['participantId'],
          select: { participantId: true, type: true, severity: true, detectedAt: true },
        })
      : Promise.resolve([]),
  ]);

  const countsByParticipant = new Map<string, Array<{ type: ViolationType; count: number }>>();
  for (const row of violationCounts) {
    const list = countsByParticipant.get(row.participantId) ?? [];
    list.push({ type: row.type, count: row._count._all });
    countsByParticipant.set(row.participantId, list);
  }

  const lastByParticipant = new Map(latestViolations.map((v) => [v.participantId, v]));
  const now = Date.now();

  const rows = participants.map((p) => {
    const last = lastByParticipant.get(p.id);
    const isActive = p.status === ParticipantStatus.IN_PROGRESS;

    return {
      participantId: p.id,
      student: p.student,
      status: p.status,
      // Skor berjalan: berguna saat ujian, final setelah submit.
      score: Number(p.score),
      rawPoints: p.rawPoints,
      maxPoints: p.maxPoints,
      correctCount: p.correctCount,
      answeredCount: p._count.answers,
      totalQuestions: quiz._count.questions,
      progressPercent:
        quiz._count.questions > 0
          ? Math.round((p._count.answers / quiz._count.questions) * 100)
          : 0,

      totalAlerts: p.totalViolations,
      lastAlert: last
        ? { type: last.type, severity: last.severity, detectedAt: last.detectedAt }
        : null,
      lastAlertAt: p.lastViolationAt,
      violationCategories: groupByCategory(countsByParticipant.get(p.id) ?? []),

      joinedAt: p.joinedAt,
      startedAt: p.startedAt,
      deadlineAt: p.deadlineAt,
      submittedAt: p.submittedAt,
      lastSeenAt: p.lastSeenAt,
      remainingSeconds:
        isActive && p.deadlineAt
          ? Math.max(0, Math.floor((p.deadlineAt.getTime() - now) / 1000))
          : null,
      // Dipakai frontend untuk menandai peserta yang koneksinya terputus.
      isStale:
        isActive && (!p.lastSeenAt || now - p.lastSeenAt.getTime() > STALE_HEARTBEAT_MS),
      kickReason: p.kickReason,
      canKick: !TERMINAL_STATUSES.includes(p.status),
    };
  });

  const totalAlerts = rows.reduce((sum, row) => sum + row.totalAlerts, 0);

  return ok({
    quiz: {
      id: quiz.id,
      title: quiz.title,
      status: quiz.status,
      effectiveStatus: effectiveStatus(quiz),
      startedAt: quiz.startedAt,
      endedAt: quiz.endedAt,
      durationMinutes: quiz.durationMinutes,
      maxViolations: quiz.maxViolations,
      autoKickOnMax: quiz.autoKickOnMax,
      questionCount: quiz._count.questions,
    },
    summary: {
      total: rows.length,
      inProgress: rows.filter((r) => r.status === ParticipantStatus.IN_PROGRESS).length,
      submitted: rows.filter((r) => r.status === ParticipantStatus.SUBMITTED).length,
      kicked: rows.filter(
        (r) =>
          r.status === ParticipantStatus.KICKED || r.status === ParticipantStatus.DISQUALIFIED,
      ).length,
      notJoined: rows.filter((r) => r.status === ParticipantStatus.INVITED).length,
      totalAlerts,
      flagged: rows.filter((r) => quiz.maxViolations > 0 && r.totalAlerts >= quiz.maxViolations)
        .length,
    },
    participants: rows,
    serverTime: new Date().toISOString(),
  });
});
