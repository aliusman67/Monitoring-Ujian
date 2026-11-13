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

/** occurredAt klien dipakai hanya bila berada di rentang sesi; selain itu jam server. */
export function effectiveOccurredAt(occurredAt: Date | undefined, earliest: Date, now: Date): Date {
  return occurredAt && occurredAt > earliest && occurredAt <= now ? occurredAt : now;
}
