import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant, TERMINAL_STATUSES } from '@/lib/services/participant';
import { heartbeatSchema } from '@/lib/validators/quiz';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * Heartbeat adalah endpoint dengan request-per-sekedik TERBESAR di sistem:
 * 1231 siswa x tiap 15 detik = ±82 req/s. Karena itu jalur ini sengaja
 * dipakai-jalan-sendiri (bukan getOwnParticipant yang ikut menarik
 * `questionOrder` + objek quiz lengkap) dan penulisannya di-throttle:
 * `lastSeenAt` hanya ditulis bila sudah berumur > 20 detik. Dengan interval
 * klien 15 detik, gap maksimum antar tulis ±30 detik - masih di bawah
 * ambang "stale" monitor (45 detik), jadi indikator koneksi tidak berubah
 * sementara beban tulis ke Postgres turun sekitar separuh.
 */
const SEEN_WRITE_THROTTLE_MS = 20_000;

/**
 * POST /api/student/participants/{participantId}/heartbeat
 *
 * Dipanggil berkala (disarankan tiap 15 detik) selama pengerjaan. Tiga
 * fungsinya: menandai peserta masih terhubung di live monitoring,
 * menyinkronkan sisa waktu dari jam server, dan memberi tahu klien bila
 * sesinya ternyata sudah ditutup guru.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  await assertSignedRequest(request, auth);
  const { participantId } = await params;
  assertUuid(participantId);
  // Heartbeat wajar 4x/menit (anjuran 15 detik); 30 menampung reconnect + retry.
  await rateLimit(`heartbeat:${participantId}`, 30, 60);

  // Body opsional; klien boleh mengirim indeks soal yang sedang dibuka.
  let currentQuestionIndex: number | undefined;
  try {
    currentQuestionIndex = (await parseBody(request, heartbeatSchema)).currentQuestionIndex;
  } catch {
    currentQuestionIndex = undefined;
  }

  // Select sempit: hanya kolom yang benar-benar dibutuhkan respons ini.
  const participant = await prisma.quizParticipant.findUnique({
    where: { id: participantId },
    select: {
      id: true,
      quizId: true,
      studentId: true,
      status: true,
      deadlineAt: true,
      lastSeenAt: true,
      totalViolations: true,
      quiz: { select: { id: true, status: true, maxViolations: true } },
    },
  });
  if (!participant) throw ApiError.notFound('Peserta tidak ditemukan');
  if (participant.studentId !== auth.user.id) {
    throw ApiError.forbidden('Anda bukan peserta pada sesi ini');
  }
  const now = new Date();

  if (TERMINAL_STATUSES.includes(participant.status)) {
    return ok({
      status: participant.status,
      active: false,
      remainingSeconds: 0,
      message:
        participant.status === ParticipantStatus.KICKED
          ? 'Anda telah dikeluarkan dari quiz ini'
          : participant.status === ParticipantStatus.DISQUALIFIED
            ? 'Anda didiskualifikasi karena melewati batas pelanggaran'
            : 'Sesi Anda sudah ditutup',
      serverTime: now.toISOString(),
    });
  }

  const expired = !!participant.deadlineAt && participant.deadlineAt <= now;

  if (expired && participant.status === ParticipantStatus.IN_PROGRESS) {
    // Waktu habis terdeteksi lewat jam server, bukan jam perangkat siswa.
    const finalized = await finalizeParticipant({ participantId, status: ParticipantStatus.ABANDONED });
    if (finalized) {
      publish(participant.quizId, 'participant.submitted', {
        participantId,
        studentId: auth.user.id,
        reason: 'TIMEOUT',
      });
    }

    return ok({
      status: ParticipantStatus.ABANDONED,
      active: false,
      remainingSeconds: 0,
      message: 'Waktu pengerjaan habis. Jawaban Anda otomatis dikumpulkan',
      serverTime: now.toISOString(),
    });
  }

  // Throttled write: update kondisional satu PK-query, hanya bila lastSeenAt
  // benar-benar sudah usang. count=0 berarti write dilewati - tetap sehat.
  const seenAgo = participant.lastSeenAt ? now.getTime() - participant.lastSeenAt.getTime() : Infinity;
  if (seenAgo > SEEN_WRITE_THROTTLE_MS) {
    await prisma.quizParticipant.update({
      where: { id: participantId },
      data: { lastSeenAt: now },
    });
  }

  publish(participant.quizId, 'participant.heartbeat', {
    participantId,
    studentId: auth.user.id,
    currentQuestionIndex,
  });

  return ok({
    status: participant.status,
    active: participant.status === ParticipantStatus.IN_PROGRESS,
    quizStatus: participant.quiz.status,
    totalViolations: participant.totalViolations,
    maxViolations: participant.quiz.maxViolations,
    deadlineAt: participant.deadlineAt,
    remainingSeconds: participant.deadlineAt
      ? Math.max(0, Math.floor((participant.deadlineAt.getTime() - now.getTime()) / 1000))
      : null,
    serverTime: now.toISOString(),
  });
});
