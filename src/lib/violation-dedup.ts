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
  /**
   * Item yang menjadi pelanggaran baru (jangkar baru). durationMs bisa sudah
   * diperpanjang oleh item lain dalam batch yang digabung ke jangkar ini.
   */
  create: T[];
  /** Baris DB yang rentangnya diperpanjang: tulis durationMs baru ke metadata. */
  update: { id: bigint; durationMs: number }[];
  /** Item yang jatuh di jendela jangkar (digabung; tidak menambah violationCount). */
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
 * Kejadian dalam jendela DIGABUNG, bukan dibuang: durasi jangkar diperpanjang
 * menjadi rentang `akhir terjauh − awal jangkar` tanpa menambah
 * violationCount. Penggabungan memakai max(), sehingga kirim ulang item yang
 * sama (retry jaringan, flush ganda) tidak pernah menambah durasi maupun
 * jumlah pelanggaran. Jangkar tidak bergeser: kejadian ≥ windowMs setelah
 * jangkar tetap pelanggaran baru.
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
  if (windowMs <= 0) return { create: [...items], update: [], inWindow: 0 };

  interface Anchor {
    start: number;
    end: number;
    changed: boolean;
    row?: AppExitRow;
    entry?: { item: T; index: number };
  }
  const anchors: Anchor[] = existing.map((row) => {
    const start = row.occurredAt.getTime();
    return { start, end: start + (row.durationMs ?? 0), changed: false, row };
  });
  const ordered = items
    .map((item, index) => ({ item, index, start: occurredAtOf(item).getTime() }))
    .sort((a, b) => a.start - b.start || a.index - b.index);

  let inWindow = 0;
  for (const entry of ordered) {
    const end = entry.start + (entry.item.durationMs ?? 0);
    let anchor: Anchor | undefined;
    for (const candidate of anchors) {
      const inside = entry.start >= candidate.start && entry.start - candidate.start < windowMs;
      if (inside && (!anchor || candidate.start > anchor.start)) anchor = candidate;
    }
    if (anchor) {
      inWindow += 1;
      if (end > anchor.end) {
        anchor.end = end;
        anchor.changed = true;
      }
      continue;
    }
    anchors.push({ start: entry.start, end, changed: false, entry });
  }

  const create = anchors
    .filter((anchor): anchor is Anchor & { entry: { item: T; index: number } } => anchor.entry !== undefined)
    // Urutan asli batch dipertahankan untuk baris yang disimpan.
    .sort((a, b) => a.entry.index - b.entry.index)
    .map((anchor) =>
      anchor.changed ? { ...anchor.entry.item, durationMs: anchor.end - anchor.start } : anchor.entry.item,
    );
  const update = anchors
    .filter((anchor) => anchor.row !== undefined && anchor.changed)
    .map((anchor) => ({ id: anchor.row!.id, durationMs: anchor.end - anchor.start }));
  return { create, update, inWindow };
}

/** occurredAt klien dipakai hanya bila berada di rentang sesi; selain itu jam server. */
export function effectiveOccurredAt(occurredAt: Date | undefined, earliest: Date, now: Date): Date {
  return occurredAt && occurredAt > earliest && occurredAt <= now ? occurredAt : now;
}
