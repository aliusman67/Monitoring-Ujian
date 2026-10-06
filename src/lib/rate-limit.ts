import { ApiError } from './http';

/**
 * Pembatas laju sederhana berbasis memori untuk endpoint sensitif
 * (login, lupa password, perekaman pelanggaran).
 *
 * BATASAN: hitungannya per proses. Untuk deployment multi-instance,
 * pindahkan ke Redis dengan antarmuka yang sama.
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
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function rateLimit(key: string, limit: number, windowSeconds: number): void {
  const now = Date.now();
  sweep(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return;
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    throw new ApiError('RATE_LIMITED', `Terlalu banyak percobaan. Coba lagi dalam ${retryAfter} detik`);
  }
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
