import { Redis } from 'ioredis';
import { env } from './env';

/**
 * Koneksi Redis bersama (opsional).
 *
 * Redis dipakai untuk memindahkan state yang tadinya in-memory per proses ke
 * penyimpanan bersama sehingga API bisa dijalankan multi-instance dan beban
 * proses Node berkurang:
 *
 *   - pembatas laju (src/lib/rate-limit.ts)      -> INCR+PEXPIRE antar-instance
 *   - nonce anti-replay signature (signature.ts) -> SET NX PX
 *   - bus event SSE monitoring (event-bus.ts)    -> PUBLISH/SUBSCRIBE
 *
 * Prinsip desain: REDIS_URL KOSONG atau Redis MATI => setiap pemanggil jatuh
 * ke jalur in-memory yang lama. Tidak ada request yang gagal hanya karena
 * Redis tidak tersedia; kualitas proteksi memang menurun (hitungan per proses),
 * tetapi aplikasi tetap hidup.
 */

export const NODE_ID = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let mainClient: Redis | null = null;
let subscriberClient: Redis | null = null;

/** Client utama (perintah KV/pub). Null bila REDIS_URL tidak diset. */
export function getRedis(): Redis | null {
  if (!env.redisUrl) return null;
  if (!mainClient) {
    mainClient = new Redis(env.redisUrl, {
      // Gagal cepat alih-alih mengantre selamanya saat Redis turun:
      // pemanggil punya fallback in-memory dan tidak boleh menunggu.
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      connectTimeout: 5_000,
      retryStrategy: (times) => Math.min(times * 200, 2_000),
      lazyConnect: false,
    });
    mainClient.on('error', (error) => {
      // Jangan mengulang pesan yang sama tiap retry: cukup sesekali.
      console.warn('[redis] error:', (error as Error).message);
    });
  }
  return mainClient;
}

/**
 * Client khusus SUBSCRIBE. Koneksi Redis yang sedang subscribe tidak bisa
 * dipakai perintah biasa, jadi bus event memakai koneksi sendiri.
 */
export function getRedisSubscriber(): Redis | null {
  if (!env.redisUrl) return null;
  if (!subscriberClient) {
    subscriberClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      connectTimeout: 5_000,
      retryStrategy: (times) => Math.min(times * 200, 2_000),
    });
    // Setelah reconnect, Redis kehilangan subscription - ioredis mengurus
    // resubscribe otomatis; pesan yang hilang di sela itu diterima kembali
    // lewat polling /monitor oleh klien (fallback yang sudah terdokumentasi).
    subscriberClient.on('error', (error) => {
      console.warn('[redis-sub] error:', (error as Error).message);
    });
  }
  return subscriberClient;
}

/** Status untuk /api/health: siap dipakai (ready) atau tidak. */
export function redisReady(): boolean {
  return mainClient?.status === 'ready';
}

/** True hanya bila Redis dikonfigurasi (belum tentu terhubung). */
export function redisConfigured(): boolean {
  return Boolean(env.redisUrl);
}

/** Prefix kunci agar satu Redis bisa dipakai beberapa aplikasi tanpa tabrakan. */
export function key(...parts: string[]): string {
  return ['exam', ...parts].join(':');
}
