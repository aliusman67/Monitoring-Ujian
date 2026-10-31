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

  // Sweep quiz kedaluwarsa: tutup otomatis quiz `ongoing` yang melewati
  // scheduledEndAt meski pengawas tidak menekan "akhiri". register() dipanggil
  // sekali per proses server (next start maupun standalone) — ini-satu-satunya
  // tempat timer boleh hidup; setInterval di modul lain akan ikut terbawa ke
  // build-time/page data collection.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { sweepExpiredQuizzes, SWEEP_INTERVAL_MS } = await import('./lib/services/quiz-autoclose');
    const timer = setInterval(() => {
      sweepExpiredQuizzes().catch((error) => console.error('[quiz-sweep] sapuan gagal:', (error as Error).message));
    }, SWEEP_INTERVAL_MS);
    // Jangan menahan proses exit (mis. saat graceful shutdown / migrate run).
    timer.unref?.();
  }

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
