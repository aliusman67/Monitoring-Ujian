/**
 * Jendela waktu gabung ujian — SATU sumber kebenaran untuk semua klien
 * (portal web siswa di repo ini dan aplikasi mobile `mobile-quiz`).
 *
 * Kebijakan produk: siswa baru boleh masuk ruang tunggu 15 menit sebelum
 * jadwal mulai. Sebelum itu tombol "Gabung" dikunci di UI DAN ditolak di
 * endpoint join (penolakan server bersifat otoritatif — UI hanya kenyamanan).
 *
 * Batas 15 menit ini sengaja sama dengan lead time pengingat ujian di aplikasi
 * mobile: notifikasi masuk tepat saat pendaftaran dibuka.
 *
 * SINKRONISASI: nilai ini dicerminkan di `mobile-quiz/src/lib/status.ts`
 * (`JOIN_LEAD_MS`). Ubah keduanya bersama.
 */

export const JOIN_LEAD_MS = 15 * 60_000;

export interface JoinWindowQuiz {
  status: string;
  scheduledStartAt: Date | string;
  /** Batas akhir jendela ujian — setelah ini tidak ada join lagi. */
  scheduledEndAt: Date | string;
}

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/** Kapan gabung dibuka (epoch ms); null bila jadwal tidak terbaca. */
export function joinOpensAtMs(quiz: JoinWindowQuiz): number | null {
  const start = toMs(quiz.scheduledStartAt);
  return Number.isNaN(start) ? null : start - JOIN_LEAD_MS;
}

/**
 * True bila ujian masih terjadwal dan jendela gabung belum terbuka.
 * Ujian `ongoing` TIDAK pernah terkunci — guru yang memulai adalah sinyal
 * resmi untuk masuk, termasuk bila dimulainya molor dari jadwal.
 */
export function isJoinLocked(quiz: JoinWindowQuiz, nowMs: number): boolean {
  if (quiz.status !== 'scheduled') return false;
  const opensAt = joinOpensAtMs(quiz);
  return opensAt !== null && nowMs < opensAt;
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
