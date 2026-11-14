import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { env } from '@/lib/env';
import { rateLimit } from '@/lib/rate-limit';
import { assertOwnParticipant } from '@/lib/services/participant';
import { attachStudent, detachStudent, sseResponse, studentStreamCount } from '@/lib/services/waiting-room-hub';

export const dynamic = 'force-dynamic';

/**
 * GET /api/student/participants/{participantId}/waiting-room/stream - SSE
 * ruang tunggu siswa (pengganti polling 5 detik).
 *
 * Event:
 *   snapshot  - {quiz, counts, participants} (sama bentuknya dengan
 *               GET .../waiting-room, tetapi `participants` hanya preview
 *               peserta yang sudah join). Dikirim saat connect dan setiap
 *               ada perubahan relevan (maks ~1x/detik).
 *   reconnect - server menutup stream (umur maksimum); klien reconnect.
 *   : keep-alive tiap 20 detik.
 *
 * Auth Bearer + tanda tangan seperti endpoint siswa lain. Hanya pemilik
 * baris peserta (404 selain itu). Satu stream per peserta: koneksi baru
 * menggantikan yang lama.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  // Pembatas per user (bukan per IP: satu sekolah = satu IP) terhadap reconnect storm.
  await rateLimit(`wr-stream:${auth.user.id}`, 40, 300);

  await assertOwnParticipant(prisma, participantId, auth.user.id);
  const participant = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: { quizId: true },
  });
  const { quizId } = participant;

  if (studentStreamCount(quizId) >= env.waitingRoomMaxStreamsPerQuiz) {
    throw ApiError.conflict('Terlalu banyak koneksi realtime untuk quiz ini; gunakan polling');
  }

  return sseResponse(
    request,
    (sink) => attachStudent(quizId, participantId, sink),
    (sink) => detachStudent(quizId, participantId, sink),
  );
});
