import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant, getOwnParticipant, TERMINAL_STATUSES } from '@/lib/services/participant';
import { saveAnswers } from '@/lib/services/answers';
import { submitQuizSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * POST /api/student/participants/{participantId}/submit - kumpulkan jawaban.
 *
 * Jawaban yang belum sempat tersinkron boleh disertakan di body. Jika waktu
 * sudah habis, pengumpulan tetap diterima dan ditandai ABANDONED - jawaban
 * yang sudah tersimpan tidak boleh hangus hanya karena keterlambatan request.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  await assertSignedRequest(request, auth);
  const { participantId } = await params;
  assertUuid(participantId);
  const body = await parseBody(request, submitQuizSchema);

  const participant = await getOwnParticipant(participantId, auth.user.id);

  if (TERMINAL_STATUSES.includes(participant.status)) {
    throw ApiError.conflict('Jawaban Anda sudah dikumpulkan atau sesi sudah ditutup');
  }
  if (participant.status !== ParticipantStatus.IN_PROGRESS) {
    throw ApiError.unprocessable('Pengerjaan belum dimulai');
  }

  const isLate = !!participant.deadlineAt && participant.deadlineAt <= new Date();

  if (body.answers?.length) {
    await saveAnswers({
      participantId,
      quizId: participant.quizId,
      answers: body.answers,
      // Jalur submit membolehkan jawaban telat (di atas deadline) masuk; guard
      // tetap menolak bila sesi sudah lebih dulu ditutup oleh kick/end.
      sessionState: 'submit',
    });
  }

  const finalized = await finalizeParticipant({
    participantId,
    status: isLate ? ParticipantStatus.ABANDONED : ParticipantStatus.SUBMITTED,
  });

  const result = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      id: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      wrongCount: true,
      unansweredCount: true,
      totalViolations: true,
      submittedAt: true,
      quiz: { select: { id: true, title: true, showResult: true, passingScore: true } },
    },
  });

  // Event hanya bila transisi ini yang menutup sesi; bila pihak lain (kick/end/
  // auto-submit) sudah lebih dulu finalisasi, event-nya sudah terbit dari sana.
  if (finalized) {
    publish(participant.quizId, 'participant.submitted', {
      participantId,
      studentId: auth.user.id,
      studentName: auth.user.fullName,
      score: Number(result.score),
      reason: isLate ? 'TIMEOUT' : body.reason,
    });
  }

  // Guru dapat memilih untuk tidak menampilkan nilai langsung ke siswa.
  const showResult = result.quiz.showResult;

  return ok({
    participantId: result.id,
    status: result.status,
    submittedAt: result.submittedAt,
    quiz: { id: result.quiz.id, title: result.quiz.title },
    totalViolations: result.totalViolations,
    message: isLate
      ? 'Jawaban dikumpulkan setelah waktu habis dan tetap dinilai'
      : 'Jawaban berhasil dikumpulkan',
    result: showResult
      ? {
          score: Number(result.score),
          rawPoints: result.rawPoints,
          maxPoints: result.maxPoints,
          correctCount: result.correctCount,
          wrongCount: result.wrongCount,
          unansweredCount: result.unansweredCount,
          passingScore: result.quiz.passingScore,
          isPassed: Number(result.score) >= result.quiz.passingScore,
        }
      : null,
  });
});
