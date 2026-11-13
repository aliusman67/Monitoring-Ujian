/**
 * Aturan toleransi & dedup pelanggaran (POST /api/student/participants/{id}/violations)
 * sebagai fungsi murni — tanpa Prisma/env agar bisa diuji langsung.
 */

/** Kode keluar aplikasi (mobile) yang divalidasi terhadap toleransi. */
export const APP_BACKGROUND = 'APP_BACKGROUND';

export interface ViolationInput {
  typeCode: string;
  clientEventId?: string;
  occurredAt?: Date;
  durationMs?: number;
}

/**
 * Keluar aplikasi singkat (di bawah toleransi) bukan pelanggaran: server yang
 * memutuskan, bukan klien. Event tanpa durationMs tetap dicatat (perilaku lama).
 */
export function applyAppExitTolerance<T extends ViolationInput>(
  items: T[],
  toleranceMs: number,
): { counted: T[]; ignored: number } {
  const counted = items.filter(
    (item) => !(item.typeCode === APP_BACKGROUND && item.durationMs !== undefined && item.durationMs < toleranceMs),
  );
  return { counted, ignored: items.length - counted.length };
}

/**
 * Dedup DALAM batch: satu aksi fisik (mis. masuk split-screen) bisa memicu
 * beberapa event typeCode sama dengan clientEventId berbeda dalam satu
 * request — hanya kejadian pertama per tipe yang dipertahankan.
 */
export function dedupFirstPerType<T extends ViolationInput>(items: T[]): { unique: T[]; types: Set<string>; dupes: number } {
  const types = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    if (types.has(item.typeCode)) continue;
    types.add(item.typeCode);
    unique.push(item);
  }
  return { unique, types, dupes: items.length - unique.length };
}

/**
 * Dedup LINTAS request: tipe yang sudah tercatat dalam jendela dedup
 * dianggap kejadian fisik yang sama — buang.
 */
export function dropRecentTypes<T extends ViolationInput>(
  items: T[],
  recentTypes: ReadonlySet<string>,
): { toRecord: T[]; dupes: number } {
  if (recentTypes.size === 0) return { toRecord: items, dupes: 0 };
  const toRecord = items.filter((item) => !recentTypes.has(item.typeCode));
  return { toRecord, dupes: items.length - toRecord.length };
}

/** Baris APP_BACKGROUND yang sudah tercatat — calon jangkar jendela dedup. */
export interface AppExitRow {
  id: bigint;
  occurredAt: Date;
  durationMs: number | null;
}

export interface AppExitPlan<T> {
  /** Item yang menjadi pelanggaran baru (jangkar baru). */
  create: T[];
  /** Item yang jatuh di jendela jangkar (tidak menambah violationCount). */
  inWindow: number;
}

/**
 * Jendela dedup APP_BACKGROUND berbasis `occurredAt` KEJADIAN (bukan jam
 * request diterima) — aturan yang sama dengan klien mobile (recordDedup.ts):
 * kejadian yang occurredAt-nya dalam `windowMs` SETELAH sebuah jangkar
 * (pelanggaran tercatat) dianggap satu aksi dengan jangkar itu. Kejadian di
 * luar jendela menjadi jangkar baru — termasuk antara item dalam satu batch,
 * sehingga antrean offline berisi beberapa kali keluar berjauhan tidak lagi
 * diciutkan menjadi satu. Kejadian yang lebih tua dari jangkar tidak pernah
 * dianggap duplikat.
 *
 * `occurredAtOf` harus mengembalikan occurredAt EFEKTIF (setelah clamp) yang
 * juga dipakai saat baris disimpan, agar jangkar baru konsisten dengan DB.
 */
export function planAppExits<T extends ViolationInput>(
  items: T[],
  existing: AppExitRow[],
  windowMs: number,
  occurredAtOf: (item: T) => Date,
): AppExitPlan<T> {
  if (windowMs <= 0) return { create: [...items], inWindow: 0 };

  const anchors = existing.map((row) => row.occurredAt.getTime());
  const ordered = items
    .map((item, index) => ({ item, index, start: occurredAtOf(item).getTime() }))
    .sort((a, b) => a.start - b.start || a.index - b.index);

  const created: { item: T; index: number }[] = [];
  let inWindow = 0;
  for (const entry of ordered) {
    const anchored = anchors.some((anchor) => entry.start >= anchor && entry.start - anchor < windowMs);
    if (anchored) {
      inWindow += 1;
      continue;
    }
    anchors.push(entry.start);
    created.push(entry);
  }
  // Urutan asli batch dipertahankan untuk baris yang disimpan.
  created.sort((a, b) => a.index - b.index);
  return { create: created.map((entry) => entry.item), inWindow };
}

/** occurredAt klien dipakai hanya bila berada di rentang sesi; selain itu jam server. */
export function effectiveOccurredAt(occurredAt: Date | undefined, earliest: Date, now: Date): Date {
  return occurredAt && occurredAt > earliest && occurredAt <= now ? occurredAt : now;
}
