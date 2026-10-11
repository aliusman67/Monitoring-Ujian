import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant, recomputeParticipantScore } from '@/lib/services/participant';
import { saveAnswers } from '@/lib/services/answers';

export const dynamic = 'force-dynamic';

const saveSchema = z.object({
  answers: z
    .array(
      z.object({
        quizQuestionId: z.number().int().min(1),
        selectedOptionId: z.number().int().min(1).nullable().optional(),
        answerText: z.string().max(20_000).nullable().optional(),
      }),
    )
    .min(1, 'Tidak ada jawaban yang dikirim')
    .max(200, 'Maksimal 200 jawaban per request'),
});

/**
 * POST /api/student/participants/{participantId}/answers - autosave jawaban.
 * Hanya UPDATE baris yang sudah ada; skor berjalan dihitung ulang agar live
 * monitoring guru dapat menampilkannya, tetapi TIDAK dikembalikan ke siswa:
 * selama ujian respons hanya mengonfirmasi penyimpanan (tanpa skor,
 * benar/salah, maupun kunci) agar siswa tidak bisa menebak jawaban benar.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);
  const body = await parseBody(request, saveSchema);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { id: true, status: true, quiz: { select: { status: true, scheduledEndAt: true } } },
  });
  if (participant.status !== 'in_progress') {
    throw ApiError.conflict('Jawaban tidak dapat disimpan pada status sesi saat ini');
  }
  if (participant.quiz.status !== 'ongoing' || participant.quiz.scheduledEndAt <= new Date()) {
    throw ApiError.conflict('Waktu pengerjaan telah habis');
  }

  const result = await prisma.$transaction(async (tx) => {
    const saved = await saveAnswers(tx, { participantId, items: body.answers });
    await recomputeParticipantScore(tx, participantId);
    const answeredCount = await tx.quizAnswer.count({
      where: {
        quizParticipantId: participantId,
        OR: [{ selectedOptionId: { not: null } }, { answerText: { not: null } }],
      },
    });
    return { ...saved, answeredCount };
  });

  const remainingSeconds = Math.max(
    0,
    Math.floor((participant.quiz.scheduledEndAt.getTime() - Date.now()) / 1000),
  );
  return ok({ ...result, remainingSeconds });
});
