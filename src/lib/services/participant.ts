import { Prisma, type ParticipantStatus, type PrismaClient } from '@prisma/client';
import { ApiError } from '../http';
import { shuffle, toScore, STATUS_MESSAGE, TERMINAL_STATUSES } from './scoring';

type Tx = Prisma.TransactionClient | PrismaClient;

/**
 * Siklus hidup peserta ujian pada skema snapshot:
 *   invited -> joined -> in_progress -> submitted | timed_out | kicked | terminated
 *   absent  = tidak pernah bergabung saat quiz berakhir
 *
 * Baris `quiz_answers` dibuat sekali saat attempt dimulai (position = urutan
 * soal yang diterima peserta, option_order = urutan opsi acaknya), lalu hanya
 * di-UPDATE saat siswa menjawab.
 */

export async function startAttempt(
  tx: Tx,
  participantId: number,
): Promise<{ started: boolean }> {
  const participant = await tx.quizParticipant.findUnique({
    where: { id: participantId },
    select: { id: true, status: true, startedAt: true, quizId: true },
  });
  if (!participant) throw ApiError.notFound();
  if (participant.startedAt) return { started: false };
  if (participant.status !== 'joined' && participant.status !== 'in_progress') {
    throw ApiError.unprocessable(STATUS_MESSAGE[participant.status] ?? 'Sesi tidak dapat dimulai');
  }

  const quiz = await tx.quiz.findUniqueOrThrow({
    where: { id: participant.quizId },
    select: { id: true, status: true, scheduledEndAt: true, randomizeQuestions: true, randomizeAnswers: true },
  });
  if (quiz.status !== 'ongoing') {
    throw ApiError.unprocessable('Ujian belum dimulai oleh pengawas');
  }
  // Jendela waktu berakhir: tolak START baru meski quiz masih `ongoing`
  // (penutupan otomatis berjalan tiap beberapa detik — celah kecil di antara
  // sapuan tidak boleh bisa dipakai memulai ujian lewat batas waktu).
  if (quiz.scheduledEndAt <= new Date()) {
    throw ApiError.unprocessable('Waktu pengerjaan ujian telah berakhir');
  }

  const questions = await tx.quizQuestion.findMany({
    where: { quizId: quiz.id },
    select: {
      id: true,
      questionOrder: true,
      options: { select: { id: true }, orderBy: { optionLabel: 'asc' } },
    },
    orderBy: { questionOrder: 'asc' },
  });

  const ordered = quiz.randomizeQuestions ? shuffle(questions) : questions;
  const now = new Date();

  const rows: Prisma.QuizAnswerCreateManyInput[] = [];
  let position = 1;
  for (const question of ordered) {
    const optionIds = question.options.map((option) => option.id);
    rows.push({
      quizParticipantId: participant.id,
      quizQuestionId: question.id,
      position,
      optionOrder: quiz.randomizeAnswers && optionIds.length > 0 ? (shuffle(optionIds) as never) : Prisma.JsonNull,
    });
    position += 1;
  }

  await tx.quizAnswer.createMany({ data: rows, skipDuplicates: true });
  await tx.quizParticipant.update({
    where: { id: participant.id },
    data: { startedAt: now, status: 'in_progress' },
  });

  return { started: true };
}

/**
 * Finalisasi idempoten: hanya peserta yang belum berada di status terminal
 * yang berpindah status. Mengembalikan true bila benar-benar berpindah.
 */
export async function finalizeParticipant(
  tx: Tx,
  participantId: number,
  status: ParticipantStatus,
  extra: Prisma.QuizParticipantUpdateInput = {},
): Promise<boolean> {
  // Guard kondisional dulu (idempoten), lalu field tambahan lewat update biasa
  // agar kolom relasi-scalar (kickedById) bisa ikut terisi.
  const result = await tx.quizParticipant.updateMany({
    where: { id: participantId, status: { notIn: TERMINAL_STATUSES } },
    data: { status },
  });
  if (result.count === 0) return false;
  if (Object.keys(extra).length > 0) {
    await tx.quizParticipant.update({ where: { id: participantId }, data: extra });
  }
  return true;
}

/** Hitung ulang skor 0-100 dari points_awarded jawaban yang sudah dinilai. */
export async function recomputeParticipantScore(tx: Tx, participantId: number): Promise<number | null> {
  const participant = await tx.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { quizId: true },
  });

  const [answers, answerCount, totals] = await Promise.all([
    tx.quizAnswer.findMany({
      where: { quizParticipantId: participantId },
      select: { pointsAwarded: true },
    }),
    tx.quizAnswer.count({ where: { quizParticipantId: participantId } }),
    tx.quizQuestion.aggregate({ where: { quizId: participant.quizId }, _sum: { points: true } }),
  ]);

  const maxPoints = Number(totals._sum.points ?? 0);
  const earned = answers.reduce((sum, answer) => sum + Number(answer.pointsAwarded ?? 0), 0);
  const score = answerCount > 0 ? toScore(earned, maxPoints) : null;

  await tx.quizParticipant.update({ where: { id: participantId }, data: { score } });
  return score;
}

/**
 * Recompute batch untuk satu quiz (dipakai route end & sweep timeout).
 * Satu groupBy untuk seluruh peserta menghindari N+1.
 */
export async function recomputeScoresBatch(client: Tx, quizId: number): Promise<void> {
  const CHUNK = 50;
  const totals = await client.quizQuestion.aggregate({
    where: { quizId },
    _sum: { points: true },
  });
  const maxPoints = Number(totals._sum.points ?? 0);

  const grouped = await client.quizAnswer.groupBy({
    by: ['quizParticipantId'],
    where: { quizQuestion: { quizId }, pointsAwarded: { not: null } },
    _sum: { pointsAwarded: true },
  });
  const earnedByParticipant = new Map(grouped.map((row) => [row.quizParticipantId, Number(row._sum.pointsAwarded ?? 0)]));

  const participantIds = await client.quizParticipant.findMany({
    where: { quizId, status: { notIn: ['invited', 'joined', 'absent'] } },
    select: { id: true },
  });

  for (let i = 0; i < participantIds.length; i += CHUNK) {
    const chunk = participantIds.slice(i, i + CHUNK);
    await Promise.all(
      chunk.map((participant) =>
        client.quizParticipant.update({
          where: { id: participant.id },
          data: { score: toScore(earnedByParticipant.get(participant.id) ?? 0, maxPoints) },
        }),
      ),
    );
  }
}

/**
 * Tandai peserta yang masih mengerjakan saat jendela quiz berakhir sebagai
 * timed_out, dan yang tidak pernah join sebagai absent. Dipakai route end dan
 * sweep berkala.
 */
export async function closeExpiredParticipants(client: Tx, quizId: number): Promise<void> {
  const now = new Date();
  await client.quizParticipant.updateMany({
    where: { quizId, status: 'in_progress' },
    data: { status: 'timed_out', submittedAt: now },
  });
  await client.quizParticipant.updateMany({
    where: { quizId, status: { in: ['invited', 'joined'] } },
    data: { status: 'absent' },
  });
  await recomputeScoresBatch(client, quizId);
}

/**
 * Siswa boleh melihat hasil (skor, benar/salah, kunci) hanya bila quiz sudah
 * selesai DAN guru mengizinkan (show_result_to_student). Dipakai seragam oleh
 * daftar quiz siswa, submit, dan result agar skor tidak bocor selama ujian.
 */
export function studentCanSeeResult(quiz: {
  status: string;
  endedAt: Date | null;
  showResultToStudent: boolean;
}): boolean {
  const quizDone = quiz.status === 'completed' || quiz.endedAt !== null;
  return quizDone && quiz.showResultToStudent;
}

/** Kepemilikan peserta: hanya siswa pemilik baris yang boleh mengakses. */
export async function assertOwnParticipant(
  client: Tx,
  participantId: number,
  userId: number,
): Promise<void> {
  const participant = await client.quizParticipant.findUnique({
    where: { id: participantId },
    select: { id: true, userId: true },
  });
  if (!participant || participant.userId !== userId) throw ApiError.notFound();
}
