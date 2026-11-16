import { z } from 'zod';
import {
  agamaSchema,
  emailSchema,
  idSchema,
  NIP_MESSAGE,
  NIP_PATTERN,
  NIS_MESSAGE,
  NIS_PATTERN,
  passwordSchema,
  paginationSchema,
} from './common';
import { RoleName } from '../roles';

/** Re-export agar importer lama `validators/user` tetap berfungsi. */
export { agamaSchema, AGAMA_VALUES } from './common';

export const roleSchema = z.enum([RoleName.ADMIN, RoleName.TEACHER, RoleName.STUDENT]);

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
 * Form create berbeda per role (identifier DIPISAHKAN, tidak bisa tertukar):
 *   - siswa  : wajib NIS (angka 4–10 digit); mengirim nip → ditolak
 *   - admin / guru : wajib NIP (angka 8–18 digit); mengirim nis → ditolak
 * Username default = nis/nip bila tidak diisi.
 */
export const createUserSchema = z
  .object({
    ...baseUserFields,
    role: roleSchema,
    /** NIS siswa: hanya angka, 4–10 digit (lihat NIS_PATTERN). */
    nis: z.string().trim().regex(NIS_PATTERN, NIS_MESSAGE).optional(),
    /** NIP/NIK staf: hanya angka, 8–18 digit (lihat NIP_PATTERN). */
    nip: z.string().trim().regex(NIP_PATTERN, NIP_MESSAGE).optional(),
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
    // Pemisahan identifier per role — field milik role lain tidak diterima.
    if (data.role === RoleName.STUDENT && data.nip) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nip'], message: 'NIP hanya berlaku untuk guru/admin' });
    }
    if (data.role !== RoleName.STUDENT && data.nis) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nis'], message: 'NIS hanya berlaku untuk siswa' });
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
    nis: z.string().trim().regex(NIS_PATTERN, NIS_MESSAGE).optional(),
    nip: z.string().trim().regex(NIP_PATTERN, NIP_MESSAGE).optional(),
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

/** Filter unduhan /api/users/export — mengikuti filter daftar, tanpa paginasi. */
export const exportUsersSchema = z.object({
  role: roleSchema.optional(),
  classId: idSchema.optional(),
  status: z.enum(['active', 'inactive']).optional(),
  search: z.string().trim().max(120).optional(),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type ExportUsersInput = z.infer<typeof exportUsersSchema>;

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersSchema>;
