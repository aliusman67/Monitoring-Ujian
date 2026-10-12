import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import {
  assertOwnParticipant,
  finalizeParticipant,
  recomputeParticipantScore,
  studentCanSeeResult,
} from '@/lib/services/participant';
import { saveAnswers } from '@/lib/services/answers';
import { publish } from '@/lib/services/event-bus';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const submitSchema = z.object({
  /** Jawaban terakhir yang belum sempat ter-autosave. */
  answers: z
    .array(
      z.object({
        quizQuestionId: z.number().int().min(1),
        selectedOptionId: z.number().int().min(1).nullable().optional(),
        answerText: z.string().max(20_000).nullable().optional(),
      }),
    )
    .max(200)
    .optional(),
});

/**
 * POST /api/student/participants/{participantId}/submit - kumpulkan jawaban.
 * Bila jendela quiz sudah lewat, status menjadi timed_out (bukan submitted).
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);
  const body = await parseBody(request, submitSchema);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      id: true,
      status: true,
      quizId: true,
      quiz: { select: { scheduledEndAt: true, status: true, endedAt: true, showResultToStudent: true } },
    },
  });
  if (participant.status === 'submitted' || participant.status === 'timed_out') {
    throw ApiError.conflict('Jawaban Anda sudah terkumpul');
  }
  if (participant.status !== 'in_progress') {
    throw ApiError.conflict('Sesi tidak dalam status mengerjakan');
  }

  const now = new Date();
  const late = now > participant.quiz.scheduledEndAt;
  const finalStatus = late ? 'timed_out' : 'submitted';

  const score = await prisma.$transaction(async (tx) => {
    if (body.answers?.length) {
      await saveAnswers(tx, { participantId, items: body.answers });
    }
    const moved = await finalizeParticipant(tx, participantId, finalStatus, { submittedAt: now });
    if (!moved) throw ApiError.conflict('Sesi sudah diakhiri lebih dulu');
    return recomputeParticipantScore(tx, participantId);
  });

  publish(participant.quizId, 'participant.submitted', {
    quizId: participant.quizId,
    participantId,
    userId: auth.user.id,
    name: auth.user.name,
    status: finalStatus,
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'participant.submit',
    entityType: 'quiz_participant',
    entityId: participantId,
    metadata: { late },
    request,
  });

  // Skor hanya dibuka bila quiz sudah selesai & guru mengizinkan.
  return ok({
    status: finalStatus,
    score: studentCanSeeResult(participant.quiz) ? score : null,
    submittedAt: now,
  });
});
