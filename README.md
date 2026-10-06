# Exam Monitoring API

Backend API untuk aplikasi web dan mobile monitoring ujian sekolah. Dibangun dengan Next.js 15 (App Router), Prisma, dan PostgreSQL.

## Ringkasan teknis

| Komponen | Pilihan |
|---|---|
| Runtime | Next.js 15 App Router, Route Handlers |
| Basis data | PostgreSQL 16 |
| ORM | Prisma 6 |
| Auth web | Session cookie `httpOnly` + CSRF double-submit |
| Auth API/mobile | JWT access token + refresh token dengan rotasi |
| Integritas request | Tanda tangan HMAC-SHA256 + anti-replay (opsional, `SIGNATURE_ENFORCE`) |
| Validasi | Zod |
| Realtime | Server-Sent Events, dengan fallback polling |
| Import/export | CSV (PapaParse) dan Excel (SheetJS) |

## Menjalankan dengan Docker

Prasyarat: Docker Desktop (atau Colima/OrbStack) terpasang dan berjalan.

```bash
cp .env.example .env     # sesuaikan bila perlu
docker compose up -d --build
```

Perintah di atas menjalankan PostgreSQL, menerapkan migrasi, mengisi data seed, lalu menyalakan API di `http://localhost:3000`.

```bash
curl http://localhost:3000/api/health
```

Perintah lain yang sering dipakai:

```bash
docker compose logs -f api              # ikuti log API
docker compose exec api npx prisma studio --port 5555   # jelajahi data
docker compose --profile tools up -d adminer            # UI database di :8080
docker compose down                     # hentikan
docker compose down -v                  # hentikan dan hapus data database
```

## Menjalankan tanpa Docker

Butuh Node.js 20+ dan PostgreSQL yang sudah berjalan.

```bash
npm install
cp .env.example .env     # arahkan DATABASE_URL ke PostgreSQL Anda
npx prisma migrate deploy
npm run db:seed
npm run dev
```

## Akun hasil seed

| Role | Email | Password |
|---|---|---|
| Admin | `admin@smpn5.sch.id` | `Admin#12345` |
| Guru | `budi.guru@smpn5.sch.id` | `Guru#12345` |
| Siswa | `siswa20251000@smpn5.sch.id` | `Siswa#12345` |

Ganti kredensial ini sebelum dipakai di lingkungan nyata.

## Dua jalur autentikasi

Backend melayani dua jenis klien, masing-masing dengan mekanisme yang sesuai.

### Jalur 1 — session cookie (aplikasi web)

Dipakai dashboard admin dan guru. Status session disimpan di tabel `sessions`, sehingga akses dapat dicabut seketika saat pengguna dinonaktifkan.

```bash
# login
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@smpn5.sch.id","password":"Admin#12345"}'
```

Respons memuat `session.csrfToken`. Setiap request yang mengubah data wajib mengirim token itu kembali:

```bash
curl -b cookies.txt -X POST http://localhost:3000/api/quizzes \
  -H 'Content-Type: application/json' \
  -H 'x-csrf-token: <csrfToken>' \
  -d '{ ... }'
```

Request GET tidak memerlukan header CSRF.

### Jalur 2 — JWT Bearer (aplikasi mobile dan integrasi API)

```bash
curl -X POST http://localhost:3000/api/auth/token \
  -H 'Content-Type: application/json' \
  -d '{"email":"siswa20251000@smpn5.sch.id","password":"Siswa#12345","deviceId":"android-123"}'
```

Respons berisi `tokens.accessToken` (umur 30 menit) dan `tokens.refreshToken` (umur 30 hari).

```bash
curl http://localhost:3000/api/auth/me -H 'Authorization: Bearer <accessToken>'
```

Saat access token kedaluwarsa, tukar lewat `POST /api/auth/refresh`. Refresh token dirotasi setiap kali dipakai; token lama yang dipakai ulang dianggap indikasi pencurian dan seluruh token milik pengguna itu langsung dicabut.

Kedua jalur dilayani oleh resolver yang sama (`src/lib/auth.ts`), jadi setiap endpoint menerima keduanya. Header `Authorization` diperiksa lebih dulu.

### Lapisan tambahan — tanda tangan request (HMAC)

Endpoint pengerjaan ujian dan lifecycle quiz dapat mewajibkan tanda tangan
HMAC-SHA256 per request (`x-signature`, `x-signature-timestamp`,
`x-signature-nonce`) sehingga payload yang diubah di tengah jalan (tamper) atau
request yang dikirim ulang (replay) ditolak server. Format kanonik, mode
penegakan (`SIGNATURE_ENFORCE=off|warn|jwt|all`), dan contoh klien ada di
`docs/API.md` bagian **Tanda tangan request**; verifikasi logikanya:
`npx tsx scripts/verify-signature.ts`.

## Bentuk respons

Sukses:

```json
{ "success": true, "data": { }, "meta": { "page": 1, "perPage": 20, "total": 57, "totalPages": 3 } }
```

Gagal:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Data yang dikirim tidak valid", "details": { "email": "Format email tidak valid" } } }
```

Kode error: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `SIGNATURE_INVALID` (401), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500).

## Verifikasi

Setelah container berjalan, jalankan smoke test untuk memastikan alur utama bekerja. Skrip ini menguji kedua jalur auth lalu satu siklus quiz penuh: buat → publish → siswa bergabung → start → jawab → pelanggaran → monitoring → akhiri → hasil → export.

```bash
brew install jq          # bila belum ada
./scripts/smoke-test.sh
```

Terlepas dari container, logika tanda tangan HMAC dapat diverifikasi langsung:

```bash
npx tsx scripts/verify-signature.ts   # 9 kasus: sah, tamper, replay, kedaluwarsa, mode
```

## Dokumentasi lain

- **Dokumentasi interaktif**: `http://localhost:3000/docs` (Swagger UI — coba endpoint langsung dari browser; Authorize dengan access token dari `/api/auth/token`)
- **Spesifikasi OpenAPI 3.0**: `GET /api/docs/openapi.json` (source: `src/lib/openapi.ts`; bisa diimpor ke Postman/Insomnia atau dipakai untuk codegen)
- `docs/API.md` — daftar endpoint + lampiran detail request/response per endpoint
- `docs/SECURITY.md` — postur keamanan, hasil audit & perbaikan, checklist produksi
- `docs/PERFORMANCE.md` — kapasitas 1231 siswa, titik panas & mitigasi, runbook hari ujian
- `docs/ERD.md` — diagram relasi dan alasan di balik keputusan desain basis data
- `prisma/schema.prisma` — sumber kebenaran skema

## Ujian skala besar (1000+ siswa serentak)

Kapasitas teruji desain: ±1200-1500 siswa online bersamaan dengan heartbeat
15 detik di atas Postgres + Redis dalam Docker yang sama (VM 4 vCPU / 8 GB).
Titik panas dan mitigasinya di kode:

| Titik panas (1231 siswa) | Sebelum | Sekarang |
|---|---|---|
| Autentikasi Bearer per request | 1 query `users` per heartbeat/autosave (±80-100 q/s sia-sia) | cache profil in-process TTL 30 dtk (`src/lib/auth.ts`), invalidasi seketika saat admin mengubah akun |
| Heartbeat | join berat + tulis `lastSeenAt` tiap 15 dtk | select sempit + tulis di-throttle >20 dtk; ambang stale monitor (45 dtk) tidak berubah |
| GET soal saat guru tekan Start | 1231 join `quizQuestion→question→options` serentak (thundering herd) | payload per-quiz di-cache 60 dtk (`src/lib/services/quiz-payload.ts`) - 1 query DB per jendela; susunan terkunci selama quiz ONGOING sehingga cache aman |
| Deadline serentak + guru refresh monitor | `autoSubmitExpired` loop per peserta ±5 query/peserta -> satu GET /monitor bisa menggantung bermenit | satu `updateMany` atomik + recompute skor per batch (2 query agregat + update PK chunk 50) + lock in-flight anti sweep ganda |
| Pool koneksi | default Prisma ±11 | `connection_limit=30&pool_timeout=10000` (dev & prod compose, `.env.example`); Postgres `max_connections` 300-400 |

Yang harus dilakukan operator saat hari ujian:

1. **Jangan `npm run dev`.** Itu mode development (compile per request). Untuk
   load nyata pakai stack produksi:

   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.prod.yml run --rm migrate   # sekali per release
   ```

2. **Set `REDIS_URL`** (sudah default di kedua compose) - limiter, nonce
   signature, dan fan-out SSE berbagi lintas proses dan mengurangi beban Node.
3. **Skala** hanya bila perlu: `up -d --scale api=2` (WAJIB Redis aktif; jaga
   `connection_limit x replika < max_connections`).
4. Pantau `GET /api/health`. Bila siswa mulai lambat, cek urutan ini:
   `docker stats` (CPU api) → `SELECT count(*) FROM pg_stat_activity;` (pool
   habis?) → tabel monitor (SSE bekerja? bila Wi-Fi sekolah tidak stabil,
   fallback polling 10 dtk masih muat: 1231/10 = ±123 rps GET ringan).
5. Heartbeat & autosave client sudah di-rate-limit longgar (30/menit) - jangan
   diperketat saat ujian, melainkan longgarkan lewat konstanta di route.

## Catatan sebelum produksi

Beberapa hal sengaja disederhanakan untuk kebutuhan pengembangan dan perlu diganti sebelum dipakai di sekolah:

1. **Pengiriman email reset password belum ada.** Tautan reset dicetak ke log server. Integrasikan layanan SMTP/transaksional di `src/app/api/auth/forgot-password/route.ts`.
2. **State bersama sudah punya backend Redis (opsional).** Rate limiter (`src/lib/rate-limit.ts`), nonce anti-replay signature (`src/lib/signature.ts`), dan bus event SSE (`src/lib/services/event-bus.ts`) otomatis memakai Redis bila `REDIS_URL` diset — `docker compose up` sudah menyertakannya. Tanpa `REDIS_URL` (atau saat Redis mati) semuanya jatuh ke in-memory per proses: akurat untuk satu instance, melonggar/melewatkan event di multi-instance. Untuk API lebih dari satu replika, set `REDIS_URL` dan pastikan semua replika berbagi instance Redis yang sama.
3. **Secret JWT di `.env.example` adalah nilai contoh.** Buat yang baru dengan `openssl rand -base64 48`.
4. **CORS masih `*`.** Setel `CORS_ORIGIN` ke domain frontend yang sebenarnya.
5. **Deteksi pelanggaran berjalan di sisi klien.** Data ini adalah indikator untuk pengawas, bukan bukti yang tidak terbantahkan — siswa yang paham teknis dapat menekan pelaporannya. Tanda tangan request (`SIGNATURE_ENFORCE=jwt`, default `off`) mencegah request pelanggaran/jawaban **dipalsukan atau diulang dari luar aplikasi** (replay & injection lintas klien), namun tetap tidak dapat mencegah pengguna yang sudah menembus perangkatnya sendiri mengedit data sebelum ditandatangani. Aktifkan minimal `warn` untuk mendeteksi kejanggalan. Perlakukan deteksi klien sebagai alat bantu, bukan pengganti pengawasan.
6. **`TRUST_PROXY` default `true`.** Header `x-forwarded-for`/`x-real-ip` dipercaya sehingga pembatasan laju per-IP akurat di belakang reverse proxy. Bila API terpapar LANGSUNG ke internet (tanpa proxy yang menimpa header), setel `TRUST_PROXY=false` — tanpa itu penyerang bisa memalsukan IP untuk menghindari limiter.
7. **`SEED_ADMIN_PASSWORD` dan kredensial bawaan.** Seed memakai password yang terdokumentasi publik di README. Ganti `SEED_ADMIN_PASSWORD` (dan jangan jalankan seed di produksi), atau langsung ubah password akun hasil seed lewat `change-password`.
