import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant, getOwnParticipant, TERMINAL_STATUSES } from '@/lib/services/participant';
import { heartbeatSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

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
  const { participantId } = await params;

  // Body opsional; klien boleh mengirim indeks soal yang sedang dibuka.
  let currentQuestionIndex: number | undefined;
  try {
    currentQuestionIndex = (await parseBody(request, heartbeatSchema)).currentQuestionIndex;
  } catch {
    currentQuestionIndex = undefined;
  }

  const participant = await getOwnParticipant(participantId, auth.user.id);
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
    await finalizeParticipant({ participantId, status: ParticipantStatus.ABANDONED });
    publish(participant.quizId, 'participant.submitted', {
      participantId,
      studentId: auth.user.id,
      reason: 'TIMEOUT',
    });

    return ok({
      status: ParticipantStatus.ABANDONED,
      active: false,
      remainingSeconds: 0,
      message: 'Waktu pengerjaan habis. Jawaban Anda otomatis dikumpulkan',
      serverTime: now.toISOString(),
    });
  }

  await prisma.quizParticipant.update({
    where: { id: participantId },
    data: { lastSeenAt: now },
  });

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
