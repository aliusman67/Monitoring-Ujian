import { z } from 'zod';
import { idSchema, paginationSchema } from './common';

export const createAcademicYearSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^\d{4}\/\d{4}$/, 'Format tahun ajaran harus YYYY/YYYY, contoh 2025/2026'),
});

const classItemSchema = z.object({
  name: z.string().trim().min(1, 'Nama kelas wajib diisi').max(100),
  academicYearId: idSchema,
});

/** Terima satu kelas atau batch: `{ classes: [...] }`. */
export const createClassSchema = z.union([
  classItemSchema,
  z.object({ classes: z.array(classItemSchema).min(1).max(200) }),
]);

export const updateClassSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Tidak ada perubahan yang dikirim' });

export const listClassesSchema = paginationSchema.extend({
  academicYearId: idSchema.optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const enrollStudentsSchema = z.object({
  studentIds: z.array(idSchema).min(1, 'Pilih minimal satu siswa').max(200),
  /** Bila true, siswa dikeluarkan dari kelas lain di tahun ajaran yang sama. */
  replaceExisting: z.boolean().default(true),
});

export type CreateClassInput = z.infer<typeof createClassSchema>;
