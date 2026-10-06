import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/grading/{participantId} - lembar penilaian:
 * seluruh soal sesuai posisi beserta jawaban peserta (esai dapat dinilai,
 * pilihan ganda tampil baca-saja).
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string; participantId: string }> }) => {
  const auth = await requireStaff(request);
  const { id, participantId: rawParticipant } = await context.params;
  const quizId = assertId(id);
  const participantId = assertId(rawParticipant);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const participant = await prisma.quizParticipant.findFirst({
    where: { id: participantId, quizId },
    select: {
      id: true,
      status: true,
      score: true,
      user: { select: { id: true, name: true, username: true } },
      answers: {
        select: {
          id: true,
          position: true,
          answerText: true,
          selectedOptionId: true,
          isCorrect: true,
          pointsAwarded: true,
          quizQuestion: {
            select: {
              id: true,
              type: true,
              content: true,
              points: true,
              explanation: true,
              options: { select: { id: true, optionLabel: true, optionText: true, isCorrect: true } },
            },
          },
          selectedOption: { select: { optionLabel: true, optionText: true } },
        },
        orderBy: { position: 'asc' },
      },
    },
  });
  if (!participant) throw ApiError.notFound();

  const { answers, ...rest } = participant;
  return ok({
    participant: { ...rest, score: participant.score === null ? null : Number(participant.score) },
    items: answers.map((answer) => ({
      answerId: String(answer.id),
      position: answer.position,
      type: answer.quizQuestion.type,
      content: answer.quizQuestion.content,
      points: Number(answer.quizQuestion.points),
      explanation: answer.quizQuestion.explanation,
      answerText: answer.answerText,
      selectedOptionLabel: answer.selectedOption?.optionLabel ?? null,
      selectedOptionText: answer.selectedOption?.optionText ?? null,
      options:
        answer.quizQuestion.type === 'multiple_choice'
          ? answer.quizQuestion.options.map((option) => ({
              optionLabel: option.optionLabel,
              optionText: option.optionText,
              isCorrect: option.isCorrect,
            }))
          : [],
      pointsAwarded: answer.pointsAwarded === null ? null : Number(answer.pointsAwarded),
      isCorrect: answer.isCorrect,
    })),
  });
});
