/**
 * Batas waktu gabung ujian — SATU sumber kebenaran untuk semua klien
 * (portal web siswa di repo ini dan aplikasi mobile `mobile-quiz`).
 *
 * Kebijakan produk: siswa BEBAS masuk ruang tunggu sejak quiz dipublish —
 * tidak ada penguncian "berapa menit sebelum mulai". Satu-satunya batas adalah
 * kedaluwarsa: setelah `scheduledEndAt` lewat, join ditolak (penolakan server
 * bersifat otoritatif — UI hanya kenyamanan).
 *
 * SINKRONISASI: aturan ini dicerminkan di `mobile-quiz/src/lib/status.ts`
 * (`isJoinExpired`). Ubah keduanya bersama.
 */

export interface JoinWindowQuiz {
  status: string;
  /** Batas akhir jendela ujian — setelah ini tidak ada join lagi. */
  scheduledEndAt: Date | string;
}

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/**
 * True bila jendela waktu ujian sudah lewat seluruhnya
 * (`now > scheduledEndAt`) — join tidak mungkin lagi, terlepas status quiz
 * masih `scheduled` (guru tidak pernah memulai) atau `ongoing` (sweep
 * penutup otomatis belum sempat jalan). Status `completed`/`cancelled`
 * ditolak terpisah oleh endpoint join.
 */
export function isJoinExpired(quiz: JoinWindowQuiz, nowMs: number): boolean {
  const end = toMs(quiz.scheduledEndAt);
  return !Number.isNaN(end) && nowMs > end;
}
