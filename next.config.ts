import type { NextConfig } from 'next';

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Origin yang boleh memakai CORS. `*` hanya aman untuk development karena
 * browser menolak mengirim kredensial (cookie session) bersama wildcard -
 * dan justru itu yang membuat jalur cookie tidak bisa disalahgunakan lintas
 * origin. Di produksi, set CORS_ORIGIN ke domain frontend yang sebenarnya.
 */
const corsOrigin = process.env.CORS_ORIGIN ?? '*';

/** Header yang boleh dikirim klien lintas origin, termasuk jalur signature. */
const corsAllowHeaders = [
  'Content-Type',
  'Authorization',
  // Jalur web: double-submit CSRF.
  'x-csrf-token',
  // Jalur signature HMAC (src/lib/signature.ts).
  'x-signature',
  'x-signature-timestamp',
  'x-signature-nonce',
  'x-signature-key-id',
].join(', ');

/**
 * CSP produksi. Tidak dipasang di dev: HMR Turbopack membuka websocket &
 * sumber dinamis yang akan dipecah kebijakan ketat, dan dev hanya hidup di
 * mesin pengembang.
 *
 * Pelonggaran yang disengaja dan perlu disadari:
 *  - script-src 'unsafe-inline': wajib untuk hidrasi Next.js (inline
 *    bootstrap scripts) tanpa skema nonce; risiko XSS tambahan kecil karena
 *    output React di-escape dan tidak ada innerHTML di app.
 *  - https://unpkg.com pada script-src/style-src: swagger-ui untuk /docs
 *    (halaman khusus admin, src/app/docs/swagger-client.tsx). Menghapus ini
 *    berarti mem-vendor aset swagger ke /public — follow-up yang disarankan.
 *  - img-src data: blob:: avatar boleh data-URL; unduhan export lewat blob.
 * frame-ancestors 'none' sengaja diduplikasi dengan X-Frame-Options DENY
 * di bawah — XFO sekadar jaring browser lawas, keduanya konsisten.
 */
const cspProduction = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

if (isProduction && !process.env.CORS_ORIGIN) {
  // Bukan fatal: wildcard TIDAK bisa mencuri cookie jalur-web (browser
  // menolak kredensial lintas-origin + SameSite=lax). Tapi API publik lintas
  // origin tetap memakai Authorization JWT; kunci ke domain sendiri bila
  // tidak ada konsumen lain.
  console.warn(
    '[security] CORS_ORIGIN tidak diset — Access-Control-Allow-Origin: * di produksi. Set CORS_ORIGIN ke origin frontend Anda.',
  );
}

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  // Menyembunyikan header `x-powered-by` yang mengidentifikasi stack Next.js.
  poweredByHeader: false,
  // Paket native Prisma tidak boleh di-bundle oleh server build
  serverExternalPackages: ['@prisma/client', 'bcryptjs'],
  // Route yang membaca disk secara dinamis (mis. /api/uploads/[...path])
  // membuat tracer ikut menyalin isi repo ke .next/standalone. Riwayat git
  // tidak pernah dibutuhkan server.
  outputFileTracingExcludes: {
    '/**': ['./.git/**/*'],
  },
  async headers() {
    return [
      {
        // CORS dasar agar klien mobile / web terpisah dapat mengakses API
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: corsOrigin },
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,PATCH,DELETE,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: corsAllowHeaders },
          { key: 'Access-Control-Max-Age', value: '600' },
          // Cookie TIDAK diizinkan lewat CORS; auth lintas origin hanya lewat
          // header Authorization (JWT). Vary wajib agar cache memisahkan origin.
          { key: 'Vary', value: 'Origin' },
        ],
      },
      {
        // Header keamanan untuk SEMUA respons (halaman + API).
        source: '/:path*',
        headers: [
          // Jangan pernah render respons sebagai HTML/Script walau isinya teks.
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Tidak boleh di-frame (clickjacking terhadap halaman login/monitor).
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          // Fitur yang tidak dipakai aplikasi ini dimatikan di level browser.
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
          ...(isProduction
            ? [
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=31536000; includeSubDomains',
                },
                {
                  key: 'Content-Security-Policy',
                  value: cspProduction,
                },
              ]
            : []),
        ],
      },
      {
        // Halaman ujian siswa butuh kamera untuk pemeriksaan proctoring
        // mandiri; aturan ini menimpa Permissions-Policy global di atas.
        source: '/u/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
