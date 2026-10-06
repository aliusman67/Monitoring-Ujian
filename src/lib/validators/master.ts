import { z } from 'zod';
import { paginationSchema, uuidSchema } from './common';

export const createClassroomSchema = z.object({
  name: z.string().trim().min(1, 'Nama kelas wajib diisi').max(50),
  gradeLevel: z.coerce.number().int().min(1).max(12),
  academicYear: z
    .string()
    .trim()
    .regex(/^\d{4}\/\d{4}$/, 'Format tahun ajaran harus YYYY/YYYY, contoh 2025/2026'),
  homeroomId: uuidSchema.nullable().optional(),
});

export const updateClassroomSchema = createClassroomSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const listClassroomsSchema = paginationSchema.extend({
  gradeLevel: z.coerce.number().int().min(1).max(12).optional(),
  academicYear: z.string().trim().max(20).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const enrollStudentsSchema = z.object({
  studentIds: z.array(uuidSchema).min(1, 'Pilih minimal satu siswa').max(200),
  /** Bila true, siswa dikeluarkan dari kelas lain di tahun ajaran yang sama. */
  replaceExisting: z.boolean().default(true),
});

export const createSubjectSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(20),
  name: z.string().trim().min(2).max(100),
});

export const updateSubjectSchema = createSubjectSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const listSubjectsSchema = paginationSchema.extend({
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
