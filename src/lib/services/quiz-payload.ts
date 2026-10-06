import type { PrismaClient } from '@prisma/client';

/**
 * Payload soal untuk peserta: dibaca dari SNAPSHOT (quiz_questions +
 * quiz_question_options) dengan urutan `position` milik peserta sendiri dan
 * urutan opsi dari `option_order`. Kunci jawaban (is_correct) TIDAK ikut.
 */

export interface StudentQuestionOption {
  id: number;
  optionLabel: string;
  optionText: string;
  imageUrl: string | null;
}

export interface StudentQuestion {
  quizQuestionId: number;
  position: number;
  type: string;
  content: string;
  imageUrl: string | null;
  points: number;
  options: StudentQuestionOption[];
  saved: { selectedOptionId: number | null; answerText: string | null };
}

export async function buildStudentQuestions(
  client: PrismaClient,
  participantId: number,
): Promise<StudentQuestion[]> {
  const answers = await client.quizAnswer.findMany({
    where: { quizParticipantId: participantId },
    select: {
      position: true,
      optionOrder: true,
      selectedOptionId: true,
      answerText: true,
      quizQuestion: {
        select: {
          id: true,
          type: true,
          content: true,
          imageUrl: true,
          points: true,
          options: {
            select: { id: true, optionLabel: true, optionText: true, imageUrl: true },
            orderBy: { optionLabel: 'asc' },
          },
        },
      },
    },
    orderBy: { position: 'asc' },
  });

  return answers.map((answer) => {
    let options = answer.quizQuestion.options;
    if (Array.isArray(answer.optionOrder)) {
      const orderIndex = new Map((answer.optionOrder as number[]).map((id, index) => [id, index]));
      options = [...options].sort(
        (a, b) => (orderIndex.get(a.id) ?? 999) - (orderIndex.get(b.id) ?? 999),
      );
    }
    return {
      quizQuestionId: answer.quizQuestion.id,
      position: answer.position,
      type: answer.quizQuestion.type,
      content: answer.quizQuestion.content,
      imageUrl: answer.quizQuestion.imageUrl,
      points: Number(answer.quizQuestion.points),
      options: options.map((option) => ({
        id: option.id,
        optionLabel: option.optionLabel,
        optionText: option.optionText,
        imageUrl: option.imageUrl,
      })),
      saved: {
        selectedOptionId: answer.selectedOptionId,
        answerText: answer.answerText,
      },
    };
  });
}
