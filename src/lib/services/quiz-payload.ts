import { prisma } from '../prisma';

/**
 * Cache in-memory payload soal per quiz.
 *
 * Saat guru menekan Start, SELURUH siswa (bisa 1231 orang) memanggil
 * GET /student/participants/{id}/questions dalam hitungan detik. Isi soal
 * identik untuk semua peserta - hanya urutannya yang diacak per orang.
 * Tanpa cache, tiap request menarik join quizQuestion -> question -> options
 * dari Postgres sekaligus (1231 query berat dalam ~30 detik = antrian pool
 * = heartbeat siswa ikut macet).
 *
 * Keamanan data: select ini HANYA berisi field yang memang boleh dilihat
 * siswa (tanpa isCorrect/answerKey/explanation), jadi menyimpannya di memori
 * proses tidak membuka rahasia baru - yang sudah terkirim ke klien tetap sama.
 *
 * Konsistensi: TTL 60 detik. Susunan soal quiz yang sedang berjalan (ONGOING)
 * tidak dapat diubah oleh jalur mana pun (route edit menolak status terkunci),
 * sehingga payload yang sudah terlanjur di-cache selama ≤60 detik tidak akan
 * pernah "berbeda dari DB" selama ujian berlangsung. Untuk quiz yang belum
 * berjalan, staleness 60 detik tidak relevan karena soal baru dipakai saat
 * Start dan payload akan termuat ulang setelah TTL lewat.
 */

export interface CachedQuizQuestion {
  id: string;
  points: number;
  orderIndex: number;
  question: {
    id: string;
    text: string;
    type: string;
    imageUrl: string | null;
    options: Array<{ id: string; label: string; text: string; imageUrl: string | null }>;
  };
}

interface CacheEntry {
  at: number;
  rows: CachedQuizQuestion[];
}

const TTL_MS = 60_000;
const MAX_QUIZZES_CACHED = 50;

const globalForPayload = globalThis as unknown as { __quizPayloadCache?: Map<string, CacheEntry> };
const cache: Map<string, CacheEntry> = (globalForPayload.__quizPayloadCache ??= new Map());

/** Buang cache satu quiz (panggil bila susunan soal diubah di luar jalur normal). */
export function invalidateQuizPayload(quizId: string): void {
  cache.delete(quizId);
}

export async function getQuizQuestionsPayload(quizId: string): Promise<CachedQuizQuestion[]> {
  const hit = cache.get(quizId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;

  const rows = (await prisma.quizQuestion.findMany({
    where: { quizId },
    orderBy: { orderIndex: 'asc' },
    select: {
      id: true,
      points: true,
      orderIndex: true,
      question: {
        select: {
          id: true,
          text: true,
          type: true,
          imageUrl: true,
          options: {
            orderBy: { orderIndex: 'asc' },
            select: { id: true, label: true, text: true, imageUrl: true },
          },
        },
      },
    },
  })) as unknown as CachedQuizQuestion[];

  if (cache.size >= MAX_QUIZZES_CACHED) {
    // Buang entri tertua bila ada quiz aktif lebih banyak dari batas cache.
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) cache.delete(oldest[0]);
  }
  cache.set(quizId, { at: Date.now(), rows });
  return rows;
}
