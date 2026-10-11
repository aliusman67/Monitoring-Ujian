import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant } from '@/lib/services/participant';
import { subjectsByQuiz } from '@/lib/services/subjects';

export const dynamic = 'force-dynamic';

/**
 * GET /api/student/participants/{participantId}/result - hasil & pembahasan.
 *
 * Kunci jawaban + pembahasan hanya dibuka bila quiz sudah selesai DAN guru
 * mengizinkan (show_result_to_student). Sebelum itu peserta hanya melihat
 * skor bila sudah dinilai.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      id: true,
      status: true,
      score: true,
      submittedAt: true,
      violationCount: true,
      kickReason: true,
      quiz: {
        select: {
          id: true,
          title: true,
          status: true,
          endedAt: true,
          scheduledEndAt: true,
          passingScore: true,
          showResultToStudent: true,
        },
      },
    },
  });

  const quizDone = participant.quiz.status === 'completed' || participant.quiz.endedAt !== null;
  const canReview = quizDone && participant.quiz.showResultToStudent;

  const subjects = await subjectsByQuiz([participant.quiz.id]);
  const answers = await prisma.quizAnswer.findMany({
    where: { quizParticipantId: participantId },
    select: {
      position: true,
      answerText: true,
      isCorrect: true,
      pointsAwarded: true,
      quizQuestion: {
        select: {
          id: true,
          type: true,
          content: true,
          points: true,
          explanation: true,
          options: {
            select: { id: true, optionLabel: true, optionText: true, isCorrect: true },
            orderBy: { optionLabel: 'asc' },
          },
        },
      },
      selectedOption: { select: { id: true, optionLabel: true, optionText: true } },
    },
    orderBy: { position: 'asc' },
  });

  return ok({
    participant: {
      id: participant.id,
      status: participant.status,
      score: participant.score === null ? null : Number(participant.score),
      isPassed:
        participant.score === null ? null : Number(participant.score) >= participant.quiz.passingScore,
      submittedAt: participant.submittedAt,
      violationCount: participant.violationCount,
      kickReason: participant.kickReason,
    },
    quiz: { ...participant.quiz, subjects: subjects.get(participant.quiz.id) ?? [] },
    canReview,
    items: answers.map((answer) => ({
      position: answer.position,
      type: answer.quizQuestion.type,
      content: answer.quizQuestion.content,
      points: Number(answer.quizQuestion.points),
      selectedOptionLabel: answer.selectedOption?.optionLabel ?? null,
      answerText: answer.answerText,
      // Benar/salah & poin per soal ikut dikunci bersama kunci jawaban: sebelum
      // canReview, siswa hanya melihat soal dan jawabannya sendiri.
      isCorrect: canReview ? answer.isCorrect : null,
      pointsAwarded: canReview && answer.pointsAwarded !== null ? Number(answer.pointsAwarded) : null,
      review: canReview
        ? {
            explanation: answer.quizQuestion.explanation,
            options: answer.quizQuestion.options.map((option) => ({
              optionLabel: option.optionLabel,
              optionText: option.optionText,
              isCorrect: option.isCorrect,
            })),
          }
        : null,
    })),
  });
});
