import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, studentCanSeeResult } from '@/lib/services/participant';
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
      startedAt: true,
      submittedAt: true,
      violationCount: true,
      kickReason: true,
      // Pelanggaran terakhir (kartu alert di layar hasil/terminasi).
      violations: {
        select: { typeCode: true, occurredAt: true, type: { select: { label: true } } },
        orderBy: { occurredAt: 'desc' },
        take: 1,
      },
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

  const canReview = studentCanSeeResult(participant.quiz);
  // Skor ikut dikunci bersama kunci jawaban (tidak bocor selama ujian).
  const score = canReview && participant.score !== null ? Number(participant.score) : null;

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
          imageUrl: true,
          options: {
            select: { id: true, optionLabel: true, optionText: true, isCorrect: true, imageUrl: true },
            orderBy: { optionLabel: 'asc' },
          },
        },
      },
      selectedOption: { select: { id: true, optionLabel: true, optionText: true, imageUrl: true } },
    },
    orderBy: { position: 'asc' },
  });

  return ok({
    participant: {
      id: participant.id,
      status: participant.status,
      score,
      isPassed: score === null ? null : score >= participant.quiz.passingScore,
      startedAt: participant.startedAt,
      submittedAt: participant.submittedAt,
      violationCount: participant.violationCount,
      kickReason: participant.kickReason,
      lastViolation: participant.violations[0]
        ? {
            typeCode: participant.violations[0].typeCode,
            label: participant.violations[0].type.label,
            occurredAt: participant.violations[0].occurredAt,
          }
        : null,
    },
    quiz: { ...participant.quiz, subjects: subjects.get(participant.quiz.id) ?? [] },
    canReview,
    items: answers.map((answer) => ({
      position: answer.position,
      type: answer.quizQuestion.type,
      content: answer.quizQuestion.content,
      // Gambar soal ikut tampil di tinjauan (bukan kunci — teks soal pun
      // sudah selalu tampil). Handoff mobile-quiz README §Proteksi: kontrak
      // ResultItem sebelumnya belum punya imageUrl.
      imageUrl: answer.quizQuestion.imageUrl,
      points: Number(answer.quizQuestion.points),
      selectedOptionLabel: answer.selectedOption?.optionLabel ?? null,
      selectedOptionImageUrl: answer.selectedOption?.imageUrl ?? null,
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
              imageUrl: option.imageUrl,
            })),
          }
        : null,
    })),
  });
});
