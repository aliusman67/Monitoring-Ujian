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
 *
 * Mengembalikan `true` bila status benar-benar berubah. Pemanggil yang
 * menerbitkan event/audit HARUS memeriksa nilai ini: tanpa, kompetisi dengan
 * submit/kick lain membuat event palsu terkirim ke monitoring.
 */
export async function finalizeParticipant(params: {
  participantId: string;
  status: ParticipantStatus;
  kickedById?: string;
  kickReason?: string;
}): Promise<boolean> {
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

  if (updated.count === 0) return false;

  await recomputeScore(params.participantId);
  return true;
}

/**
 * Tutup paksa peserta yang waktunya sudah habis tapi tidak pernah submit.
 * Dipanggil lazily saat guru membuka monitoring atau quiz diakhiri, sehingga
 * tidak perlu cron job terpisah.
 *
 * Versi lama memproses peserta SATU PER SATU (≈5 query × jumlah peserta,
 * sekuensial). Dengan 1200+ siswa yang deadline-nyacluster di jam yang sama,
 * satu GET /monitor bisa menggantung bermenit-menit dan menghabiskan pool
 * koneksi - sumber "down" paling nyata saat load. Sekarang:
 *
 *   1. satu `findMany` untuk mengambil ID peserta expired;
 *   2. satu `updateMany` atomik menutup semuanya sekaligus (guard status
 *      IN_PROGRESS membuat operasi idempoten saat submit siswa datang
 *      bersamaan);
 *   3. skor dihitung ulang per-BATCH (2 query agregat + update PK per
 *      chunk) alih-alih 4 query per peserta;
 *   4. sweep yang sama TIDAK dijalankan dua kali bersamaan (in-flight lock),
 *      jadi beberapa guru yang me-refresh monitor tidak mengalikan kerja.
 */
const sweepInFlight = new Map<string, Promise<number>>();

export function autoSubmitExpired(quizId: string): Promise<number> {
  const running = sweepInFlight.get(quizId);
  if (running) return running;
  const sweep = runAutoSubmitExpired(quizId).finally(() => sweepInFlight.delete(quizId));
  sweepInFlight.set(quizId, sweep);
  return sweep;
}

async function runAutoSubmitExpired(quizId: string): Promise<number> {
  const now = new Date();

  const expired = await prisma.quizParticipant.findMany({
    where: {
      quizId,
      status: ParticipantStatus.IN_PROGRESS,
      deadlineAt: { lte: now },
    },
    // Kapalan untuk quiz "seluruh sekolah"; peserta normal per kuis << angka ini.
    take: 5_000,
    select: { id: true, studentId: true },
  });
  if (expired.length === 0) return 0;

  const ids = expired.map((p) => p.id);

  const closed = await prisma.quizParticipant.updateMany({
    where: { id: { in: ids }, status: ParticipantStatus.IN_PROGRESS },
    data: { status: ParticipantStatus.ABANDONED, submittedAt: now },
  });

  await recomputeScoresBatch(quizId, ids);

  // Event per peserta tetap dikirim (kontrak SSE tidak berubah), tapi tidak
  // lagi menahan query DB - dispatch lokal + publish Redis itu in-memory.
  for (const participant of expired) {
    publish(quizId, 'participant.submitted', {
      participantId: participant.id,
      studentId: participant.studentId,
      reason: 'TIMEOUT',
    });
  }

  return closed.count;
}

/**
 * Hitung ulang skor banyak peserta dengan jumlah query yang tidak bergantung
 * pada jumlah peserta: 2 agregat + N update PK per chunk. Menggantikan loop
 * recomputeScore (4 query/peserta) pada jalur batch.
 */
export async function recomputeScoresBatch(quizId: string, participantIds: string[]): Promise<void> {
  if (participantIds.length === 0) return;

  const [totals, answerStats] = await Promise.all([
    prisma.quizQuestion.aggregate({
      where: { quizId },
      _count: { _all: true },
      _sum: { points: true },
    }),
    prisma.answer.groupBy({
      by: ['participantId', 'isCorrect'],
      where: { participantId: { in: participantIds } },
      _count: { _all: true },
      _sum: { pointsAwarded: true },
    }),
  ]);

  const totalQuestions = totals._count._all;
  const maxPoints = totals._sum.points ?? 0;

  interface Partial { rawPoints: number; correct: number; answered: number }
  const byParticipant = new Map<string, Partial>();
  for (const row of answerStats) {
    const acc = byParticipant.get(row.participantId) ?? { rawPoints: 0, correct: 0, answered: 0 };
    acc.rawPoints += row._sum.pointsAwarded ?? 0;
    acc.answered += row._count._all;
    if (row.isCorrect === true) acc.correct += row._count._all;
    byParticipant.set(row.participantId, acc);
  }

  // Update PK per peserta (nilainya beda-beda) - dijalankan per chunk agar
  // tidak membuka 1200+ promise sekaligus ke connection pool.
  const CHUNK = 50;
  for (let i = 0; i < participantIds.length; i += CHUNK) {
    await Promise.all(
      participantIds.slice(i, i + CHUNK).map((participantId) => {
        const s = byParticipant.get(participantId) ?? { rawPoints: 0, correct: 0, answered: 0 };
        const score = maxPoints > 0 ? (s.rawPoints / maxPoints) * 100 : 0;
        return prisma.quizParticipant.update({
          where: { id: participantId },
          data: {
            score: new Prisma.Decimal(Math.round(score * 100) / 100),
            rawPoints: s.rawPoints,
            maxPoints,
            correctCount: s.correct,
            wrongCount: s.answered - s.correct,
            unansweredCount: Math.max(0, totalQuestions - s.answered),
          },
        });
      }),
    );
  }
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
      joinedAt: true,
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
