import { prisma } from '@/lib/prisma';
import { assertUuid, handle, ok, parseBody } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { rateLimit } from '@/lib/rate-limit';
import { assertCanAnswer, getOwnParticipant, recomputeScore } from '@/lib/services/participant';
import { saveAnswers } from '@/lib/services/answers';
import { bulkAnswersSchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ participantId: string }> };

/**
 * Skor berjalan untuk monitoring TIDAK perlu dihitung tiap autosave:
 * recomputeScore menarik 1 findMany soal + 1 findMany jawaban + 1 update per
 * panggilan. Pada 1231 siswa autosave tiap ±30 detik itu ±41 recompute/s
 * (±125 query/s) hanya untuk angka yang boleh terlambat beberapa detik.
 * Dibatasi 1x per 12 detik per peserta; submit/kick/end tetap menghitung
 * ulang secara definitif lewat finalizeParticipant, jadi nilai terkunci selalu
 * akurat. Peta dibersihkan berkala agar tidak tumbuh tanpa batas.
 */
const RECOMPUTE_MIN_INTERVAL_MS = 12_000;
const globalForRecompute = globalThis as unknown as {
  __scoreRecomputeAt?: Map<string, number>;
};
const scoreRecomputeAt: Map<string, number> = (globalForRecompute.__scoreRecomputeAt ??= new Map());
let lastRecomputeSweep = 0;

function shouldRecomputeScore(participantId: string): boolean {
  const now = Date.now();
  if (now - lastRecomputeSweep > 120_000) {
    lastRecomputeSweep = now;
    for (const [id, at] of scoreRecomputeAt) {
      if (now - at > 10 * 60_000) scoreRecomputeAt.delete(id);
    }
  }
  const last = scoreRecomputeAt.get(participantId);
  if (last && now - last < RECOMPUTE_MIN_INTERVAL_MS) return false;
  scoreRecomputeAt.set(participantId, now);
  return true;
}

/**
 * POST /api/student/participants/{participantId}/answers - autosave jawaban.
 *
 * Menerima satu atau banyak jawaban sekaligus sehingga klien mobile dapat
 * menyinkronkan antrean setelah sempat offline. Operasinya upsert dan
 * idempoten: mengirim ulang jawaban yang sama tidak menggandakan data.
 *
 * Skor berjalan live-monitoring dihitung ulang paling sering 1x per 12 detik
 * per peserta (lihat catatan di atas); angka final selalu dihitung saat submit.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStudent(request);
  await assertSignedRequest(request, auth);
  const { participantId } = await params;
  assertUuid(participantId);
  await rateLimit(`answers:${participantId}`, 30, 60);
  const body = await parseBody(request, bulkAnswersSchema);

  const participant = await getOwnParticipant(participantId, auth.user.id);
  assertCanAnswer(participant);

  const result = await saveAnswers({
    participantId,
    quizId: participant.quizId,
    answers: body.answers,
  });

  // saveAnswers sudah menandai lastSeenAt di dalam transaksinya.
  if (shouldRecomputeScore(participantId)) {
    await recomputeScore(participantId);
  }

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
