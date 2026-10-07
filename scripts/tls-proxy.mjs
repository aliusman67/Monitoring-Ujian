#!/usr/bin/env node
/**
 * tls-proxy.mjs — reverse proxy TLS mini TANPA dependency untuk HOST (bukan
 * container): https://<ip-mesin>:3443  ->  http://127.0.0.1:3000.
 *
 * Kenapa ada: stack produksi menyetel cookie `Secure`, sehingga browser
 * menolak sesi di http://<ip>:3000 (login looping). Untuk audit Burp terhadap
 * perilaku produksi, akses lewat HTTPS lokal ini: browser -> Burp (8080) ->
 * https://<ip>:3443 -> api. Burp me-MITM TLS dengan CA-nya sendiri — install
 * CA Burp ke browser (Proxy > Options > Export / visit http://burp/cert).
 *
 * Sertifikat: self-signed dibangkitkan sekali (openssl) ke scripts/.tls/.
 * Browser TIDAK perlu mempercayainya — yang dipercaya cukup CA Burp.
 *
 * Pemakaian:
 *   node scripts/tls-proxy.mjs                 # 3443 -> 3000
 *   node scripts/tls-proxy.mjs --from 3443 --to 127.0.0.1:3000
 *   node scripts/tls-proxy.mjs --regen        # pakat cert baru
 *
 * Catatan SSE: streaming (monitor/stream) diteruskan apa adanya via pipe —
 * di Burp matikan intercept agar koneksi panjang tidak menggantung.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

const args = process.argv.slice(2);
const getFlag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const LISTEN_PORT = Number(getFlag('from', process.env.TLS_PROXY_PORT ?? '3443'));
const TARGET = getFlag('to', process.env.TLS_PROXY_TARGET ?? '127.0.0.1:3000');
const REGEN = args.includes('--regen');

const [targetHost, targetPortRaw] = TARGET.split(':');
const TARGET_PORT = Number(targetPortRaw ?? 80);
if (!Number.isInteger(TARGET_PORT) || TARGET_PORT <= 0) {
  console.error(`Target tidak valid: ${TARGET}`);
  process.exit(1);
}

const tlsDir = path.join(import.meta.dirname, '.tls');
const keyPath = path.join(tlsDir, 'dev-key.pem');
const certPath = path.join(tlsDir, 'dev-cert.pem');

function ensureCert() {
  if (REGEN || !existsSync(certPath) || !existsSync(keyPath)) {
    mkdirSync(tlsDir, { recursive: true });
    console.log('[tls-proxy] membangkitkan sertifikat self-signed (openssl)...');
    execFileSync(
      'openssl',
      [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', keyPath, '-out', certPath,
        '-days', '365',
        '-subj', '/CN=exam-monitoring-audit',
        '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:0.0.0.0',
      ],
      { stdio: 'inherit' },
    );
  }
}

ensureCert();

const server = https.createServer(
  {
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  },
  (req, res) => {
    const upstream = http.request(
      {
        host: targetHost,
        port: TARGET_PORT,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `${targetHost}:${TARGET_PORT}`, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host ?? '' },
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', (error) => {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: { code: 'INTERNAL_ERROR', message: `upstream gagal: ${error.message}` } }));
    });
    req.pipe(upstream);
  },
);

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log(`[tls-proxy] https://0.0.0.0:${LISTEN_PORT}  ->  http://${targetHost}:${TARGET_PORT}`);
  console.log('[tls-proxy] audit Burp: browser pakai proxy Burp, buka https://<ip-mesin>:' + LISTEN_PORT);
  console.log('[tls-proxy] Ctrl+C untuk berhenti.');
});
server.on('error', (error) => {
  console.error(`[tls-proxy] gagal listen :${LISTEN_PORT}: ${error.message}`);
  process.exit(1);
});
