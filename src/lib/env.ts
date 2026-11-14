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

/** Cegah peringatan cookie insecure dicetak berkali-kali. */
let insecureCookieWarned = false;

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
  /**
   * Satu sesi aktif per siswa: sesi dianggap aktif bila ada aktivitas
   * (request terautentikasi / heartbeat) dalam jendela ini. Setelah lewat,
   * login dari perangkat lain diizinkan dan sesi lama dicabut.
   */
  get studentSessionIdleSeconds() {
    return int('STUDENT_SESSION_IDLE_SECONDS', 300, 30);
  },
  /**
   * Toleransi keluar aplikasi (ms): event APP_BACKGROUND dengan durationMs di
   * bawah nilai ini diabaikan server (tidak dicatat, tidak dihitung). PRD OQ-02.
   * 500 ms (keputusan 2026-10-29: di bawah 1 detik) — cukup untuk menyerap
   * noise transisi AppState/fokus jendela Android; klien mobile sudah mengirim
   * semua jeda ≥ 300 ms (MIN_REPORTED_GAP_MS).
   */
  get appExitToleranceMs() {
    return int('APP_EXIT_TOLERANCE_MS', 500, 0);
  },
  /**
   * Jendela deduplikasi pelanggaran (ms): event dengan typeCode sama dari
   * peserta yang sama di dalam jendela ini dianggap SATU kejadian fisik —
   * hanya yang pertama dicatat. Contoh: transisi split-screen Android
   * memicu onPause/onStop beruntun sehingga klien mengirim beberapa
   * APP_BACKGROUND (clientEventId berbeda) dalam sepersekian detik; tanpa
   * dedup satu aksi terhitung berkali-kali dan bisa auto-terminate siswa.
   * Dedup juga lintas-request CONCURRENT (kunci advisory per peserta).
   * 0 = fitur mati.
   */
  get violationDedupWindowMs() {
    return int('VIOLATION_DEDUP_WINDOW_MS', 10_000, 0);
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
   * Apakah cookie session & CSRF memakai atribut `Secure`.
   *
   * Default ikut lingkungan: produksi = true (kuk hanya lewat HTTPS).
   * Override eksplisit `COOKIE_SECURE=true|false`.
   *
   * MASALAH YANG DISELESAIKAN: stack produksi diakses lewat plain HTTP dari
   * IP LAN (`http://192.168.x.x:3000`) — browser MENOLAK menyimpan cookie
   * `Secure` di origin non-HTTPS, sehingga login "sukses" (200 + Set-Cookie)
   * tapi sesi tidak pernah tersimpan → portal melempar balik ke /login tanpa
   * habis. Lewat `http://localhost` masalah ini tersembunyi karena browser
   * memperlakukan localhost sebagai secure context — itulah sebabnya "via
   * localhost bisa, via IP looping".
   *
   * PILIHAN:
   *   1. Paling tepat — hentikan TLS di reverse proxy (nginx/Caddy/Traefik)
   *      di depan api, biarkan nilai default true.
   *   2. Jaringan tertutup sekolah / sesi audit sementara (Burp) — set
   *      `COOKIE_SECURE=false`; kembalikan true begitu selesai.
   */
  get cookieSecure(): boolean {
    const raw = process.env.COOKIE_SECURE?.trim().toLowerCase();
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') {
      if (this.isProduction && !insecureCookieWarned) {
        insecureCookieWarned = true;
        console.warn('[env] COOKIE_SECURE=false di production: cookie session/CSRF ikut terkirim lewat HTTP tanpa TLS. Hanya tepat untuk jaringan tertutup atau keperluan audit sementara.');
      }
      return false;
    }
    return this.isProduction;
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
  /** Batas stream SSE waiting room siswa per quiz per proses (default 3000). */
  get waitingRoomMaxStreamsPerQuiz(): number {
    const n = Number.parseInt(process.env.WAITING_ROOM_MAX_STREAMS_PER_QUIZ ?? '', 10);
    return Number.isInteger(n) && n > 0 ? n : 3000;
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
   * Batas keras ukuran file gambar yang di-unggah (byte), diperiksa dua lapis
   * (header content-length lalu byteLength nyata). Default 500 KB — optimasi
   * server: browser sudah resize ≤1600 px + kompres WebP iteratif hingga hasil
   * akhir di bawah plafon ini, jadi 500 KB tidak membatasi foto mentah guru
   * (sampai ±20 MB di klien), hanya hasil akhirnya.
   */
  get uploadMaxBytes() {
    return int('UPLOAD_MAX_BYTES', 500 * 1024);
  },
};
