/**
 * Hook startup server (Next 15+ stabil; jalan di `next start` MAUPUN
 * `.next/standalone/server.js` — beda dengan next.config yang hasilnya
 * dibekukan saat build). Dipakai untuk sanity-check konfigurasi produksi
 * pada proses yang sebenarnya melayani trafik.
 */
export async function register(): Promise<void> {
  // Build-time page-data collection tidak butuh (dan tidak merefleksikan
  // runtime env) — lewati.
  if (process.env.NEXT_PHASE === 'phase-production-build') return;

  if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
    // Bukan fatal: wildcard TIDAK bisa mencuri cookie jalur-web (browser
    // menolak kredensial lintas-origin + SameSite=lax); API lintas-origin
    // tetap butuh Authorization JWT. setup.sh normal sudah men-set
    // CORS_ORIGIN=$APP_URL di .env.production — peringatan ini menandai
    // runtime yang dijalankan TANPA env itu (mis. `docker run` manual).
    console.warn(
      '[security] CORS_ORIGIN tidak diset — Access-Control-Allow-Origin: * di produksi. Set CORS_ORIGIN ke origin frontend Anda.',
    );
  }
}
