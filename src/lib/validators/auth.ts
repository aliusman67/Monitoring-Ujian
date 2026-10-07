import { z } from 'zod';
import { passwordSchema } from './common';

/**
 * Login menerima username ATAU NIP guru. Email belum dipakai sebagai
 * identitas login (kebutuhannya belum ada saat ini).
 */
export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username atau NIP wajib diisi').max(255),
  password: z.string().min(1, 'Password wajib diisi'),
  /** Khusus klien mobile: mengikat refresh token ke perangkat. */
  deviceId: z.string().trim().max(255).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token wajib diisi'),
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, 'Username atau NIP wajib diisi').max(255),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token reset wajib diisi'),
  newPassword: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Password saat ini wajib diisi'),
  newPassword: passwordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
