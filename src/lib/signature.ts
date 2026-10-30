import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env';
import { ApiError } from './http';
import { getReadyRedis, key as redisKey, warnRedisThrottled } from './redis';
import type { AuthContext } from './auth';

/**
 * Tanda tangan request HMAC-SHA256.
 *
 * Tujuan: memastikan request yang sampai ke server identik dengan yang dibuat
 * klien - tidak diubah di tengah jalan (proxy jahat, tools intercept, script),
 * dan tidak dapat diulang (replay). Ini lapisan DI ATAS auth: token JWT menjawab
 * "siapa kamu", signature menjawab "payload ini benar-benar keluar utuh dari
 * klien yang sah, baru, dan tidak pernah dikirim sebelumnya".
 *
 * Skema (versi "v1"). String kanonik adalah gabungan baris berikut, dipisah
 * `\n` (LF), lalu di-HMAC dengan API_SIGNATURE_SECRET:
 *
 *   v1
 *   METHOD              (huruf besar)
 *   /path               (pathname URL, tanpa query)
 *   canonicalQuery      (pasangan key=value terurut naik, gabung '&'; kosong bila tanpa query)
 *   timestamp           (epoch milidetik, string)
 *   nonce               (>=16 karakter acak, unik per request)
 *   keyId               (label perangkat, boleh string kosong)
 *   bodySha256          (hex SHA-256 dari byte body mentah; hex dari sha256("") bila tanpa body)
 *
 * Header yang dikirim klien:
 *   x-signature:           base64url(HMAC-SHA256(secret, canonical))
 *   x-signature-timestamp: "1730000000000"
 *   x-signature-nonce:     "bJ4s…random…"
 *   x-signature-key-id:    "android-123"        (opsional)
 *
 * Mode penegakan (env SIGNATURE_ENFORCE):
 *   off  - tidak memeriksa apa pun (default development)
 *   warn - header opsional; kalau ada dan salah, dicatat ke log tanpa menolak
 *   jwt  - wajib untuk jalur Bearer/JWT (mobile/API); jalur cookie web dibebaskan
 *   all  - wajib untuk semua request pada endpoint yang dipasangi pemeriksaan
 *
 * CATATAN DEPLOYMENT: penyimpanan nonce anti-replay memakai Redis
 * (`SET NX PX`) bila `REDIS_URL` diset sehingga akurat lintas instance;
 * tanpa Redis state-nya in-memory per proses (sama seperti rate-limit.ts)
 * dan replay masih tertahan selama mendarat di proses yang sama.
 */

const HEADER_SIGNATURE = 'x-signature';
const HEADER_TIMESTAMP = 'x-signature-timestamp';
const HEADER_NONCE = 'x-signature-nonce';
const HEADER_KEY_ID = 'x-signature-key-id';

const MIN_NONCE_LENGTH = 16;
const MAX_NONCE_LENGTH = 128;

// ---------------------------------------------------------------------------
// String kanonik & HMAC
// ---------------------------------------------------------------------------

function canonicalQuery(url: URL): string {
  const pairs: string[] = [];
  for (const [key, value] of url.searchParams.entries()) {
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return pairs.sort().join('&');
}

export interface CanonicalParts {
  method: string;
  url: URL;
  timestamp: string;
  nonce: string;
  keyId: string;
  bodySha256Hex: string;
}

export function buildCanonicalString(parts: CanonicalParts): string {
  return [
    'v1',
    parts.method.toUpperCase(),
    parts.url.pathname,
    canonicalQuery(parts.url),
    parts.timestamp,
    parts.nonce,
    parts.keyId,
    parts.bodySha256Hex,
  ].join('\n');
}

export function hmacSha256Base64url(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

function sha256Hex(bytes: Uint8Array | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// ---------------------------------------------------------------------------
// Anti-replay: simpan nonce yang sudah dipakai selama window + margin
// ---------------------------------------------------------------------------

interface NonceEntry {
  /** Kapan nonce boleh dilupakan (setelah signature-nya tak bisa lagi valid). */
  expiresAt: number;
}

const globalForNonces = globalThis as unknown as { __seenNonces?: Map<string, NonceEntry> };
const seenNonces: Map<string, NonceEntry> = (globalForNonces.__seenNonces ??= new Map());

let lastNonceSweep = 0;

function sweepNonces(now: number) {
  if (now - lastNonceSweep < 60_000) return;
  lastNonceSweep = now;
  for (const [key, entry] of seenNonces) {
    if (entry.expiresAt <= now) seenNonces.delete(key);
  }
  // Pengaman kedua: bila traffic anomali, buang entri tertua sampai kembali
  // di bawah batas agar memori tidak tumbuh tanpa batas.
  if (seenNonces.size > 200_000) {
    const keys = [...seenNonces.keys()].slice(0, seenNonces.size - 150_000);
    for (const key of keys) seenNonces.delete(key);
  }
}

/**
 * Claim sebuah nonce. true = baru (boleh lanjut), false = replay.
 *
 * Dengan Redis (REDIS_URL diset) klaim bersifat lintas-instance lewat
 * `SET NX PX` atomik - kunci karena satu nonce yang sama bisa mendarat di
 * instance lain lewat load balancer. Tanpa Redis (atau Redis mati), klaim
 * hanya efektif di dalam proses ini - sama seperti perilaku lama, dan
 * window replay-nya kecil.
 */
async function claimNonce(scope: string, nonce: string, ttlMs: number): Promise<boolean> {
  // Null saat koneksi belum siap (mis. Redis restart) -> langsung jalur memori,
  // tanpa exception "Stream isn't writeable" per request bertanda tangan.
  const redis = getReadyRedis();
  if (redis) {
    try {
      const reply = await redis.set(redisKey('nonce', scope, nonce), '1', 'PX', ttlMs, 'NX');
      if (reply === 'OK') return true;
      if (reply === null) return false; // sudah pernah dipakai
      // Reply tak terduga: jatuh ke memori, jangan tolak request sah.
    } catch (error) {
      warnRedisThrottled('[signature] Redis gagal untuk nonce, fallback memori:', (error as Error).message);
    }
  }

  const now = Date.now();
  sweepNonces(now);
  const localKey = `${scope}:${nonce}`;
  const existing = seenNonces.get(localKey);
  if (existing && existing.expiresAt > now) return false; // replay!
  seenNonces.set(localKey, { expiresAt: now + ttlMs });
  return true;
}

// ---------------------------------------------------------------------------
// Verifikasi
// ---------------------------------------------------------------------------

function invalid(message: string, reject: boolean): void {
  if (reject) throw ApiError.signatureInvalid(message);
  console.warn(`[signature] ${message}`);
}

/**
 * Periksa tanda tangan pada request. Panggil SETELAH auth (butuh tahu strategi
 * auth) dan SEBELUM body di-parse - fungsi ini meng-clone request untuk
 * membaca byte body tanpa menghabiskan stream.
 */
export async function assertSignedRequest(request: Request, auth: AuthContext): Promise<void> {
  const mode = env.signatureEnforce;
  if (mode === 'off') return;

  const mustHaveSignature =
    mode === 'all' || (mode === 'jwt' && auth.strategy === 'jwt');

  const signature = request.headers.get(HEADER_SIGNATURE);
  const timestamp = request.headers.get(HEADER_TIMESTAMP);
  const nonce = request.headers.get(HEADER_NONCE);
  const keyId = request.headers.get(HEADER_KEY_ID) ?? '';

  if (!signature || !timestamp || !nonce) {
    if (mode === 'warn') {
      // Warn mode membebaskan request tanpa tanda tangan, tapi TETAP memverifikasi
      // yang ada supaya kerusakan/replay terdeteksi sejak dini.
      if (!signature) return;
      invalid('Request bertanda tangan dikirim dalam mode warn tapi header tidak lengkap', false);
      return;
    }
    if (!mustHaveSignature) return;
    throw ApiError.signatureInvalid(
      'Endpoint ini mewajibkan tanda tangan request. Sertakan header x-signature, x-signature-timestamp, dan x-signature-nonce',
    );
  }

  // --- bentuk header dasar -------------------------------------------------
  if (!/^\d{13}$/.test(timestamp)) {
    invalid('x-signature-timestamp harus epoch milidetik (13 digit)', mustHaveSignature);
    if (!mustHaveSignature) return;
    return;
  }
  if (nonce.length < MIN_NONCE_LENGTH || nonce.length > MAX_NONCE_LENGTH || !/^[\w-]+$/.test(nonce)) {
    invalid(`x-signature-nonce harus ${MIN_NONCE_LENGTH}-${MAX_NONCE_LENGTH} karakter [A-Za-z0-9_-]`, mustHaveSignature);
    return;
  }
  if (keyId.length > 128) {
    invalid('x-signature-key-id maksimal 128 karakter', mustHaveSignature);
    return;
  }

  // --- window waktu --------------------------------------------------------
  const skewMs = env.signatureMaxSkewSeconds * 1000;
  const ts = Number.parseInt(timestamp, 10);
  const drift = Math.abs(Date.now() - ts);
  if (drift > skewMs) {
    invalid(
      `Tanda tangan kedaluwarsa: selisih jam klien-server ${Math.round(drift / 1000)} detik (maks ${env.signatureMaxSkewSeconds}). Sinkronkan jam perangkat`,
      mustHaveSignature,
    );
    return;
  }

  // --- ukuran body ---------------------------------------------------------
  const bodyBytes = Buffer.from(await request.clone().arrayBuffer());
  if (bodyBytes.length > env.signatureMaxBodyBytes) {
    invalid(
      `Body ${bodyBytes.length} byte melebihi batas request bertanda tangan (${env.signatureMaxBodyBytes})`,
      mustHaveSignature,
    );
    return;
  }

  // --- HMAC ----------------------------------------------------------------
  const secret = env.signatureSecret; // melempar bila API_SIGNATURE_SECRET belum diset
  const canonical = buildCanonicalString({
    method: request.method,
    url: new URL(request.url),
    timestamp,
    nonce,
    keyId,
    bodySha256Hex: sha256Hex(bodyBytes),
  });
  const expected = hmacSha256Base64url(secret, canonical);

  const providedBuf = Buffer.from(signature.slice(0, 128));
  const expectedBuf = Buffer.from(expected);
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    invalid(
      'Tanda tangan tidak cocok - body/path/query/header diubah setelah ditandatangani, atau secret salah',
      mustHaveSignature,
    );
    return;
  }

  // --- replay --------------------------------------------------------------
  const scope = keyId || String(auth.user.id);
  if (!(await claimNonce(scope, nonce, skewMs * 2 + 60_000))) {
    invalid('Nonce sudah pernah dipakai - request ini replay', mustHaveSignature);
    return;
  }
}

/**
 * Bangun header tanda tangan sisi SERVER (untuk tooling, test, dan sebagai
 * referensi implementasi klien). Klien web memakai versi WebCrypto di
 * `src/lib/signature-client.ts`; format kanoniknya identik.
 */
export function signRequestParts(parts: {
  secret: string;
  method: string;
  url: URL;
  bodyBytes: Uint8Array;
  timestamp?: string;
  nonce?: string;
  keyId?: string;
}): Record<string, string> {
  const timestamp = parts.timestamp ?? String(Date.now());
  const nonce = parts.nonce ?? randomBytes(18).toString('base64url');
  const keyId = parts.keyId ?? '';

  const canonical = buildCanonicalString({
    method: parts.method,
    url: parts.url,
    timestamp,
    nonce,
    keyId,
    bodySha256Hex: sha256Hex(Buffer.from(parts.bodyBytes)),
  });

  return {
    [HEADER_SIGNATURE]: hmacSha256Base64url(parts.secret, canonical),
    [HEADER_TIMESTAMP]: timestamp,
    [HEADER_NONCE]: nonce,
    ...(keyId ? { [HEADER_KEY_ID]: keyId } : {}),
  };
}
