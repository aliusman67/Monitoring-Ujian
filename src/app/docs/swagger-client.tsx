'use client';

/**
 * Renderer Swagger UI (bagian client dari /docs).
 *
 * Aset di-serve dari CDN (tanpa dependency npm baru) dan membaca spesifikasi
 * dari /api/docs/openapi.json (sumber: src/lib/openapi.ts) — endpoint itu
 * sendiri kini membutuhkan session cookie admin, dan request ini dikirim
 * same-origin sehingga cookie otomatis ikut.
 *
 * Guard role terjadi di `page.tsx` (server component) — komponen ini HANYA
 * boleh dirender setelah sesi terverifikasi sebagai admin.
 *
 * Tips pengujian lewat UI:
 *  - Jalur API/mobile: klik Authorize, tempel accessToken dari
 *    POST /api/auth/token.
 *  - Jalur cookie web: 'Try it out' tidak membawa header x-csrf-token;
 *    gunakan curl/README untuk request non-GET jalur session.
 *  - Endpoint bersignature: isi API_SIGNATURE_SECRET server + mode
 *    SIGNATURE_ENFORCE, lalu tanda tangani via helper klien
 *    (src/lib/signature-client.ts) atau scripts/verify-signature.ts.
 */

import { useEffect } from 'react';

const SWAGGER_VERSION = '5.17.14';
const CSS_HREF = `https://unpkg.com/swagger-ui-dist@${SWAGGER_VERSION}/swagger-ui.css`;
const JS_SRC = `https://unpkg.com/swagger-ui-dist@${SWAGGER_VERSION}/swagger-ui-bundle.js`;

export default function SwaggerClient() {
  useEffect(() => {
    if (document.getElementById('swagger-ui-css')) return init();

    const link = document.createElement('link');
    link.id = 'swagger-ui-css';
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    document.head.appendChild(link);

    const script = document.createElement('script');
    script.src = JS_SRC;
    script.onload = init;
    document.head.appendChild(script);

    function init() {
      const W = window as unknown as { SwaggerUIBundle?: (config: Record<string, unknown>) => void };
      if (!W.SwaggerUIBundle || typeof document === 'undefined') return;
      W.SwaggerUIBundle({
        url: '/api/docs/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        tryItOutEnabled: true,
        persistAuthorization: true,
        displayRequestDuration: true,
        filter: true,
        tagsSorter: 'alpha',
        operationsSorter: 'method',
      });
    }
  }, []);

  return (
    <main style={{ margin: 0 }}>
      <div id="swagger-ui" />
      <noscript>Dokumentasi interaktif membutuhkan JavaScript. Spesifikasi mentah: /api/docs/openapi.json</noscript>
    </main>
  );
}
