import { prisma } from '../prisma';
import { ApiError } from '../http';
import { gradeAnswer } from './scoring';
import type { SubmitAnswerInput } from '../validators/quiz';

/**
 * Penyimpanan jawaban dipakai bersama oleh endpoint autosave dan endpoint
 * submit, sehingga aturan penilaian hanya hidup di satu tempat.
 */

export interface SaveAnswersResult {
  saved: number;
  rejected: Array<{ questionId: string; message: string }>;
}

export async function saveAnswers(params: {
  participantId: string;
  quizId: string;
  answers: SubmitAnswerInput[];
}): Promise<SaveAnswersResult> {
  if (params.answers.length === 0) return { saved: 0, rejected: [] };

  const questionIds = [...new Set(params.answers.map((a) => a.questionId))];

  const quizQuestions = await prisma.quizQuestion.findMany({
    where: { quizId: params.quizId, questionId: { in: questionIds } },
    select: {
      id: true,
      points: true,
      questionId: true,
      question: {
        select: {
          id: true,
          type: true,
          answerKey: true,
          options: { select: { id: true, isCorrect: true } },
        },
      },
    },
  });

  const byQuestionId = new Map(quizQuestions.map((qq) => [qq.questionId, qq]));
  const rejected: SaveAnswersResult['rejected'] = [];
  const now = new Date();

  const operations = [];

  for (const answer of params.answers) {
    const quizQuestion = byQuestionId.get(answer.questionId);
    if (!quizQuestion) {
      rejected.push({ questionId: answer.questionId, message: 'Soal tidak ada dalam quiz ini' });
      continue;
    }

    const validOptionIds = new Set(quizQuestion.question.options.map((o) => o.id));

    if (answer.selectedOptionId && !validOptionIds.has(answer.selectedOptionId)) {
      rejected.push({ questionId: answer.questionId, message: 'Opsi jawaban tidak valid' });
      continue;
    }
    if (answer.selectedOptionIds?.some((optionId) => !validOptionIds.has(optionId))) {
      rejected.push({ questionId: answer.questionId, message: 'Opsi jawaban tidak valid' });
      continue;
    }

    // Poin mengikuti bobot di quiz, bukan bobot default soal.
    const grade = gradeAnswer(
      {
        id: quizQuestion.question.id,
        type: quizQuestion.question.type,
        answerKey: quizQuestion.question.answerKey,
        points: quizQuestion.points,
        options: quizQuestion.question.options,
      },
      answer,
    );

    const payload = {
      selectedOptionId: answer.selectedOptionId ?? null,
      selectedOptionIds: answer.selectedOptionIds ?? [],
      textAnswer: answer.textAnswer ?? null,
      isFlagged: answer.isFlagged,
      timeSpentSeconds: answer.timeSpentSeconds,
      isCorrect: grade.isCorrect,
      pointsAwarded: grade.pointsAwarded,
    };

    operations.push(
      prisma.answer.upsert({
        where: {
          participantId_quizQuestionId: {
            participantId: params.participantId,
            quizQuestionId: quizQuestion.id,
          },
        },
        create: {
          participantId: params.participantId,
          quizQuestionId: quizQuestion.id,
          questionId: answer.questionId,
          answeredAt: now,
          ...payload,
        },
        update: payload,
      }),
    );
  }

  if (operations.length === 0 && rejected.length > 0) {
    throw ApiError.unprocessable('Tidak ada jawaban yang dapat disimpan', { rejected });
  }

  await prisma.$transaction(operations);

  return { saved: operations.length, rejected };
}
