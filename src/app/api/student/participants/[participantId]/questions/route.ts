import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertCanAnswer, getOwnParticipant } from '@/lib/services/participant';
import { getQuizQuestionsPayload } from '@/lib/services/quiz-payload';
import { shuffle } from '@/lib/services/scoring';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * GET /api/student/participants/{participantId}/questions
 *
 * Mengirim soal untuk dikerjakan. Field `isCorrect`, `answerKey`, dan
 * `explanation` sengaja TIDAK pernah ikut dalam respons ini - kunci jawaban
 * yang terkirim ke perangkat siswa, meski tidak ditampilkan, tetap bisa dibaca
 * dari network tab.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  const { participantId } = await params;
  assertUuid(participantId);
  await rateLimit(`questions:${participantId}`, 60, 60);

  const participant = await getOwnParticipant(participantId, auth.user.id);
  assertCanAnswer(participant);

  // Payload soal identik untuk semua peserta dan sudah terkunci selama quiz
  // ONGOING - dilayani dari cache per-quiz (TTL 60 dtk). Ini yang mengubah
  // "1231 berat join serentak saat Start" menjadi satu query DB per jendela.
  const quizQuestions = await getQuizQuestionsPayload(participant.quizId);

  if (quizQuestions.length === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki soal');
  }

  // Urutan diacak sekali lalu dikunci di `questionOrder`, sehingga memuat ulang
  // halaman tidak mengacak ulang soal. Pengacakan dilakukan di sini - bukan saat
  // quiz di-start - agar start tetap satu query untuk seluruh kelas.
  let order = participant.questionOrder;
  if (order.length === 0) {
    const defaultOrder = quizQuestions.map((qq) => qq.question.id);
    order = participant.quiz.shuffleQuestions ? shuffle(defaultOrder) : defaultOrder;
    await prisma.quizParticipant.update({
      where: { id: participantId },
      data: { questionOrder: order },
    });
  }

  // Map lookup, bukan Array.find per posisi: dengan 60 soal x 1231 peserta,
  // O(n^2) per request berubah jadi O(n) dan tidak lagi membebani CPU saat burst.
  const byQuestionId = new Map(quizQuestions.map((qq) => [qq.question.id, qq]));
  const ordered = order
    .map((questionId) => byQuestionId.get(questionId))
    .filter((item): item is (typeof quizQuestions)[number] => Boolean(item));

  const existingAnswers = await prisma.answer.findMany({
    where: { participantId },
    select: {
      quizQuestionId: true,
      selectedOptionId: true,
      selectedOptionIds: true,
      textAnswer: true,
      isFlagged: true,
    },
  });
  const answerByQuizQuestion = new Map(existingAnswers.map((a) => [a.quizQuestionId, a]));

  const items = ordered.map((qq, index) => {
    const saved = answerByQuizQuestion.get(qq.id);
    return {
      number: index + 1,
      quizQuestionId: qq.id,
      questionId: qq.question.id,
      type: qq.question.type,
      text: qq.question.text,
      imageUrl: qq.question.imageUrl,
      points: qq.points,
      options: participant.quiz.shuffleOptions
        ? shuffle(qq.question.options)
        : qq.question.options,
      // Jawaban tersimpan dikirim balik agar siswa yang reconnect tidak kehilangan progres.
      savedAnswer: saved
        ? {
            selectedOptionId: saved.selectedOptionId,
            selectedOptionIds: saved.selectedOptionIds,
            textAnswer: saved.textAnswer,
            isFlagged: saved.isFlagged,
          }
        : null,
    };
  });

  return ok({
    participantId,
    quiz: {
      id: participant.quiz.id,
      title: participant.quiz.title,
      durationMinutes: participant.quiz.durationMinutes,
      maxViolations: participant.quiz.maxViolations,
    },
    deadlineAt: participant.deadlineAt,
    remainingSeconds: participant.deadlineAt
      ? Math.max(0, Math.floor((participant.deadlineAt.getTime() - Date.now()) / 1000))
      : null,
    totalViolations: participant.totalViolations,
    totalQuestions: items.length,
    answeredCount: existingAnswers.length,
    questions: items,
    serverTime: new Date().toISOString(),
  });
});
