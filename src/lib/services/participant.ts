import { ParticipantStatus, Prisma, QuizStatus } from '@prisma/client';
import { prisma } from '../prisma';
import { ApiError } from '../http';
import { summarizeScore } from './scoring';
import { publish } from './event-bus';

/**
 * Operasi siklus hidup peserta quiz yang dipakai bersama oleh endpoint guru
 * (monitoring, kick) dan endpoint siswa (join, submit).
 */

/** Status yang berarti peserta sudah tidak boleh menjawab lagi. */
export const TERMINAL_STATUSES: ParticipantStatus[] = [
  ParticipantStatus.SUBMITTED,
  ParticipantStatus.KICKED,
  ParticipantStatus.DISQUALIFIED,
  ParticipantStatus.ABANDONED,
];

/**
 * Buat baris peserta berstatus INVITED untuk semua siswa di kelas target.
 * Dipanggil saat quiz dijadwalkan/dimulai sehingga waiting room dan monitoring
 * punya daftar lengkap, bukan hanya yang sudah join.
 */
export async function materializeParticipants(
  quizId: string,
  tx: Prisma.TransactionClient = prisma,
): Promise<number> {
  const targets = await tx.quizTarget.findMany({
    where: { quizId },
    select: { classroomId: true },
  });
  if (targets.length === 0) return 0;

  const students = await tx.classEnrollment.findMany({
    where: { classroomId: { in: targets.map((t) => t.classroomId) } },
    select: { studentId: true },
    distinct: ['studentId'],
  });
  if (students.length === 0) return 0;

  const result = await tx.quizParticipant.createMany({
    data: students.map((s) => ({ quizId, studentId: s.studentId })),
    skipDuplicates: true,
  });

  return result.count;
}

/** Hitung ulang skor peserta dari seluruh jawaban yang tersimpan. */
export async function recomputeScore(
  participantId: string,
  tx: Prisma.TransactionClient = prisma,
): Promise<void> {
  const participant = await tx.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { quizId: true },
  });

  const [quizQuestions, answers] = await Promise.all([
    tx.quizQuestion.findMany({
      where: { quizId: participant.quizId },
      select: { points: true },
    }),
    tx.answer.findMany({
      where: { participantId },
      select: { isCorrect: true, pointsAwarded: true },
    }),
  ]);

  const summary = summarizeScore({
    totalQuestions: quizQuestions.length,
    maxPoints: quizQuestions.reduce((sum, q) => sum + q.points, 0),
    answers,
  });

  await tx.quizParticipant.update({
    where: { id: participantId },
    data: {
      score: new Prisma.Decimal(summary.score),
      rawPoints: summary.rawPoints,
      maxPoints: summary.maxPoints,
      correctCount: summary.correctCount,
      wrongCount: summary.wrongCount,
      unansweredCount: summary.unansweredCount,
    },
  });
}

/**
 * Tutup pengerjaan peserta dan kunci nilainya.
 * Idempoten: memanggil ulang pada peserta yang sudah selesai tidak mengubah apa pun.
 */
export async function finalizeParticipant(params: {
  participantId: string;
  status: ParticipantStatus;
  kickedById?: string;
  kickReason?: string;
}): Promise<void> {
  const now = new Date();

  const updated = await prisma.quizParticipant.updateMany({
    where: { id: params.participantId, status: { notIn: TERMINAL_STATUSES } },
    data: {
      status: params.status,
      submittedAt: now,
      ...(params.kickedById ? { kickedById: params.kickedById, kickedAt: now } : {}),
      ...(params.kickReason ? { kickReason: params.kickReason } : {}),
    },
  });

  if (updated.count === 0) return;

  await recomputeScore(params.participantId);
}

/**
 * Tutup paksa peserta yang waktunya sudah habis tapi tidak pernah submit.
 * Dipanggil lazily saat guru membuka monitoring atau quiz diakhiri, sehingga
 * tidak perlu cron job terpisah.
 */
export async function autoSubmitExpired(quizId: string): Promise<number> {
  const expired = await prisma.quizParticipant.findMany({
    where: {
      quizId,
      status: ParticipantStatus.IN_PROGRESS,
      deadlineAt: { lte: new Date() },
    },
    select: { id: true, studentId: true },
  });

  for (const participant of expired) {
    await finalizeParticipant({
      participantId: participant.id,
      status: ParticipantStatus.ABANDONED,
    });
    publish(quizId, 'participant.submitted', {
      participantId: participant.id,
      studentId: participant.studentId,
      reason: 'TIMEOUT',
    });
  }

  return expired.length;
}

/**
 * Ambil peserta beserta quiz-nya dan pastikan pemanggil adalah siswa yang
 * bersangkutan. Dipakai di semua endpoint sisi siswa.
 */
export async function getOwnParticipant(participantId: string, studentId: string) {
  const participant = await prisma.quizParticipant.findUnique({
    where: { id: participantId },
    select: {
      id: true,
      quizId: true,
      studentId: true,
      status: true,
      startedAt: true,
      deadlineAt: true,
      questionOrder: true,
      totalViolations: true,
      quiz: {
        select: {
          id: true,
          title: true,
          status: true,
          durationMinutes: true,
          maxViolations: true,
          autoKickOnMax: true,
          shuffleQuestions: true,
          shuffleOptions: true,
          showResult: true,
          scheduledEndAt: true,
        },
      },
    },
  });

  if (!participant) throw ApiError.notFound('Peserta tidak ditemukan');
  if (participant.studentId !== studentId) {
    throw ApiError.forbidden('Anda bukan peserta pada sesi ini');
  }

  return participant;
}

/** Pastikan peserta masih boleh mengerjakan soal. */
export function assertCanAnswer(participant: {
  status: ParticipantStatus;
  deadlineAt: Date | null;
  quiz: { status: QuizStatus };
}): void {
  if (participant.quiz.status !== QuizStatus.ONGOING) {
    throw ApiError.unprocessable('Quiz belum dimulai atau sudah berakhir');
  }
  if (participant.status !== ParticipantStatus.IN_PROGRESS) {
    const messages: Partial<Record<ParticipantStatus, string>> = {
      [ParticipantStatus.SUBMITTED]: 'Anda sudah mengumpulkan jawaban',
      [ParticipantStatus.KICKED]: 'Anda telah dikeluarkan dari quiz ini',
      [ParticipantStatus.DISQUALIFIED]: 'Anda didiskualifikasi karena melewati batas pelanggaran',
      [ParticipantStatus.ABANDONED]: 'Waktu pengerjaan Anda sudah habis',
      [ParticipantStatus.INVITED]: 'Anda belum bergabung ke quiz ini',
      [ParticipantStatus.JOINED]: 'Pengerjaan belum dimulai oleh pengawas',
    };
    throw ApiError.unprocessable(messages[participant.status] ?? 'Sesi tidak aktif');
  }
  if (participant.deadlineAt && participant.deadlineAt <= new Date()) {
    throw ApiError.unprocessable('Waktu pengerjaan Anda sudah habis');
  }
}
