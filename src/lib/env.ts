/**
 * Pembacaan environment variable terpusat + validasi minimal.
 * Dipanggil lazy agar `next build` tidak gagal saat env belum lengkap.
 */

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Environment variable ${name} belum diset`);
  return value;
}

/** Nilai integer dengan batas bawah inklusif; nilai di bawah `min` dianggap salah konfigurasi. */
function int(name: string, fallback: number, min = 1): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

/** Cegah peringatan "DEBUG_MODE diabaikan" dicetak berkali-kali. */
let productionDebugWarned = false;

export type SignatureEnforceMode = 'off' | 'warn' | 'jwt' | 'all';

const SIGNATURE_MODES: SignatureEnforceMode[] = ['off', 'warn', 'jwt', 'all'];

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
  /**
   * Mode debug (logging Prisma longgar, tautan reset dicetak ke log, dsb.).
   * Diatur lewat `DEBUG_MODE=true|false`; default ikut lingkungan (nyala di
   * development, mati di production).
   *
   * KEYWORD: di NODE_ENV=production debug SELALU mati - `DEBUG_MODE=true`
   * diabaikan (dengan peringatan sekali) supaya stack produksi tidak pernah
   * membocorkan token/SQL ke log walau env salah diisi.
   */
  get debug(): boolean {
    if (this.isProduction) {
      if (process.env.DEBUG_MODE === 'true' && !productionDebugWarned) {
        productionDebugWarned = true;
        console.warn('[env] DEBUG_MODE=true diabaikan karena NODE_ENV=production - debug dipaksa mati');
      }
      return false;
    }
    return process.env.DEBUG_MODE !== 'false';
  },
  /**
   * URL Redis, mis. `redis://redis:6379` (compose) atau
   * `rediss://user:pass@host:6379` (provider cloud). Kosong = seluruh state
   * (rate limit, nonce replay, bus event) tetap in-memory per proses - cukup
   * untuk satu instance, tidak akurat di multi-instance.
   */
  get redisUrl(): string | undefined {
    const raw = process.env.REDIS_URL?.trim();
    return raw && raw.length > 0 ? raw : undefined;
  },
  /**
   * Bila false, header `x-forwarded-for`/`x-real-ip` diabaikan sehingga
   * pembatasan laju per-IP tidak bisa dilewati dengan memalsukan header.
   * Set true HANYA bila API berada di belakang reverse proxy yang menyetel
   * header tersebut (nginx, Traefik, load balancer cloud).
   */
  get trustProxy() {
    return process.env.TRUST_PROXY !== 'false';
  },

  // ---------------------------------------------------------------------------
  // Tanda tangan request HMAC (lihat src/lib/signature.ts)
  // ---------------------------------------------------------------------------

  /** Mode penegakan: off | warn | jwt | all. Default off agar dev tidak terganggu. */
  get signatureEnforce(): SignatureEnforceMode {
    const raw = process.env.SIGNATURE_ENFORCE ?? 'off';
    return SIGNATURE_MODES.includes(raw as SignatureEnforceMode)
      ? (raw as SignatureEnforceMode)
      : 'off';
  },
  /** Secret HMAC bersama. Dibuat dengan `openssl rand -base64 48`. */
  get signatureSecret() {
    return required('API_SIGNATURE_SECRET');
  },
  /** Toleransi jam klien-vs-server untuk mencegah replay. */
  get signatureMaxSkewSeconds() {
    return int('SIGNATURE_MAX_SKEW_SECONDS', 300);
  },
  /** Batas ukuran body request yang ditandatangani (byte). */
  get signatureMaxBodyBytes() {
    return int('SIGNATURE_MAX_BODY_BYTES', 512 * 1024);
  },

  // ---------------------------------------------------------------------------
  // Upload gambar (src/lib/uploads.ts)
  // ---------------------------------------------------------------------------

  /**
   * Batas keras ukuran file gambar yang di-unggah (byte), periksa SETELAH
   * body terbaca. Browser sudah mengompres di sisi klien, jadi 5 MB adalah
   * plafon longgar untuk file yang lolos kompresi. Default 5 MB.
   */
  get uploadMaxBytes() {
    return int('UPLOAD_MAX_BYTES', 5 * 1024 * 1024);
  },
};
