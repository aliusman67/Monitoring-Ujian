import { VIOLATION_TYPES } from './violation-catalog';

/**
 * Pemetaan murni (tanpa Prisma) antara kode pelanggaran dan kolom laporan.
 * Dipakai server (layanan laporan & ekspor) DAN klien (baris leaderboard yang
 * dibuka), supaya angka aktivitas di layar, di berkas ekspor, dan di panel
 * rincian peserta berasal dari satu definisi.
 *
 * Enam kolom mengikuti format ekspor yang disetujui desain: alih tab,
 * fullscreen, salin, tempel, klik kanan, fokus.
 */

export interface ActivityColumn {
  /** Kunci kolom pada ekspor/csv (snake_case, sesuai desain). */
  key: string;
  /** Label tampil (Bahasa Indonesia). */
  label: string;
  codes: string[];
}

const FOCUS_CODES = VIOLATION_TYPES.filter(
  (type) => type.category === 'FOCUS' && type.code !== 'TAB_SWITCH',
).map((type) => type.code);

export const ACTIVITY_COLUMNS: ActivityColumn[] = [
  { key: 'alih_tab', label: 'Beralih tab', codes: ['TAB_SWITCH'] },
  { key: 'fullscreen', label: 'Fullscreen', codes: ['FULLSCREEN_EXIT'] },
  { key: 'salin', label: 'Salin', codes: ['COPY_ATTEMPT'] },
  { key: 'tempel', label: 'Tempel', codes: ['PASTE_ATTEMPT'] },
  { key: 'klik_kanan', label: 'Klik kanan', codes: ['RIGHT_CLICK'] },
  { key: 'fokus', label: 'Fokus', codes: FOCUS_CODES },
];

/** Jumlah kejadian satu kolom aktivitas dari daftar kode pelanggaran. */
export function activityCountFromCodes(codes: string[], column: ActivityColumn): number {
  const owned = new Set(codes);
  return column.codes.reduce((sum, code) => sum + (owned.has(code) ? 1 : 0), 0);
}

/** Jumlah kejadian satu kolom aktivitas dari matriks per-kode. */
export function activityCount(counts: Record<string, number>, column: ActivityColumn): number {
  return column.codes.reduce((sum, code) => sum + (counts[code] ?? 0), 0);
}

/** Ringkasan "Beralih tab: 1 · Fullscreen: 0 · …" untuk panel rincian peserta. */
export function activitySummaryLine(activity: Record<string, number>): string {
  return ACTIVITY_COLUMNS.map((column) => `${column.label}: ${activity[column.key] ?? 0}`).join(' · ');
}

/**
 * Label status untuk laporan/ekspor. Desain contoh hanya memuat "Selesai" dan
 * "Dihentikan"; mesin status kita punya lebih, jadi sisanya dipetakan ke makna
 * terdekat yang tetap terbaca manusia.
 */
export function reportStatusLabel(status: string): string {
  switch (status) {
    case 'submitted':
    case 'timed_out':
      return 'Selesai';
    case 'terminated':
    case 'kicked':
      return 'Dihentikan';
    case 'absent':
      return 'Tidak hadir';
    case 'in_progress':
      return 'Mengerjakan';
    case 'joined':
      return 'Bergabung';
    default:
      return 'Diundang';
  }
}
