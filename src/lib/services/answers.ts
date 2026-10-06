import type { Prisma } from '@prisma/client';
import { gradeMultipleChoice } from './scoring';

type Tx = Prisma.TransactionClient;

export interface AnswerItem {
  quizQuestionId: number;
  selectedOptionId?: number | null;
  answerText?: string | null;
}

/**
 * Simpan (update) jawaban peserta pada baris quiz_answers yang sudah dibuat
 * saat attempt dimulai. MC dinilai seketika dari snapshot opsi; esai disimpan
 * mentah (is_correct/points_awarded tetap NULL sampai dinilai guru).
 */
export async function saveAnswers(
  tx: Tx,
  params: { participantId: number; items: AnswerItem[] },
): Promise<{ saved: number; rejected: number }> {
  if (params.items.length === 0) return { saved: 0, rejected: 0 };

  const rows = await tx.quizAnswer.findMany({
    where: {
      quizParticipantId: params.participantId,
      quizQuestionId: { in: params.items.map((item) => item.quizQuestionId) },
    },
    select: {
      id: true,
      quizQuestionId: true,
      quizQuestion: {
        select: {
          id: true,
          type: true,
          points: true,
          options: { select: { id: true, isCorrect: true } },
        },
      },
    },
  });
  const rowByQuestion = new Map(rows.map((row) => [row.quizQuestionId, row]));

  const now = new Date();
  let saved = 0;
  let rejected = 0;

  for (const item of params.items) {
    const row = rowByQuestion.get(item.quizQuestionId);
    if (!row) {
      rejected += 1;
      continue;
    }

    if (row.quizQuestion.type === 'multiple_choice') {
      const graded = gradeMultipleChoice(
        item.selectedOptionId ?? null,
        row.quizQuestion.options,
        Number(row.quizQuestion.points),
      );
      await tx.quizAnswer.update({
        where: { id: row.id },
        data: {
          selectedOptionId: item.selectedOptionId ?? null,
          answerText: null,
          isCorrect: graded.isCorrect,
          pointsAwarded: graded.pointsAwarded,
          answeredAt: now,
        },
      });
    } else {
      const text = (item.answerText ?? '').trim();
      await tx.quizAnswer.update({
        where: { id: row.id },
        data: {
          selectedOptionId: null,
          answerText: text.length > 0 ? text : null,
          answeredAt: text.length > 0 ? now : null,
        },
      });
    }
    saved += 1;
  }

  return { saved, rejected };
}
