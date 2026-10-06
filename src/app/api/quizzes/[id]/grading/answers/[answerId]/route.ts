import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { recomputeParticipantScore } from '@/lib/services/participant';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const gradeSchema = z.object({
  pointsAwarded: z.coerce.number().min(0, 'Poin tidak boleh negatif'),
  isCorrect: z.boolean().nullable().optional(),
});

/**
 * PATCH /api/quizzes/{id}/grading/answers/{answerId} - nilai satu jawaban esai.
 * Poin di-clamp ke bobot soal; skor peserta dihitung ulang dalam transaksi
 * yang sama. Penilaian ulang diperbolehkan kapan pun (esai dinilai manual).
 */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string; answerId: string }> }) => {
  const auth = await requireStaff(request);
  const { id, answerId: rawAnswer } = await context.params;
  const quizId = assertId(id);
  const answerId = BigInt(assertId(rawAnswer));
  const body = await parseBody(request, gradeSchema);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const result = await prisma.$transaction(async (tx) => {
    const answer = await tx.quizAnswer.findFirst({
      where: { id: answerId, quizQuestion: { quizId } },
      select: {
        id: true,
        quizParticipantId: true,
        isCorrect: true,
        pointsAwarded: true,
        quizQuestion: { select: { id: true, type: true, points: true } },
        participant: { select: { id: true, status: true } },
      },
    });
    if (!answer) throw ApiError.notFound();
    if (answer.quizQuestion.type !== 'essay') {
      throw ApiError.unprocessable('Hanya jawaban esai yang dinilai manual');
    }
    if (answer.participant.status === 'in_progress' || answer.participant.status === 'joined' || answer.participant.status === 'invited') {
      throw ApiError.unprocessable('Peserta masih mengerjakan; penilaian tersedia setelah sesi berakhir');
    }

    const maxPoints = Number(answer.quizQuestion.points);
    const pointsAwarded = Math.min(Math.round(body.pointsAwarded * 100) / 100, maxPoints);
    const isCorrect = body.isCorrect === undefined ? pointsAwarded >= maxPoints : body.isCorrect;

    await tx.quizAnswer.update({
      where: { id: answer.id },
      data: { pointsAwarded, isCorrect },
    });
    const score = await recomputeParticipantScore(tx, answer.quizParticipantId);
    return { score, previous: answer.pointsAwarded === null ? null : Number(answer.pointsAwarded) };
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'answer.graded',
    entityType: 'quiz_answer',
    entityId: String(answerId),
    metadata: { quizId, previous: result.previous, pointsAwarded: body.pointsAwarded },
    request,
  });

  return ok({ message: 'Penilaian disimpan', score: result.score });
});
