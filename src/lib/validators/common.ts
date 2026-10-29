import { z } from 'zod';

/** ID integer auto-increment (skema DBML). Menerima string dari query/body. */
export const idSchema = z.coerce
  .number({ errorMap: () => ({ message: 'Format ID tidak valid' }) })
  .int('Format ID tidak valid')
  .min(1, 'Format ID tidak valid')
  .max(Number.MAX_SAFE_INTEGER, 'Format ID tidak valid');

export const paginationSchema = z.object({
  // Batas atas `page` menahan OFFSET astronomis: `?page=9e15` membuat Postgres
  // memvalidasi angka di luar rentang dan mengubahnya menjadi error 500.
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  sortBy: z.string().trim().max(40).optional(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});

export type PaginationQuery = z.infer<typeof paginationSchema>;

export function skipTake(query: { page: number; perPage: number }) {
  return { skip: (query.page - 1) * query.perPage, take: query.perPage };
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 16;

/**
 * Aturan komposisi password policy. Sumber kebenaran tunggal: dipakai
 * `passwordSchema` (server, via Zod) dan `validatePasswordPolicy` (klien,
 * fungsi murni) sehingga pesan error keduanya tidak pernah berbeda.
 */
const PASSWORD_RULES: ReadonlyArray<{ pattern: RegExp; message: string }> = [
  { pattern: /[A-Z]/, message: 'Password harus memuat huruf besar' },
  { pattern: /[a-z]/, message: 'Password harus memuat huruf kecil' },
  { pattern: /[0-9]/, message: 'Password harus memuat angka' },
  { pattern: /[^A-Za-z0-9]/, message: 'Password harus memuat karakter spesial (contoh: !@#$%)' },
];

/**
 * Password policy: 8–16 karakter, wajib memuat huruf besar, huruf kecil,
 * angka, dan karakter spesial. Berlaku untuk tambah user admin, reset
 * password, ganti password, dan password awal impor massal.
 */
export const passwordSchema = PASSWORD_RULES.reduce<z.ZodString>(
  (schema, rule) => schema.regex(rule.pattern, rule.message),
  z
    .string()
    .min(PASSWORD_MIN, `Password minimal ${PASSWORD_MIN} karakter`)
    .max(PASSWORD_MAX, `Password maksimal ${PASSWORD_MAX} karakter`),
);

/** Cermin klien yang pure dari passwordSchema — mengembalikan pesan pelanggaran pertama, atau null bila sesuai policy. */
export function validatePasswordPolicy(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Password minimal ${PASSWORD_MIN} karakter`;
  if (password.length > PASSWORD_MAX) return `Password maksimal ${PASSWORD_MAX} karakter`;
  for (const rule of PASSWORD_RULES) {
    if (!rule.pattern.test(password)) return rule.message;
  }
  return null;
}

/** Teks hint satu baris untuk field password di form. */
export const PASSWORD_HINT = `8–${PASSWORD_MAX} karakter: huruf besar, huruf kecil, angka, dan karakter spesial.`;

/** Pola NIS: hanya angka, 4–10 digit. Dipakai server (Zod) dan form klien. */
export const NIS_PATTERN = /^\d{4,10}$/;
export const NIS_MESSAGE = 'NIS harus berupa 4–10 digit angka';

/** Pola NIP/NIK staf: hanya angka, 8–18 digit (NIP 18 / NIK 16 masih muat). */
export const NIP_PATTERN = /^\d{8,18}$/;
export const NIP_MESSAGE = 'NIP/NIK harus berupa 8–18 digit angka';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Format email tidak valid')
  .max(255);

/** Terima ISO string maupun epoch ms dari klien web/mobile. */
export const dateTimeSchema = z.coerce.date({
  errorMap: () => ({ message: 'Format tanggal/waktu tidak valid' }),
});

export const exportFormatSchema = z.enum(['xlsx', 'csv']).default('xlsx');

/**
 * Agama resmi di Indonesia + aliran kepercayaan — nilai valid kolom
 * `siswa.agama` dan `quizzes.agama` (pembatasan peserta ujian per agama).
 * Disimpan sebagai VarChar tervalidasi Zod, bukan enum Prisma.
 */
export const agamaSchema = z.enum([
  'Islam',
  'Kristen',
  'Katolik',
  'Hindu',
  'Buddha',
  'Khonghucu',
  'Kepercayaan',
]);

export const AGAMA_VALUES = agamaSchema.options;

export type Agama = z.infer<typeof agamaSchema>;
