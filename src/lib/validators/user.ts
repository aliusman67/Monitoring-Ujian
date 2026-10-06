import { Role } from '@prisma/client';
import { z } from 'zod';
import { emailSchema, passwordSchema, paginationSchema, uuidSchema } from './common';

const baseUserFields = {
  email: emailSchema,
  fullName: z.string().trim().min(3, 'Nama minimal 3 karakter').max(150),
  phone: z.string().trim().max(30).optional().nullable(),
  gender: z.enum(['L', 'P']).optional().nullable(),
  avatarUrl: z.string().url('URL avatar tidak valid').max(500).optional().nullable(),
};

/**
 * Form create berbeda per role:
 *   - STUDENT wajib NIS dan boleh langsung ditempatkan ke kelas
 *   - ADMIN / TEACHER wajib NIP
 * Discriminated union memastikan field yang salah role ditolak di layer validasi.
 */
export const createUserSchema = z.discriminatedUnion('role', [
  z.object({
    ...baseUserFields,
    role: z.literal(Role.STUDENT),
    nis: z.string().trim().min(3, 'NIS minimal 3 karakter').max(30),
    classroomId: uuidSchema.optional(),
    password: passwordSchema.optional(),
  }),
  z.object({
    ...baseUserFields,
    role: z.literal(Role.TEACHER),
    nip: z.string().trim().min(3, 'NIP minimal 3 karakter').max(30),
    password: passwordSchema.optional(),
  }),
  z.object({
    ...baseUserFields,
    role: z.literal(Role.ADMIN),
    nip: z.string().trim().min(3, 'NIP minimal 3 karakter').max(30),
    password: passwordSchema.optional(),
  }),
]);

/** Role tidak dapat diubah lewat edit: pindah role berarti buat akun baru. */
export const updateUserSchema = z
  .object({
    email: emailSchema.optional(),
    fullName: z.string().trim().min(3).max(150).optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    gender: z.enum(['L', 'P']).nullable().optional(),
    avatarUrl: z.string().url().max(500).nullable().optional(),
    nis: z.string().trim().min(3).max(30).nullable().optional(),
    nip: z.string().trim().min(3).max(30).nullable().optional(),
    classroomId: uuidSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    password: passwordSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Tidak ada perubahan yang dikirim',
  });

export const listUsersSchema = paginationSchema.extend({
  role: z.nativeEnum(Role).optional(),
  classroomId: uuidSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const importUsersQuerySchema = z.object({
  role: z.nativeEnum(Role),
  /**
   * NB: `defaultPassword` TIDAK LAGI diterima lewat query string - kredensial
   * di URL tersimpan di access log proxy/server. Field ini sekarang bagian
   * dari body multipart (lihat route import).
   */
  /** Bila true, baris dengan email/NIS yang sudah ada akan diperbarui. */
  upsert: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

/** Validasi field `defaultPassword` dari multipart form-data. */
export const importDefaultPasswordFieldSchema = passwordSchema;

export const userTemplateQuerySchema = z.object({
  role: z.nativeEnum(Role).default(Role.STUDENT),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersSchema>;
