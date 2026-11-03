# Postur Keamanan API Monitoring Ujian

Dokumen ini merangkum arsitektur keamanan, temuan audit source code beserta
perbaikannya, dan checklist konfigurasi produksi.

## 1. Arsitektur keamanan saat ini

### Auth dua jalur (`src/lib/auth.ts`)
- **Jalur web (cookie):** session opaque (`exam_session`, httpOnly, SameSite=Lax,
  Secure di produksi) dengan state di tabel `sessions` → bisa dicabut seketika.
  Token disimpan sebagai hash SHA-256 (lookup index unik). Idle timeout + TTL.
  Semua request non-GET wajib `x-csrf-token` (double-submit; token CSRF disimpan
  ter-hash, dipasangkan per session).
- **Jalur mobile/API (JWT):** access token HS256 TTL 30 menit (`iss`/`aud`/`typ`
  diikat, verifikasi via `jose` — algoritma tidak bisa dinegosiasikan), refresh
  token 30 hari dengan **rotasi atomik + deteksi reuse** (token lama dipakai
  ulang ⇒ seluruh sesi JWT user dicabut). Status aktif user tetap dicek ke DB
  per request (cache 30 dtk — lihat `docs/PERFORMANCE.md`), sehingga token curian
  mati saat akun dinonaktifkan.

### Integritas request — HMAC signature (`src/lib/signature.ts`)
Lapisan di atas auth untuk 10 endpoint krusial (join, answers, violations,
heartbeat, submit siswa; publish, start, end, kick guru). Spec lengkap +
contoh klien (`signature-client.ts`) ada di `docs/API.md` § Tanda tangan request.
Menolak: payload/path/query yang diubah setelah signing (tamper), kirim ulang
request identik (replay, via nonce Redis/memori), request basi (skew jam >5 mnt),
body > `SIGNATURE_MAX_BODY_BYTES`. Perbandingan HMAC memakai `timingSafeEqual`.

### Validasi & batas input
- Semua body/query lewat skema Zod (whitelist field; `.strict` implisit di
  bentuk respons — tidak ada mass-assignment: field update di-map satu per satu).
- ID path divalidasi UUID sebelum Prisma (`assertUuid`) → 404 rapi, bukan 500.
- Body JSON dibatasi 1 MB (`PAYLOAD_TOO_LARGE`); `violation.metadata` ≤20 kunci/2 KB
  primitif saja; `screenshotUrl` wajib http/https; batch ≤50/200 item; upload gambar
  soal ≤500 KB (`UPLOAD_MAX_BYTES`, magic-bytes sniff, SVG ditolak), import xlsx ≤5 MB
  & ≤5.000 baris; `page` ≤10.000, `perPage` ≤100; `sortBy` allowlist per endpoint.
- Jam perangkat siswa tidak dipercaya: `detectedAt` dipangkas ke jendela sesi
  (masa depan → now, sebelum mulai → awal sesi); deadline & auto-submit dihitung
  dari jam server.

### Data & kredensial
- Password: bcrypt cost 12 (seed konsisten). Email tak dikenal tetap dijalankan
  lewat bcrypt dummy-hash → tanpa side-channel waktu (user enumeration).
- Semua token (session/refresh/reset/CSRF): 256+ bit acak, disimpan sebagai hash
  SHA-256; nilai mentah hanya lewat transpor.
- Import: password plaintext **diraedaksi** sebelum disimpan ke `ImportJob.errors`
  atau respons; `defaultPassword` lewat field multipart (bukan URL/log).
- Reset/ganti password & import-password & nonaktif user ⇒ pencabutan session +
  refresh token (kecuali kredensial aktif pada change-password).
- Export CSV: sel berawalan `= + - @` diberi prefix `'` (formula injection guard);
  upload Excel dibatasi ekspansinya (`sheetRows`) → zip bomb netral; format berkas
  dideteksi dari magic bytes.
- `passwordHash` tidak pernah ikut di select respons mana pun (dijaga per query).
- **Tidak ada jalur membaca password siapa pun**, termasuk admin: yang tersimpan
  hanya hash bcrypt satu arah. Kebutuhan operasional "admin perlu tahu password
  user" dilayani `POST /api/users/{id}/temporary-password` — password BARU
  dibuat, plaintext-nya dikirim satu kali pada respons itu saja, `mustChangePw`
  dipaksa, seluruh sesi lama dicabut, dan kejadian diaudit
  (`user.temporary_password`, rate limit 5/15 menit per admin).

### Transport & infra
- Header keamanan global: `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy` ketat, HSTS produksi,
  `poweredByHeader: false`.
- CORS: allowlist via `CORS_ORIGIN`; tanpa wildcard-credentials (cookie tidak
  pernah bisa dipakai lintas origin — jalur mobile murni Bearer). Header CSRF &
  signature terdaftar di `Allow-Headers`.
- Rate limiting berjenjang (IP + akun + peserta + guru) — lihat tabel di
  `docs/API.md`. `TRUST_PROXY=false` bila API terpapar langsung (anti-spoof XFF).
- `/api/health` publik tetapi hanya status; detail error Prisma tidak pernah
  sampai ke klien (handler memetakan kodeknown → pesan generik; stack hanya di log).
- Dokumentasi API TIDAK publik: halaman `/docs` (guard server component) dan
  `GET /api/docs/openapi.json` (`requireAdmin`) hanya untuk role admin —
  permukaan endpoint/skema tidak lagi gratis untuk penyerang anonim.
- Mode debug (`DEBUG_MODE`) menyalakan logging Prisma longgar & pencetakan
  tautan reset ke log; di `NODE_ENV=production` dipaksa mati oleh `src/lib/env.ts`
  apa pun isi env (image produksi juga menyetel `DEBUG_MODE=false`).

### Audit trail
`audit_logs` mencatat aksi sensitif (login/gagal login, logout, reset, buat/ubah/
nonaktif user, import, create/publish/start/end/cancel quiz, kick,
auto-disqualify, export) beserta actor, entity, IP. Pencatatan fire-and-forget:
kegagalan log tidak membatalkan operasi bisnis.

## 2. Temuan audit source code → perbaikan

Audit penuh (baca seluruh route + lib + review paralel 30+ endpoint). Yang
ditemukan dan sudah diperbaiki di working tree:

| Sev | Temuan | Perbaikan |
|---|---|---|
| Kritis | `GET /api/quizzes?createdById=` menimpa scope guru → guru lain baca quiz + **joinCode** siapa pun | Filter guru dipaksakan, query hanya berlaku untuk ADMIN (`quizzes/route.ts`) |
| Kritis | Siswa yang submit awal menerima kunci jawaban + pembahasan saat quiz masih `ONGOING` (bisa disebar ke yang belum selesai) | Gerbang ketiga: `review` hanya keluar bila quiz `COMPLETED`/jadwal lewat (`student/.../result`) |
| Tinggi | SSE stream: interval + listener bocor permanen saat enqueue gagal; tak ada kap koneksi | Cleanup idempoten selalu melepas sumber daya; subscribe sebelum frame pertama; kap 12 stream/quiz + limiter 10/user/5mnt |
| Tinggi | CSV export: formula injection dari `textAnswer`/nama siswa → eksekusi saat guru membuka Excel | Guard prefix `'` di jalur CSV (`spreadsheet.ts`) |
| Tinggi | `X-Forwarded-For` dipercaya buta → limiter login/join di-bypass pakai header palsu | Toggle `TRUST_PROXY`; hop terakhir yang dipakai; dokumentasi produksi |
| Tinggi | Password plaintext tertinggal permanen di `ImportJob.errors` + respons import | `redactRowData()` sebelum persist/return |
| Sedang | `defaultPassword` import lewat query string (masuk access log) | Pindah ke field multipart + validasi `passwordSchema` |
| Sedang | Zip bomb: xlsx 5 MB bisa mengembang ke jutaan baris sebelum cek `MAX_ROWS` | `sheetRows` cap saat parse + deteksi format dari magic bytes |
| Sedang | `violation.metadata` tak terbatas → vektor stored-XSS di panel guru + pertumbuhan JSONB | Maksimal 20 kunci, primitif, ≤2 KB; `screenshotUrl` http/https saja |
| Sedang | Kick/discq/auto-submit menerbitkan event & audit meski transisi kalah balapan dengan submit | `finalizeParticipant()` mengembalikan apakah transisi terjadi; event/audit hanya bila `true` |
| Sedang | Autosave bisa menyusup setelah skor terkunci (read-check-write terpisah) | Guard `updateMany` kondisional (status IN_PROGRESS, quiz ONGOING) di transaksi yang sama; jalur submit tetap boleh jawaban telat |
| Sedang | Tak ada rate limit: refresh, reset-password, answers, heartbeat, monitor, export, SSE, participant-detail, questions, result | Ditambahkan semua (tabel di `docs/API.md`) |
| Sedang | Timing login: email tak terdaftar dijawab tanpa bcrypt → enumerasi via durasi | Dummy-hash compare selalu jalan (login & token) |
| Sedang | Tak ada header keamanan; CORS tidak mengizinkan `x-csrf-token` (jalur web beda-origin mati) | Set lengkap + `poweredByHeader off` + allow-headers diperbaiki |
| Rendah | ID non-UUID → error 500 (noise log, DoS murah); `page` tak berbatas → OFFSET astronomis; `updated_at` quiz menerima kelas tidak aktif/nonaktif; NIS bisa dipasang ke guru | `assertUuid` 20+ titik; `page` ≤10.000; validasi kelas + aktif di PATCH; konsistensi NIS/NIP per role di PATCH user |
| Rendah | Bcrypt cost 10; refresh/reuse tak dilimiter; reset token bisa ditebak-brutef tanpa batas | Cost 12 (runtime & seed); limiter berjenjang |
| Rendah | Repo: tanpa `.gitignore` (risiko `.env` ter-commit), tanpa `.dockerignore` (secret masuk image), `.env.example` tidak ada padahal README/compose merujuknya, `migration_lock.toml` hilang (⚠ `prisma migrate deploy` gagal total) | Keempat file dibuat |

Temuan yang **diterima sebagai batasan desain** (didokumentasikan, bukan bug):
deteksi pelanggaran tetap di sisi klien → indikator, bukan bukti (README #5);
secret signature di klien browser dapat diekstraksi (pakai mode `jwt` + mobile);
access JWT tak bisa dicabut sebelum TTL (TTL 30 menit + rotasi refresh);
PII user terlihat oleh semua guru pada `GET /api/users` (kebutuhan operasional
 sekolah — bila perlu dipersempit, scoping per kelas yang diampu adalah
pekerjaan tersendiri).

## 3. Verifikasi yang sudah dijalankan

- `npx tsc --noEmit` — bersih. `npm run build` — sukses.
- `npx tsx scripts/verify-signature.ts` — **9/9**: request sah lolos; body
  yang diubah setelah signing ditolak; nonce sama (replay) ditolak; timestamp
  basi ditolak; tanpa header pada mode wajib ditolak; secret salah ditolak;
  jalur cookie dibebaskan pada mode `jwt`; Bearer tanpa signature ditolak.
- `docker build --target production` — sukses (perbaikan `public/` +
  `mkdir -p public` di Dockerfile).
- **Belum:** smoke test runtime penuh (`./scripts/smoke-test.sh`) terhadap
  stack hidup + Redis nyata — jalankan `docker compose up -d` sebagai bukti
  terakhir sebelum produksi.

## 4. Checklist produksi (ringkas)

```
[ ] Pakai .env.production (bukan .env dev) + `--env-file .env.production` saat menjalankan compose prod
[ ] DEBUG_MODE=false — kode tetap memaksa mati di NODE_ENV=production, tapi jangan diandalkan
[ ] /docs & /api/docs/openapi.json khusus admin (sudah di-enforce kode — verifikasi akun uji)
[ ] Ganti JWT_ACCESS_SECRET / JWT_REFRESH_SECRET / API_SIGNATURE_SECRET (openssl rand -base64 48)
[ ] Ganti password seed; jangan jalankan seed di produksi
[ ] CORS_ORIGIN = domain frontend sebenarnya (jangan *)
[ ] TRUST_PROXY=false bila tanpa reverse proxy; true + proxy menimpa header bila di belakang nginx/LB
[ ] SIGNATURE_ENFORCE=warn dulu (amati log), lalu jwt/all untuk klien mobile
[ ] REDIS_URL diset bila multi-instance (rate limit/nonce/event konsisten)
[ ] HTTPS end-to-end (cookie & HSTS sudah Secure saat NODE_ENV=production; TANPA TLS, login via http://<ip-LAN> looping karena browser menolak cookie Secure — lihat README §D; COOKIE_SECURE=false hanya untuk jaringan tertutup/audit sementara)
[ ] Setelah audit Burp via COOKIE_SECURE=false, kembalikan ke true dan rebuild/restart stack
[ ] SMTP untuk tautan reset password (jangan biarkan development logging)
[ ] Log server dirotasi & diakses terbatas (unhandled error memuat detail internal)
[ ] docker compose -f docker-compose.prod.yml (node server.js, bukan npm run dev)
[ ] ./scripts/smoke-test.sh + load test k6/Locust sebelum hari ujian
```

## 5. Index file keamanan

| Berkas | Peran |
|---|---|
| `src/lib/auth.ts` | Resolver dua jalur + guard role + ownership |
| `src/lib/session.ts` | Session cookie, CSRF double-submit, idle timeout, revoke |
| `src/lib/jwt.ts` | Sign/verify access & refresh (jose, HS256, iss/aud/typ) |
| `src/lib/crypto.ts` | bcrypt cost 12 + dummy hash, token CSPRNG, hash SHA-256, join code |
| `src/lib/signature.ts` | Verifikasi HMAC server + anti-replay (mode off/warn/jwt/all) |
| `src/lib/signature-client.ts` | Helper WebCrypto untuk klien (browser/mobile JS) |
| `src/lib/rate-limit.ts` | Limiter Redis-Lua dengan fallback memori |
| `src/lib/http.ts` | Selubung respons, `handle()`, `assertUuid`, batas body, `clientIp` |
| `src/lib/services/spreadsheet.ts` | Batas import, sniffing format, redaksi, formula guard |
| `scripts/verify-signature.ts` | Test logika signature tanpa DB |
