/**
 * Pembacaan environment variable terpusat + validasi minimal.
 * Dipanggil lazy agar `next build` tidak gagal saat env belum lengkap.
 */

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Environment variable ${name} belum diset`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const env = {
  get accessSecret() {
    return required('JWT_ACCESS_SECRET');
  },
  get refreshSecret() {
    return required('JWT_REFRESH_SECRET');
  },
  get accessTtlMinutes() {
    return int('ACCESS_TOKEN_TTL_MINUTES', 30);
  },
  get refreshTtlDays() {
    return int('REFRESH_TOKEN_TTL_DAYS', 30);
  },
  get sessionTtlHours() {
    return int('SESSION_TTL_HOURS', 12);
  },
  get sessionIdleTimeoutMinutes() {
    return int('SESSION_IDLE_TIMEOUT_MINUTES', 120);
  },
  get passwordResetTtlMinutes() {
    return int('PASSWORD_RESET_TTL_MINUTES', 60);
  },
  get appUrl() {
    return process.env.APP_URL ?? 'http://localhost:3000';
  },
  get isProduction() {
    return process.env.NODE_ENV === 'production';
  },
};
