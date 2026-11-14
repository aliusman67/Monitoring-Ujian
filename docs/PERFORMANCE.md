# Kapasitas & Performa — Ujian 1231 Siswa Serentak

Model beban, titik panas yang ditemukan, mitigasi yang sudah diimplementasikan,
dan panduan operasional hari ujian.

## 1. Model beban (1231 peserta, 1 sesi)

| Alur klien | Frekuensi per siswa | Agregat @1231 |
|---|---|---|
| Heartbeat | tiap 15 dtk | ~82 req/s |
| Autosave jawaban | per perubahan jawaban | burst, di bawah heartbeat |
| Violations (batch) | sesekali | dibatasi 120/mnt/peserta |
| GET questions | 1× saat Start / reconnect | thundering herd ±1231 dalam ~30 dtk |
| Submit | 1× menjelang deadline | burst terbesar |

Ditambah sisi guru: live monitoring (SSE ideal; polling fallback) dan tab
results/export.

## 2. Titik panas yang ditemukan → mitigasi

| # | Titik panas (sebelum) | Mitigasi (sesudah) | Status |
|---|---|---|---|
| 1 | Auth JWT = 1 query `users` per request (~100 q/s hanya untuk heartbeat) | Cache profil Bearer in-process: TTL 30 dtk (+ negatif 10 dtk, cap 20rb), `invalidateUserCache()` dipanggil PATCH/DELETE user. Trade-off: nonaktif-akun di jalur JWT telambat ≤30 dtk; jalur cookie tetap cek DB tiap request | ✅ |
| 2 | Heartbeat 4 query + tulis `lastSeenAt` tiap request | Select sempit + tulis `lastSeenAt` di-throttle >20 dtk (gap < ambang stale monitor 45 dtk, tampilan guru tidak berubah) | ✅ |
| 3 | `autoSubmitExpired` di GET /monitor memproses peserta expired **sekuensial** (±5 query × N; 1231 expired = hang bermenit) | Batch: 1 `findMany` (cap 5.000) → 1 `updateMany` atomik → recompute skor per-chunk 50 (2 query agregat) → publish event; lock in-flight agar refresh multi-guru tidak mengulang sweep | ✅ |
| 4 | GET questions: join berat `quizQuestion→question→options` × 1231 saat Start | `quiz-payload.ts`: cache payload per quiz TTL 60 dtk, invalidasi eksplisit di PUT questions & PATCH quiz (`body.questions`). Cache hanya field yang terlihat siswa (tanpa `isCorrect`/`answerKey`/`explanation`); `savedAnswer` tetap diambil per-peserta dari DB | ✅ |
| 5 | `recomputeScore` tiap autosave | Dibatasi 1×/12 dtk per peserta; submit/finalize tetap recompute definitif | ✅ |
| 6 | Endpoint berat tanpa batas | Rate limit: monitor 120/mnt/guru, SSE 10/5mnt/user + maks 12 stream aktif per quiz, export 20/user/15mnt, answers 30/mnt/peserta, heartbeat 30/mnt/peserta | ✅ |
| 7 | Pool koneksi default | `connection_limit=30`, `pool_timeout=10s`; Postgres `max_connections=300`, `idle_in_transaction_session_timeout=30s` | ✅ |
| 8 | `npm run dev` di production | `docker-compose.prod.yml` terpisah: image standalone `node server.js`, service `migrate` one-shot, healthcheck `/api/health` | ✅ |

## 3. Estimasi dampak

Steady-state @1231 siswa: auth ±100 q/s → ±0 (cache); tulis heartbeat ±82/s →
±40/s; burst Start: 1231 join berat → 1 query per 60 dtk per quiz; refresh
monitor saat deadline serentak: dari hitungan menit → ±1–2 dtk.

Sisa beban (autosave upsert + violations) sudah terindex PK/unique dan
ber-batas laju. **Satu instance Node 4 vCPU cukup untuk 1231 siswa.**

## 4. Multi-instance & Redis

Redis (opsional, `REDIS_URL` — otomatis fallback ke memori bila tidak diset/mati):
- rate limiter: Lua `INCR+PEXPIRE+PTTL` atomik, akurat lintas replika
- nonce anti-replay signature: `SET NX PX` — replay tidak lolos via instance lain
- event bus SSE: `PUBLISH/SUBSCRIBE` per quiz dengan dedup `NODE_ID`
  (dispatch lokal tetap berjalan, nol latensi untuk listener satu proses)

Aturan scaling:
- `connection_limit × jumlah-replika-api < max_connections` Postgres
- Replika kedua: `docker compose -f docker-compose.prod.yml up -d --scale api=2`
  (**wajib** Redis aktif — limiter/nonce/event tidak boleh terpecah per proses)
- Kontainer SSE memegang interval/listener per proses; kap 12 stream/quiz
  sengaja per-proses (kapasitas koneksi = properti proses)

## 5. Runbook hari ujian

1. **Sebelum**: `docker compose -f docker-compose.prod.yml up -d`, jalankan
   `./scripts/smoke-test.sh`, verifikasi `/api/health` → `database: "up"`.
2. **Sebelum (uji beban nyata)** — belum ada di repo, jalankan manual:
   k6/Locust simulasi 1231 heartbeat + autosave serentak selama 60 menit.
3. **Saat**: arahkan guru ke SSE (`/monitor/stream`), bukan polling;
   `SIGNATURE_ENFORCE=jwt` untuk klien mobile; `TRUST_PROXY=true` hanya bila
   di belakang reverse proxy.
4. **Reconnect storm** (Wi-Fi putus serentak): limiter SSE dan nonce tahan
   lintas-instance berkat Redis; EventSource auto-reconnect terlindungi kap
   12 stream/quiz + 10 koneksi baru/user/5mnt.
5. **Sesudah**: export hasil per quiz; `POST /api/quizzes/{id}/end` menutup
   sesi dan mengunci nilai.

## 6. Rujukan

- Integritas request (HMAC signature): `docs/API.md` § Tanda tangan request;
  verifikasi logika: `npx tsx scripts/verify-signature.ts`
- Postur keamanan & hasil audit: `docs/SECURITY.md`
- Skema: `prisma/schema.prisma` (sumber kebenaran; narasi relasi di `docs/ERD.md`)

## Waiting Room realtime (SSE)

Polling 5 detik pada ruang tunggu diganti SSE. Sebelumnya 1.000 siswa ≈ 400 req/dtk
(`/student/quizzes` + `/waiting-room`) dan 200 req/dtk × 1.000 baris dibaca.

- Siswa: `GET /api/student/participants/{id}/waiting-room/stream` — event `snapshot`
  (quiz + counts + preview peserta yang sudah join, ±250 B), `reconnect`, komentar keep-alive 20 dtk.
- Guru: `GET /api/quizzes/{id}/waiting-room/stream` — `snapshot` penuh saat connect/reconnect,
  lalu `delta` (`counts` + `upserts` per id).
- Polling fallback siswa: `GET .../waiting-room?summary=1` (cache 2 dtk, single-flight).
  Endpoint lama tanpa parameter tidak berubah.
- Hub `src/lib/services/waiting-room-hub.ts`: satu listener event-bus + satu snapshot ter-cache
  per quiz per proses; recompute di-debounce ±0,8 dtk; reconcile 30 dtk menutup pesan Pub/Sub
  yang hilang. Stream maksimum 15 menit (+jitter) agar auth diperbarui; 1 stream per peserta.
- Konfigurasi production: `REDIS_URL` wajib bila >1 instance; `WAITING_ROOM_MAX_STREAMS_PER_QUIZ`
  (default 3000/proses; lewat batas klien jatuh ke polling); nginx `worker_connections` ≥ 4096
  (tiap stream memakai 2 koneksi) dan `ulimit -n` yang cukup. `proxy_buffering off` dan
  `proxy_read_timeout 3600s` sudah ada di `deploy/nginx-0xnote.conf`.
- Catatan: APK lama masih memakai polling berat sampai diperbarui.
