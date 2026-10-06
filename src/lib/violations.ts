import { ViolationSeverity, ViolationType } from '@prisma/client';

/**
 * Pengelompokan jenis pelanggaran untuk tampilan "detail kategori pelanggaran"
 * di live monitoring dan halaman hasil (collapsible per kategori).
 */

export type ViolationCategory = 'FOCUS' | 'NAVIGATION' | 'INPUT' | 'CAMERA' | 'OTHER';

interface ViolationMeta {
  category: ViolationCategory;
  label: string;
  defaultSeverity: ViolationSeverity;
}

export const VIOLATION_CATALOG: Record<ViolationType, ViolationMeta> = {
  // Web: fokus halaman
  TAB_SWITCH: { category: 'FOCUS', label: 'Pindah tab', defaultSeverity: ViolationSeverity.HIGH },
  WINDOW_BLUR: { category: 'FOCUS', label: 'Jendela kehilangan fokus', defaultSeverity: ViolationSeverity.MEDIUM },

  // Mobile (aplikasi siswa): fokus aplikasi
  APP_BACKGROUND: { category: 'FOCUS', label: 'Aplikasi pindah ke latar belakang', defaultSeverity: ViolationSeverity.MEDIUM },
  SPLIT_SCREEN: { category: 'FOCUS', label: 'Mode layar terbagi aktif', defaultSeverity: ViolationSeverity.MEDIUM },
  NOTIFICATION_SHADE: { category: 'FOCUS', label: 'Papan notifikasi dibuka', defaultSeverity: ViolationSeverity.MEDIUM },
  LOCK_SCREEN: { category: 'FOCUS', label: 'Layar dikunci saat sesi', defaultSeverity: ViolationSeverity.MEDIUM },
  INCOMING_CALL: { category: 'FOCUS', label: 'Panggilan masuk', defaultSeverity: ViolationSeverity.LOW },

  FULLSCREEN_EXIT: { category: 'NAVIGATION', label: 'Keluar dari fullscreen', defaultSeverity: ViolationSeverity.HIGH },
  PAGE_RELOAD: { category: 'NAVIGATION', label: 'Memuat ulang halaman', defaultSeverity: ViolationSeverity.MEDIUM },
  PAGE_LEAVE_ATTEMPT: { category: 'NAVIGATION', label: 'Mencoba meninggalkan halaman', defaultSeverity: ViolationSeverity.HIGH },

  COPY_ATTEMPT: { category: 'INPUT', label: 'Upaya menyalin teks', defaultSeverity: ViolationSeverity.MEDIUM },
  PASTE_ATTEMPT: { category: 'INPUT', label: 'Upaya menempel teks', defaultSeverity: ViolationSeverity.HIGH },
  RIGHT_CLICK: { category: 'INPUT', label: 'Klik kanan', defaultSeverity: ViolationSeverity.LOW },
  DEVTOOLS_OPEN: { category: 'INPUT', label: 'Developer tools terbuka', defaultSeverity: ViolationSeverity.HIGH },
  PRINT_SCREEN: { category: 'INPUT', label: 'Tangkapan layar', defaultSeverity: ViolationSeverity.MEDIUM },

  FACE_NOT_DETECTED: { category: 'CAMERA', label: 'Wajah tidak terdeteksi', defaultSeverity: ViolationSeverity.MEDIUM },
  MULTIPLE_FACES: { category: 'CAMERA', label: 'Terdeteksi lebih dari satu wajah', defaultSeverity: ViolationSeverity.HIGH },
  CAMERA_BLOCKED: { category: 'CAMERA', label: 'Kamera tertutup atau mati', defaultSeverity: ViolationSeverity.HIGH },
  PERMISSION_REVOKED: { category: 'CAMERA', label: 'Izin kamera dicabut saat sesi', defaultSeverity: ViolationSeverity.HIGH },

  // Mobile: tangkapan/perekaman layar & integritas perangkat
  SCREENSHOT_TAKEN: { category: 'OTHER', label: 'Tangkapan layar diambil (perangkat)', defaultSeverity: ViolationSeverity.HIGH },
  SCREEN_RECORDING: { category: 'OTHER', label: 'Perekaman layar terdeteksi', defaultSeverity: ViolationSeverity.HIGH },
  USB_DEBUGGING: { category: 'OTHER', label: 'USB debugging aktif', defaultSeverity: ViolationSeverity.MEDIUM },
  ROOT_OR_JAILBREAK: { category: 'OTHER', label: 'Perangkat ter-root/jailbreak', defaultSeverity: ViolationSeverity.HIGH },
  EMULATOR_DETECTED: { category: 'OTHER', label: 'Perangkat terdeteksi emulator', defaultSeverity: ViolationSeverity.HIGH },

  NETWORK_DISCONNECT: { category: 'OTHER', label: 'Koneksi terputus', defaultSeverity: ViolationSeverity.LOW },
  OTHER: { category: 'OTHER', label: 'Lainnya', defaultSeverity: ViolationSeverity.LOW },
};

export const CATEGORY_LABELS: Record<ViolationCategory, string> = {
  FOCUS: 'Fokus halaman & aplikasi',
  NAVIGATION: 'Navigasi & fullscreen',
  INPUT: 'Input & developer tools',
  CAMERA: 'Proctoring kamera',
  OTHER: 'Lainnya & integritas perangkat',
};

export function defaultSeverity(type: ViolationType): ViolationSeverity {
  return VIOLATION_CATALOG[type].defaultSeverity;
}

export interface ViolationBreakdownItem {
  type: ViolationType;
  label: string;
  count: number;
}

export interface ViolationCategoryGroup {
  category: ViolationCategory;
  label: string;
  count: number;
  items: ViolationBreakdownItem[];
}

/**
 * Ubah hasil `groupBy(type)` menjadi struktur bertingkat kategori -> jenis,
 * siap dipakai komponen collapsible di frontend.
 */
export function groupByCategory(
  counts: Array<{ type: ViolationType; count: number }>,
): ViolationCategoryGroup[] {
  const buckets = new Map<ViolationCategory, ViolationBreakdownItem[]>();

  for (const { type, count } of counts) {
    if (count <= 0) continue;
    const meta = VIOLATION_CATALOG[type];
    const list = buckets.get(meta.category) ?? [];
    list.push({ type, label: meta.label, count });
    buckets.set(meta.category, list);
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
