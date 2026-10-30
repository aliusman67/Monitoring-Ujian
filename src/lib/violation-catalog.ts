/**
 * Katalog jenis pelanggaran — data murni tanpa import Prisma agar bisa dipakai
 * seed (prisma/seed.ts) maupun runtime. Baris-baris ini di-seed ke tabel
 * violation_types; kode = identifier string (bukan enum DB lagi).
 */

export type ViolationCategory = 'FOCUS' | 'NAVIGATION' | 'INPUT' | 'CAMERA' | 'OTHER';

export interface ViolationTypeSeed {
  code: string;
  label: string;
  category: ViolationCategory;
}

export const CATEGORY_LABELS: Record<ViolationCategory, string> = {
  FOCUS: 'Fokus halaman & aplikasi',
  NAVIGATION: 'Navigasi & fullscreen',
  INPUT: 'Input & developer tools',
  CAMERA: 'Proctoring kamera',
  OTHER: 'Lainnya & integritas perangkat',
};

export const VIOLATION_TYPES: ViolationTypeSeed[] = [
  // Web: fokus halaman
  { code: 'TAB_SWITCH', label: 'Pindah tab', category: 'FOCUS' },
  { code: 'WINDOW_BLUR', label: 'Jendela kehilangan fokus', category: 'FOCUS' },

  // Mobile (aplikasi siswa): fokus aplikasi
  { code: 'APP_BACKGROUND', label: 'Aplikasi pindah ke latar belakang', category: 'FOCUS' },
  { code: 'SPLIT_SCREEN', label: 'Mode layar terbagi aktif', category: 'FOCUS' },
  { code: 'NOTIFICATION_SHADE', label: 'Papan notifikasi dibuka', category: 'FOCUS' },
  { code: 'LOCK_SCREEN', label: 'Layar dikunci saat sesi', category: 'FOCUS' },
  { code: 'INCOMING_CALL', label: 'Panggilan masuk', category: 'FOCUS' },

  // Navigasi & fullscreen
  { code: 'FULLSCREEN_EXIT', label: 'Keluar dari fullscreen', category: 'NAVIGATION' },
  { code: 'PAGE_RELOAD', label: 'Memuat ulang halaman', category: 'NAVIGATION' },
  { code: 'PAGE_LEAVE_ATTEMPT', label: 'Mencoba meninggalkan halaman', category: 'NAVIGATION' },

  // Input & developer tools (web)
  { code: 'COPY_ATTEMPT', label: 'Upaya menyalin teks', category: 'INPUT' },
  { code: 'PASTE_ATTEMPT', label: 'Upaya menempel teks', category: 'INPUT' },
  { code: 'RIGHT_CLICK', label: 'Klik kanan', category: 'INPUT' },
  { code: 'DEVTOOLS_OPEN', label: 'Developer tools terbuka', category: 'INPUT' },
  { code: 'PRINT_SCREEN', label: 'Tangkapan layar', category: 'INPUT' },

  // Proctoring kamera
  { code: 'FACE_NOT_DETECTED', label: 'Wajah tidak terdeteksi', category: 'CAMERA' },
  { code: 'MULTIPLE_FACES', label: 'Terdeteksi lebih dari satu wajah', category: 'CAMERA' },
  { code: 'CAMERA_BLOCKED', label: 'Kamera tertutup atau mati', category: 'CAMERA' },
  { code: 'PERMISSION_REVOKED', label: 'Izin kamera dicabut saat sesi', category: 'CAMERA' },

  // Lain-lain & integritas perangkat (mobile)
  { code: 'SCREENSHOT_TAKEN', label: 'Tangkapan layar diambil (perangkat)', category: 'OTHER' },
  { code: 'SCREEN_RECORDING', label: 'Perekaman layar terdeteksi', category: 'OTHER' },
  { code: 'USB_DEBUGGING', label: 'USB debugging aktif', category: 'OTHER' },
  // Kode aplikasi mobile (kontrak: README §Proteksi Perangkat mobile-quiz).
  // ROOT_DETECTED menggantikan ROOT_OR_JAILBREAK — tidak ada pengirim kode lama.
  { code: 'ROOT_DETECTED', label: 'Perangkat Dimodifikasi', category: 'OTHER' },
  { code: 'DEBUGGER_ATTACHED', label: 'Debugger Terhubung', category: 'OTHER' },
  { code: 'EMULATOR_DETECTED', label: 'Berjalan di Emulator', category: 'OTHER' },
  { code: 'SSL_MITM_DETECTED', label: 'Koneksi Dicegat', category: 'OTHER' },
  { code: 'NETWORK_DISCONNECT', label: 'Koneksi terputus', category: 'OTHER' },
  { code: 'OTHER', label: 'Lainnya', category: 'OTHER' },
];

export const VIOLATION_TYPE_CODES = VIOLATION_TYPES.map((v) => v.code);
