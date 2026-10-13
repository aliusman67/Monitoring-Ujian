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

/**
 * Password minimal 8 karakter dengan huruf dan angka. Sengaja tidak memaksa
 * simbol agar tetap praktis bagi siswa, tapi cukup menahan tebakan trivial.
 */
export const passwordSchema = z
  .string()
  .min(8, 'Password minimal 8 karakter')
  .max(72, 'Password maksimal 72 karakter')
  .regex(/[A-Za-z]/, 'Password harus memuat huruf')
  .regex(/[0-9]/, 'Password harus memuat angka');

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
