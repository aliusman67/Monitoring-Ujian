import { z } from 'zod';
import { emailSchema, idSchema, passwordSchema, paginationSchema } from './common';
import { RoleName } from '../roles';

export const roleSchema = z.enum([RoleName.ADMIN, RoleName.TEACHER, RoleName.STUDENT]);

/** Agama siswa (data sensitif; lihat catatan di model Siswa). */
export const agamaSchema = z.enum(['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Khonghucu', 'Kepercayaan']);

const baseUserFields = {
  name: z.string().trim().min(3, 'Nama minimal 3 karakter').max(150),
  username: z.string().trim().min(3).max(100).optional(),
  email: emailSchema.optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  gender: z.enum(['L', 'P']).optional().nullable(),
  avatarUrl: z.string().url('URL avatar tidak valid').max(500).optional().nullable(),
  password: passwordSchema,
};

/**
 * Form create berbeda per role:
 *   - siswa wajib NIS dan boleh langsung ditempatkan ke kelas
 *   - admin / guru wajib NIP
 * Username default = nis/nip bila tidak diisi.
 */
export const createUserSchema = z
  .object({
    ...baseUserFields,
    role: roleSchema,
    nis: z.string().trim().min(3, 'NIS minimal 3 karakter').max(50).optional(),
    nip: z.string().trim().min(3, 'NIP minimal 3 karakter').max(50).optional(),
    classId: idSchema.optional(),
    agama: agamaSchema.optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.role === RoleName.STUDENT && !data.nis) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nis'], message: 'NIS wajib untuk siswa' });
    }
    if (data.role !== RoleName.STUDENT && !data.nip) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nip'], message: 'NIP wajib untuk guru/admin' });
    }
    if (data.role !== RoleName.STUDENT && data.classId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['classId'], message: 'Kelas hanya berlaku untuk siswa' });
    }
    if (data.role !== RoleName.STUDENT && data.agama) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['agama'], message: 'Agama hanya berlaku untuk siswa' });
    }
  });

/** Role tidak dapat diubah lewat edit: pindah role berarti buat akun baru. */
export const updateUserSchema = z
  .object({
    name: z.string().trim().min(3).max(150).optional(),
    username: z.string().trim().min(3).max(100).optional(),
    email: emailSchema.nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    gender: z.enum(['L', 'P']).nullable().optional(),
    avatarUrl: z.string().url().max(500).nullable().optional(),
    nis: z.string().trim().min(3).max(50).optional(),
    nip: z.string().trim().min(3).max(50).optional(),
    classId: idSchema.nullable().optional(),
    /** Hanya berlaku untuk akun siswa (diabaikan untuk role lain). */
    agama: agamaSchema.nullable().optional(),
    status: z.enum(['active', 'inactive']).optional(),
    password: passwordSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Tidak ada perubahan yang dikirim',
  });

export const listUsersSchema = paginationSchema.extend({
  role: roleSchema.optional(),
  classId: idSchema.optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const importUsersQuerySchema = z.object({
  role: roleSchema,
  /** Bila true, baris dengan NIS/NIP yang sudah ada akan diperbarui. */
  upsert: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

/** Validasi field `defaultPassword` dari multipart form-data. */
export const importDefaultPasswordFieldSchema = passwordSchema;

export const userTemplateQuerySchema = z.object({
  role: roleSchema.default(RoleName.STUDENT),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersSchema>;
