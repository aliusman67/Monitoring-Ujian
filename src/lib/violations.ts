import { prisma } from './prisma';
import { CATEGORY_LABELS, type ViolationCategory } from './violation-catalog';

/**
 * Katalog jenis pelanggaran kini hidup di tabel `violation_types` (di-seed dari
 * src/lib/violation-catalog.ts). File ini menyediakan cache proses + helper
 * pengelompokan kategori untuk monitoring & export.
 */

export type { ViolationCategory };
export { CATEGORY_LABELS };

export interface ViolationMeta {
  code: string;
  label: string;
  category: ViolationCategory;
}

const CACHE_TTL_MS = 60_000;
let cache: { map: Map<string, ViolationMeta>; expiresAt: number } | null = null;

export async function loadViolationTypes(): Promise<Map<string, ViolationMeta>> {
  if (cache && cache.expiresAt > Date.now()) return cache.map;
  const rows = await prisma.violationType.findMany();
  const map = new Map<string, ViolationMeta>(
    rows.map((row) => [
      row.code,
      { code: row.code, label: row.label, category: row.category as ViolationCategory },
    ]),
  );
  cache = { map, expiresAt: Date.now() + CACHE_TTL_MS };
  return map;
}

export interface ViolationBreakdownItem {
  typeCode: string;
  label: string;
  count: number;
}

export interface ViolationCategoryGroup {
  category: ViolationCategory;
  label: string;
  count: number;
  items: ViolationBreakdownItem[];
}

/** Ubah hasil groupBy(typeCode) menjadi struktur kategori -> jenis. */
export function groupByCategory(
  counts: Array<{ typeCode: string; count: number }>,
  meta: Map<string, ViolationMeta>,
): ViolationCategoryGroup[] {
  const buckets = new Map<ViolationCategory, ViolationBreakdownItem[]>();

  for (const { typeCode, count } of counts) {
    if (count <= 0) continue;
    const info = meta.get(typeCode);
    if (!info) continue;
    const list = buckets.get(info.category) ?? [];
    list.push({ typeCode, label: info.label, count });
    buckets.set(info.category, list);
  }

  const order: ViolationCategory[] = ['FOCUS', 'NAVIGATION', 'INPUT', 'CAMERA', 'OTHER'];

  return order
    .filter((category) => buckets.has(category))
    .map((category) => {
      const items = buckets.get(category)!.sort((a, b) => b.count - a.count);
      return {
        category,
        label: CATEGORY_LABELS[category],
        count: items.reduce((sum, item) => sum + item.count, 0),
        items,
      };
    });
}
