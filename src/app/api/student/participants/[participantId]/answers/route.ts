import { prisma } from '@/lib/prisma';
import { handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertCanAnswer, getOwnParticipant, recomputeScore } from '@/lib/services/participant';
import { saveAnswers } from '@/lib/services/answers';
import { bulkAnswersSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * POST /api/student/participants/{participantId}/answers - autosave jawaban.
 *
 * Menerima satu atau banyak jawaban sekaligus sehingga klien mobile dapat
 * menyinkronkan antrean setelah sempat offline. Operasinya upsert dan
 * idempoten: mengirim ulang jawaban yang sama tidak menggandakan data.
 *
 * Skor dihitung ulang setiap autosave agar live monitoring menampilkan nilai
 * berjalan tanpa perlu menunggu siswa submit.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  const { participantId } = await params;
  const body = await parseBody(request, bulkAnswersSchema);

  const participant = await getOwnParticipant(participantId, auth.user.id);
  assertCanAnswer(participant);

  const result = await saveAnswers({
    participantId,
    quizId: participant.quizId,
    answers: body.answers,
  });

  await Promise.all([
    recomputeScore(participantId),
    prisma.quizParticipant.update({
      where: { id: participantId },
      data: { lastSeenAt: new Date() },
    }),
  ]);

  const answeredCount = await prisma.answer.count({ where: { participantId } });

  return ok({
    saved: result.saved,
    rejected: result.rejected,
    answeredCount,
    remainingSeconds: participant.deadlineAt
      ? Math.max(0, Math.floor((participant.deadlineAt.getTime() - Date.now()) / 1000))
      : null,
    serverTime: new Date().toISOString(),
  });
});
