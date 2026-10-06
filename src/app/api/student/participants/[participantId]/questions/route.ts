import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertOwnParticipant } from '@/lib/services/participant';
import { buildStudentQuestions } from '@/lib/services/quiz-payload';

export const dynamic = 'force-dynamic';

/**
 * GET /api/student/participants/{participantId}/questions - soal peserta
 * dengan urutan & urutan opsi miliknya sendiri. Tanpa kunci jawaban.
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
      startedAt: true,
      quiz: {
        select: {
          id: true,
          title: true,
          status: true,
          scheduledEndAt: true,
          showResultToStudent: true,
          passingScore: true,
        },
      },
    },
  });

  if (!participant.startedAt) {
    throw ApiError.conflict('Mulai ujian terlebih dahulu sebelum memuat soal');
  }

  const items = await buildStudentQuestions(prisma, participantId);

  return ok({
    participant: { id: participant.id, status: participant.status, startedAt: participant.startedAt },
    quiz: participant.quiz,
    serverTime: new Date(),
    items,
  });
});
