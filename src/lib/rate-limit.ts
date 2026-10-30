import { ApiError } from './http';
import { getReadyRedis, key, warnRedisThrottled } from './redis';

/**
 * Pembatas laju untuk endpoint sensitif (login, lupa password, heartbeat,
 * perekaman pelanggaran, SSE, dsb).
 *
 * Dua backend di balik satu antarmuka:
 *   - Redis (bila REDIS_URL diset dan terjangkau): fixed-window counter lewat
 *     script Lua atomik - akurat lintas instance dan tidak memakan memori
 *     proses Node.
 *   - In-memory (default dev / Redis mati): perhitungan per proses; batas
 *     efektif melelonggar N× pada multi-instance, tetapi aplikasi tetap aman
 *     berjalan tanpa infrastruktur tambahan.
 *
 * Fallback terjadi saat Redis error, bukan hanya saat tidak dikonfigurasi -
 * Redis yang mati tidak boleh mematikan API.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const globalForLimiter = globalThis as unknown as { __rateBuckets?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (globalForLimiter.__rateBuckets ??= new Map());

let lastSweep = 0;

function sweep(now: number) {
  // Bersihkan entri kedaluwarsa paling sering 1x per menit agar map tidak tumbuh terus.
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [k, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(k);
  }
}

function enforce(count: number, retryAfterSeconds: number): void {
  if (count <= 0) return;
  throw new ApiError(
    'RATE_LIMITED',
    `Terlalu banyak percobaan. Coba lagi dalam ${Math.max(1, retryAfterSeconds)} detik`,
  );
}

function rateLimitMemory(bucketKey: string, limit: number, windowSeconds: number): void {
  const now = Date.now();
  sweep(now);

  const bucket = buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(bucketKey, { count: 1, resetAt: now + windowSeconds * 1000 });
    return;
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    enforce(bucket.count, Math.ceil((bucket.resetAt - now) / 1000));
  }
}

/**
 * INCR + (set TTL pada kenaikan pertama) + PTTL dalam satu script agar
 * window-nya atomik dan tidak ada balapan "kena limit sebelum expire ter-set".
 */
const FIXED_WINDOW_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {n, ttl}
`;

export async function rateLimit(bucketKey: string, limit: number, windowSeconds: number): Promise<void> {
  // getReadyRedis() null saat Redis belum/ tidak lagi terhubung (mis. restart):
  // langsung ke jalur memori tanpa exception "Stream isn't writeable" per request.
  const redis = getReadyRedis();
  if (redis) {
    try {
      const result = (await redis.eval(
        FIXED_WINDOW_SCRIPT,
        1,
        key('rl', bucketKey),
        String(windowSeconds * 1000),
      )) as [number, number];
      const [count, ttlMs] = Array.isArray(result) ? result : [1, windowSeconds * 1000];
      if (count > limit) {
        enforce(count, Math.ceil(ttlMs / 1000));
      }
      return;
    } catch (error) {
      // PENTING: `enforce()` di dalam try ikut ter-catch oleh blok ini.
      // ApiError RATE_LIMITED berarti LIMITNYA yang kelewat — bukan Redis
      // yang rusak. Tanpa rethrow ini, 429 dari jalur Redis "diam-diam
      // dihapus" lalu dihitung ulang dari nol di bucket memori per-proses,
      // sehingga pembatas laju praktis tidak pernah mengunci penyerang
      // (gejala teramati: 12 login salah beruntun per akun, tetap 401).
      if (error instanceof ApiError) throw error;
      // Redis sedang tidak sehat: catat (di-throttle, 1x/menit) lalu jatuh ke memori.
      warnRedisThrottled('[rate-limit] Redis gagal, fallback ke memori:', (error as Error).message);
    }
  }
  rateLimitMemory(bucketKey, limit, windowSeconds);
}

export async function resetRateLimit(bucketKey: string): Promise<void> {
  const redis = getReadyRedis();
  if (redis) {
    try {
      await redis.del(key('rl', bucketKey));
    } catch {
      /* best-effort; entri Redis kedaluwarsa sendiri */
    }
  }
  buckets.delete(bucketKey);
}

/**
 * Limit untuk bucket bersistem `...:ip:${ip}`.
 *
 * Saat IP TIDAK diketahui (API terpapar langsung tanpa proxy, atau
 * TRUST_PROXY=false), semua klien berbagi satu bucket `unknown`. Batas
 * per-IP yang ketat (mis. 20 login/5 mnt) berubah menjadi batas GLOBAL yang
 * mengunci seluruh sekolah pada login ke-21 — justru saat ujian dimulai.
 * Dalam kondisi itu bucket IP dilonggarkan menjadi ceiling banjir
 * (global-flood cap), sementara pembatas per-akun/per-email/per-peserta
 * (yang tidak bergantung IP) tetap akurat sebagai pertahanan stuffing.
 *
 * Perbaikan permanen: jalankan di belakang reverse proxy + TRUST_PROXY=true
 * agar IP riil setiap klien diketahui dan batas per-IP ketat berlaku lagi.
 */
export async function rateLimitIp(
  name: string,
  ip: string | undefined,
  perIpLimit: number,
  unknownIpCeiling: number,
  windowSeconds: number,
): Promise<void> {
  const limit = ip ? perIpLimit : unknownIpCeiling;
  await rateLimit(`${name}:${ip ?? 'unknown'}`, limit, windowSeconds);
}
