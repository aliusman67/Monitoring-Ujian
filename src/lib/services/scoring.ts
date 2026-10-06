import type { ParticipantStatus } from '@prisma/client';

/**
 * Penilaian skema snapshot:
 *   - multiple_choice dinilai otomatis saat jawaban disimpan (membandingkan
 *     selected_option_id dengan is_correct di quiz_question_options)
 *   - essay is_correct/points_awarded NULL sampai dinilai guru
 * Skor peserta = total points_awarded / total bobot soal x 100 (0-100, 2 desimal).
 */

export interface SnapshotOption {
  id: number;
  isCorrect: boolean;
}

export interface GradeResult {
  isCorrect: boolean;
  pointsAwarded: number;
}

export function gradeMultipleChoice(
  selectedOptionId: number | null | undefined,
  options: SnapshotOption[],
  points: number,
): GradeResult {
  const isCorrect =
    selectedOptionId != null && options.some((option) => option.id === selectedOptionId && option.isCorrect);
  return { isCorrect, pointsAwarded: isCorrect ? points : 0 };
}

/** Bulatkan ke 2 desimal agar pas dengan Decimal(5,2). */
export function toScore(rawPoints: number, maxPoints: number): number | null {
  if (maxPoints <= 0) return null;
  return Math.round((rawPoints / maxPoints) * 100 * 100) / 100;
}

/** Fisher-Yates - dipakai untuk opsi acak soal/opsi per peserta. */
export function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

export const TERMINAL_STATUSES: ParticipantStatus[] = [
  'submitted',
  'timed_out',
  'kicked',
  'terminated',
  'absent',
];

/** Status yang masih mengizinkan menyimpan jawaban. */
export const ANSWERABLE_STATUSES: ParticipantStatus[] = ['in_progress'];

export const STATUS_MESSAGE: Record<string, string> = {
  invited: 'Ujian belum dimulai untuk Anda. Masuk ke ruang tunggu terlebih dahulu',
  joined: 'Ujian belum dimulai. Tekan mulai saat guru memulai sesi',
  submitted: 'Jawaban Anda sudah terkumpul',
  timed_out: 'Waktu pengerjaan telah habis',
  kicked: 'Anda dikeluarkan dari ujian oleh pengawas',
  terminated: 'Sesi Anda dihentikan otomatis karena melewati batas pelanggaran',
  absent: 'Anda tercatat tidak mengikuti ujian ini',
};
