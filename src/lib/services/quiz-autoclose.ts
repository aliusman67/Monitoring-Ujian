import { prisma } from '../prisma';
import { getRedis, key, NODE_ID, warnRedisThrottled } from '../redis';
import { closeExpiredParticipants } from './participant';
import { publishQuizEvent } from './event-bus';

/**
 * Penutup ujian otomatis saat jendela waktu (scheduledEndAt) lewat.
 *
 * Tanpa ini, quiz berhenti berstatus `ongoing` hanya bila pengawas menekan
 * tombol "akhiri" — bila lupa, quiz "tetap berjalan" melewati batas waktu:
 * peserta yang menutup browser tak pernah di-closed (heartbeat hanya menutup
 * sesi yang masih mengirim beacon), dashboard/monitor menampilkan ujian yang
 * sudah mati, dan status tak pernah menjadi `completed`.
 *
 * Jalur manual (/api/quizzes/{id}/end) memakai fungsi penutup yang sama,
 * sehingga hasil sweep identik dengan end manual: in_progress -> timed_out,
 * invited/joined -> absent, skor dihitung ulang per quiz.
 *
 * Dipanggil berkala dari instrumentation.ts (satu interval per proses Node).
 * Multi-instance: gembok Redis SET NX supaya hanya satu proses yang menyapu
 * per jendela; tanpa Redis (dev/scale=1) sapuan jalan terus — idempoten lewat
 * guard status di finalizeParticipant + filter status pada query.
 */

export const SWEEP_INTERVAL_MS = 15_000;

export async function sweepExpiredQuizzes(): Promise<number> {
  // Gembok lintas-instance: hanya pemegang gembok yang menyapu siklus ini.
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    try {
      const lock = await redis.set(key('sweep', 'quiz-expiry'), NODE_ID, 'PX', SWEEP_INTERVAL_MS - 3_000, 'NX');
      if (lock !== 'OK') return 0;
    } catch (error) {
      // Redis gagal: lanjut tanpa gembok. Kerja ganda di beberapa instance
      // tetap aman (idempoten), lebih baik daripada tidak ada sweep sama sekali.
      warnRedisThrottled('[quiz-sweep] gembok Redis gagal, sapuan tanpa gembok:', (error as Error).message);
    }
  }

  const now = new Date();
  const expired = await prisma.quiz.findMany({
    where: { status: 'ongoing', scheduledEndAt: { lte: now } },
    select: { id: true },
  });

  for (const quiz of expired) {
    try {
      await prisma.$transaction(async (tx) => {
        await closeExpiredParticipants(tx, quiz.id);
        await tx.quiz.update({ where: { id: quiz.id }, data: { status: 'completed', endedAt: now } });
      });
      publishQuizEvent(quiz.id, 'quiz.ended', { quizId: quiz.id, endedBy: 'system:timeout' });
      console.log(`[quiz-sweep] quiz ${quiz.id} otomatis ditutup (melewati scheduledEndAt)`);
    } catch (error) {
      // Satu quiz gagal jangan menghentikan sisa sapuan; coba lagi siklus berikut.
      console.error(`[quiz-sweep] gagal menutup quiz ${quiz.id}:`, (error as Error).message);
    }
  }

  return expired.length;
}
