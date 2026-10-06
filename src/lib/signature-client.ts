/**
 * Pembangun tanda tangan request HMAC-SHA256 sisi KLIEN (WebCrypto).
 *
 * Format kanonik Identik dengan server (src/lib/signature.ts):
 *
 *   v1
 *   METHOD
 *   /path
 *   canonicalQuery        (key=value terurut naik, gabung '&')
 *   timestamp             (epoch ms)
 *   nonce                 (>=16 char)
 *   keyId
 *   sha256(body) hex      (sha256 string kosong bila tanpa body)
 *
 * Dipakai aplikasi web (bundle JS) dan dapat dipakai klien mobile berbasis JS
 * (Capacitor/React Native memiliki crypto.subtle). Untuk native Swift/Kotlin,
 * port fungsi ini - spec-nya stabil pada "v1".
 *
 * PERINGATAN: secret di dalam bundle browser pada dasarnya dapat diekstraksi
 * siapa pun yang membuka devtools. Signature pada klien browser memberi nilai
 * anti-replay dan anti-tamper dari MITM/proxy, BUKAN pertahanan terhadap pemilik
 * perangkat itu sendiri. Untuk anti-cheat serius, gunakan aplikasi mobile yang
 * menyimpan secret di Keychain/Keystore (mode SIGNATURE_ENFORCE=jwt membebaskan
 * jalur cookie web dari kewajiban ini).
 */

const textEncoder = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function canonicalQuery(url: URL): string {
  const pairs: string[] = [];
  url.searchParams.forEach((value, key) => {
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  });
  return pairs.sort().join('&');
}

export interface SignOptions {
  method: string;
  url: string;
  /** Body string (JSON) - kirim '' / undefined untuk request tanpa body. */
  body?: string;
  keyId?: string;
}

/** Bangun nilai header signature; gabungkan ke headers fetch Anda. */
export async function buildSignatureHeaders(
  secret: string,
  options: SignOptions,
): Promise<Record<string, string>> {
  const url = new URL(options.url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  const timestamp = String(Date.now());
  const nonce = base64urlRandom(18);
  const keyId = options.keyId ?? '';
  const bodyHash = await sha256Hex(textEncoder.encode(options.body ?? ''));

  const canonical = [
    'v1',
    options.method.toUpperCase(),
    url.pathname,
    canonicalQuery(url),
    timestamp,
    nonce,
    keyId,
    bodyHash,
  ].join('\n');

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret) as unknown as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(canonical) as unknown as ArrayBuffer);
  const signature = base64urlFromBytes(new Uint8Array(mac));

  return {
    'x-signature': signature,
    'x-signature-timestamp': timestamp,
    'x-signature-nonce': nonce,
    ...(keyId ? { 'x-signature-key-id': keyId } : {}),
  };
}

/** fetch yang otomatis menandatangani - bungkus request yang butuh signature. */
export async function signedFetch(
  secret: string,
  input: { method: string; url: string; body?: string; keyId?: string; headers?: Record<string, string> },
): Promise<Response> {
  const signatureHeaders = await buildSignatureHeaders(secret, input);
  return fetch(input.url, {
    method: input.method,
    headers: { ...input.headers, ...signatureHeaders },
    ...(input.body !== undefined ? { body: input.body } : {}),
  });
}

function base64urlRandom(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return base64urlFromBytes(buf);
}

function base64urlFromBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
