import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { loadViolationTypes } from '@/lib/violations';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/participants/{participantId} - detail peserta:
 * linimasa pelanggaran berlabel + daftar jawaban terhadap snapshot soal.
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
        joinedAt: true,
        startedAt: true,
        submittedAt: true,
        lastSeenAt: true,
        violationCount: true,
        score: true,
        kickedAt: true,
        kickReason: true,
        deviceId: true,
        ipAddress: true,
        userAgent: true,
        user: { select: { id: true, name: true, username: true, avatarUrl: true } },
        class: { select: { id: true, name: true } },
        violations: {
          select: {
            id: true,
            typeCode: true,
            action: true,
            clientEventId: true,
            occurredAt: true,
            metadata: true,
          },
          orderBy: { occurredAt: 'asc' },
          take: 200,
        },
        answers: {
          select: {
            id: true,
            position: true,
            selectedOptionId: true,
            answerText: true,
            isCorrect: true,
            pointsAwarded: true,
            answeredAt: true,
            quizQuestion: {
              select: {
                id: true,
                type: true,
                content: true,
                points: true,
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
  const catalog = await loadViolationTypes();

  const { violations, answers, ...rest } = participant;
  return ok({
    ...rest,
    score: participant.score === null ? null : Number(participant.score),
    violations: violations.map((violation) => ({
      ...violation,
      label: catalog.get(violation.typeCode)?.label ?? violation.typeCode,
      category: catalog.get(violation.typeCode)?.category ?? 'OTHER',
    })),
    answers: answers.map((answer) => ({
      ...answer,
      pointsAwarded: answer.pointsAwarded === null ? null : Number(answer.pointsAwarded),
      points: Number(answer.quizQuestion.points),
    })),
  });
});
