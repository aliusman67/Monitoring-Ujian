# Monitoring Ujian (Exam Monitoring)

Backend API + web untuk aplikasi monitoring ujian sekolah, dirancang untuk
ujian berskala besar (±1200–1500 siswa serentak). Melayani dua jenis klien:
**aplikasi web** (dashboard admin/guru, session cookie) dan **aplikasi mobile
Flutter** (siswa/pengawas, JWT Bearer + tanda tangan HMAC).

## Tech Stack

| Layer | Teknologi | Keterangan |
|---|---|---|
| Web & API | **React 19** + **Next.js 15** (App Router) | Satu aplikasi: backend = Route Handlers di `src/app/api/**`, web = halaman React (`/docs` Swagger UI) |
| Bahasa/Runtime | **TypeScript 5.7**, Node.js 22 | |
| Basis data | **PostgreSQL 16** | Container `postgres:16-alpine`, tuning via compose |
| ORM | **Prisma 6** | Schema `prisma/schema.prisma`, migrasi `prisma/migrations/`, seed `prisma/seed.ts` |
| Cache & state bersama | **Redis 7** (ioredis) | Rate limit, nonce anti-replay, pub/sub SSE. OPSIONAL — kosong/mati → fallback in-memory |
| Validasi | Zod | `src/lib/validators/*` |
| Auth | jose (JWT) + bcryptjs | Cookie session + CSRF (web); JWT access/refresh rotasi (mobile) |
| Realtime | Server-Sent Events | `/api/quizzes/{id}/monitor/stream`, fallback polling |
| Import/Export | PapaParse (CSV), SheetJS (XLSX) | User & soal |
| Mobile | **Flutter** (proyek terpisah) | Android/iOS untuk siswa & pengawas |
| Deployment | Docker & Docker Compose | Stack dev (hot reload) dan prod (Next standalone) |

## Struktur Proyek

```
src/app/api/**        Seluruh endpoint backend (auth, quizzes, student, monitor,
                      users, questions, dashboard, health, docs)
src/app/page.tsx      Halaman placeholder; src/app/docs = Swagger UI
src/lib/              auth, jwt, session, signature, rate-limit, redis, prisma,
                      env, http (envelope respons), audit, violations, openapi
src/lib/validators/   Skema Zod per domain (auth, user, quiz, question, master)
src/lib/services/     Logika bisnis (scoring, answers, participant, quiz-payload,
                      quiz-schedule, event-bus, spreadsheet)
prisma/               schema.prisma, migrations/, seed.ts
scripts/              smoke-test.sh, verify-signature.ts (dijalankan dari host)
docs/                 API.md, SECURITY.md, PERFORMANCE.md, ERD.md
Dockerfile            Multi-stage: target development | builder | production
docker-compose.yml    Stack DEVELOPMENT (hot reload)
docker-compose.prod.yml  Stack PRODUKSI (standalone, non-root, healthcheck)
```

## Portal Guru — Bank Soal per Judul Ujian

Bank soal ditata **berbasis judul ujian** (entitas `QuestionGroup`): halaman
`/questions` menampilkan daftar judul ujian sebagai tampilan utama, dan klik
sebuah judul membuka daftar soal di dalamnya lengkap dengan aksi tambah soal,
impor, ubah, arsipkan, dan hapus (ubah/hapus hanya untuk pembuatnya atau admin).
Saat membuat ujian di langkah **Pilih Soal**, guru cukup **klik judul ujian
untuk menarik seluruh soalnya sekaligus** (maks 200 soal/ujian) — urutan, poin
per soal, dan pengurangan manual tetap bisa dilakukan, dan tab "Cari soal"
memungkinkan menambah soal satuan.

**Pembuatan soal dibatasi tipe Pilihan Ganda** — tipe esai dinonaktifkan untuk
soal baru, konversi MC → esai, dan baris impor ber-esai (ditolak `422`/per
baris). Esai lama tetap dapat diedit dan dipakai di ujian.

## Prasyarat

- **Docker Desktop** (atau Colima / OrbStack) aktif — cara termudah, semua
  dependency (PostgreSQL, Redis) ikut terpasang; **atau**
- Tanpa Docker: **Node.js 20+** dan **PostgreSQL 16** yang sudah berjalan.

---

## Setup Proyek

### A. Dengan Docker (disarankan)

```bash
# 1. Siapkan environment — nilai default .env.example cukup untuk development
cp .env.example .env

# 2. Build & jalankan stack dev:
#    postgres + redis + prisma migrate deploy + seed + next dev (hot reload)
docker compose up -d --build

# 3. Verifikasi (tunggu ±30 detik untuk migrasi + seed pertama kali)
curl http://localhost:3000/api/health
#    {"success":true,"data":{"status":"healthy","database":"up",...}}
```

Akses:

| Layanan | URL |
|---|---|
| API | `http://localhost:3000/api/...` (juga dari LAN: `http://<ip-mesin>:3000`) |
| Swagger UI | `http://localhost:3000/docs` (khusus admin — login `admin` dulu) |
| Health | `http://localhost:3000/api/health` |
| Adminer (opsional) | `docker compose --profile tools up -d adminer` → `http://localhost:8080` |
| Prisma Studio | `docker compose exec api npx prisma studio --port 5555` |

Perintah sehari-hari:

```bash
docker compose logs -f api     # ikuti log API
docker compose restart api     # restart API saja
docker compose down            # hentikan (data database tetap ada di volume)
docker compose down -v         # hentikan + HAPUS data database
```

> **Penting — menambah/mengubah dependency:** compose memakai volume anonim
> untuk `/app/node_modules`, sehingga rebuild saja TIDAK memasang dependency
> baru. Gunakan:
> ```bash
> docker compose up -d --build --force-recreate -V api
> ```

> **Perubahan schema Prisma:** edit `prisma/schema.prisma`, lalu dari host
> jalankan `npm run db:migrate` (butuh DATABASE_URL ke postgres yang di-expose
> di `127.0.0.1:5432`) atau di dalam container:
> `docker compose exec api npx prisma migrate dev`. Commit folder migrasinya.

### B. Tanpa Docker

```bash
# 1. Install dependency
npm install

# 2. Siapkan environment — arahkan DATABASE_URL ke PostgreSQL Anda
cp .env.example .env
#    contoh: DATABASE_URL="postgresql://user:pass@localhost:5432/exam_monitoring?schema=public"

# 3. Buat skema database + isi data awal
npx prisma migrate deploy
npm run db:seed

# 4. Jalankan (hot reload di http://localhost:3000)
npm run dev
```

Redis tidak wajib di mode ini: biarkan `REDIS_URL` kosong dan rate limit /
event bus berjalan in-memory (cukup untuk satu proses).

### C. Produksi

Environment produksi **terpisah** dari development: stack ini hanya membaca
`.env.production` (bukan `.env`). Mode debug otomatis mati — dan tetap mati
walau `DEBUG_MODE=true` tersesat ke file produksi (dipaksa di kode).

```bash
# 1. Buat .env.production lalu isi secret ASLI (bukan placeholder)
cp .env.production.example .env.production
openssl rand -base64 48   # jalankan 2x untuk JWT_ACCESS_SECRET & JWT_REFRESH_SECRET
#    wajib juga: POSTGRES_USER, POSTGRES_PASSWORD, APP_URL/CORS_ORIGIN asli

# 2. Build & jalankan stack produksi (Next standalone, non-root, healthcheck)
#    `--env-file` wajib: interpolasi compose ikut membaca .env.production
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build

# 3. Terapkan migrasi + seed SEKALI per release
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate
```

Aturan stack produksi:

- **Jangan pernah `npm run dev` / stack dev untuk ujian nyata** — mode dev
  meng-compile per request dan boros CPU.
- Jalankan file prod **sendiri** (`-f docker-compose.prod.yml` saja, jangan
  digabung `-f` ganda dengan compose dev — merge compose meng-append
  ports/volumes dan merusak definisi produksi).
- Postgres & Redis TIDAK dipublish ke host; hanya terjangkau dari network
  internal compose.
- Scale-out: `docker compose --env-file .env.production -f docker-compose.prod.yml up -d --scale api=2`
  — WAJIB `REDIS_URL` aktif, dan jaga
  `PRISMA_CONNECTION_LIMIT × jumlah replika < max_connections` Postgres (400).

### D. Akses LAN & audit API (Burp)

**Login looping lewat `http://<ip-lan>:3000` di stack produksi?**
Cookie session diberi atribut `Secure` otomatis di production. Browser hanya
mengizinkan cookie `Secure` di atas HTTPS — TETAPI memperlakukan
`http://localhost` sebagai secure context. Akibatnya: lewat localhost masuk,
lewat IP LAN terus terlempar ke /login (login 200 tapi cookie dibuang).
Pilih salah satu:

1. **Terbaik** — pasang reverse proxy TLS (nginx/Caddy/Traefik) di depan api,
   akses via `https://<host>`. Cookie tetap `Secure` (default).
2. **Jaringan tertutup sekolah / audit sementara** — set `COOKIE_SECURE=false`
   di `.env.production`, restart: `... up -d`. Kode mencetak peringatan
   sekali di log agar mode ini tidak diam-diam bertahan produksi.
3. **Audit tanpa menyentuh produksi** — pakai stack dev (`docker compose up`),
   NODE_ENV=development tidak memakai Secure cookie → HTTP polos via IP aman.

**Resep Burp:**

```bash
# 0) app jalan (dev stack): docker compose up -d   ATAU prod + COOKIE_SECURE=false
# 1) nyalakan proxy Burp (default 127.0.0.1:8080), set browser ke proxy tsb.
# 2) buka http://<ip-mesin>:3000, login sekali — session dipakai bersama.
# 3) audit dari Repeater: bawa cookie exam_session + header:
#      x-csrf-token: <nilai persis cookie exam_csrf>   (double-submit, non-GET)
```

- Mau mereplikasi perilaku produksi (Secure cookie + HTTPS)? Jalankan
  `node scripts/tls-proxy.mjs` di host — dia melayani
  `https://<ip-mesin>:3443 → http://127.0.0.1:3000` dengan cert self-signed.
  Install CA Burp ke browser (buka `http://burp/cert` lewat proxy), lalu arahkan
  browser ke `https://<ip-mesin>:3443` melalui proxy Burp.
- **Jangan hantam `/api/auth/login`** — rate limit 20/IP & 8/identifier per
  5 menit; reuse satu session. Ganti password / reset / nonaktif user
  mencabut session lain — buat akun tester terpisah.
- Route SSE (`/api/quizzes/{id}/monitor/stream`) berumur panjang — matikan
  intercept Burp untuk prefix itu agar tidak menggantung.
- Jalur signature HMAC (mobile) ditolak tanpa header valid bila
  `SIGNATURE_ENFORCE != off` — tanda tangani request uji via
  `scripts/verify-signature.ts`.

---

## Environment Variable

Pemisahan file: development memakai `.env` (contoh: [`.env.example`](.env.example)),
produksi memakai `.env.production` (contoh: [`.env.production.example`](.env.production.example)) —
keduanya berkomentar lengkap. Yang paling penting:

| Variabel | Default dev | Keterangan |
|---|---|---|
| `DATABASE_URL` | — | Koneksi PostgreSQL + pool: `connection_limit=30&pool_timeout=10000` |
| `PRISMA_CONNECTION_LIMIT` | `30` | Ukuran pool per instance API |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | placeholder | **Wajib diganti di produksi**: `openssl rand -base64 48` |
| `REDIS_URL` | kosong | Kosong/tidak diset → compose otomatis pakai `redis://redis:6379`; tanpa Docker → in-memory. Isi eksplisit hanya untuk Redis eksternal |
| `SIGNATURE_ENFORCE` | `off` | `off\|warn\|jwt\|all` — penegakan HMAC AKTIF di `requireAuth()`; mobile mengirim signature (`EXPO_PUBLIC_SIGNATURE_SECRET` di app) — lihat docs/API.md |
| `API_SIGNATURE_SECRET` | kosong | Wajib diisi bila `SIGNATURE_ENFORCE != off`; nilai SAMA dengan `EXPO_PUBLIC_SIGNATURE_SECRET` aplikasi mobile |
| `CORS_ORIGIN` | `*` | Set domain frontend asli di produksi |
| `TRUST_PROXY` | `true` | Set `false` bila API terpapar langsung tanpa reverse proxy |
| `DEBUG_MODE` | dev `true` / prod `false` | Logging Prisma longgar & tautan reset dicetak ke log. Di `NODE_ENV=production` SELALU dipaksa mati oleh kode |
| `COOKIE_SECURE` | kosong → prod `true` | Atribut Secure cookie session/CSRF. `false` hanya untuk jaringan tertutup/audit via `http://<ip>` (lihat §D) |
| `APP_PORT`, `POSTGRES_PORT`, `POSTGRES_USER/PASSWORD/DB` | 3000/5432 | Port & kredensial container |
| `ACCESS_TOKEN_TTL_MINUTES`, `REFRESH_TOKEN_TTL_DAYS`, `SESSION_TTL_HOURS` | 30/30/12 | Umur token & session |

## Perintah npm

```bash
npm run dev          # next dev (hot reload) di :3000
npm run build        # prisma generate && next build (standalone)
npm run start        # next start
npm run lint         # next lint
npm run typecheck    # tsc --noEmit

npm run db:generate  # prisma generate (setelah ubah schema)
npm run db:migrate   # prisma migrate dev (buat migrasi baru; dev saja)
npm run db:deploy    # prisma migrate deploy (terapkan migrasi; produksi)
npm run db:seed      # tsx prisma/seed.ts
npm run db:studio    # prisma studio
```

Gunakan `db:migrate` (bukan `db:push`) setiap mengubah schema agar migrasi
ter-commit dan bisa diterapkan di produksi.

## Akun Hasil Seed (development)

Login menerima **identifier** = username ATAU **NIP guru** (kolom `guru.nip`).
Login via email BELUM didukung. Username default: admin = `admin`, guru = NIP,
siswa = NIS — jadi guru dan siswa pada praktiknya login memakai NIP/NIS-nya.

| Role | Identifier (username) | Password |
|---|---|---|
| Admin | `admin` | `Admin#12345` |
| Guru | `198503152010011002` (NIP) | `Guru#12345` |
| Siswa | `20251000` (NIS) | `Siswa#12345` |

Ganti kredensial ini sebelum dipakai di lingkungan nyata; **jangan jalankan
seed di produksi**.

## Autentikasi — Dua Jalur

Semua endpoint menerima kedua jalur; header `Authorization` diperiksa lebih
dulu (resolver tunggal: `src/lib/auth.ts`).

### Jalur 1 — Session cookie (aplikasi web)

```bash
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"identifier":"admin","password":"Admin#12345"}'
```

Respons memuat `csrfToken` (juga tersedia di cookie `exam_csrf`). Request yang
mengubah data wajib mengirimnya kembali:

```bash
curl -b cookies.txt -X POST http://localhost:3000/api/quizzes \
  -H 'Content-Type: application/json' \
  -H 'x-csrf-token: <csrfToken>' \
  -d '{ ... }'
```

### Jalur 2 — JWT Bearer (mobile Flutter & integrasi API)

```bash
curl -X POST http://localhost:3000/api/auth/token \
  -H 'Content-Type: application/json' \
  -d '{"identifier":"20251000","password":"Siswa#12345","deviceId":"android-123"}'
```

- `tokens.accessToken` — umur 30 menit, kirim sebagai `Authorization: Bearer <token>`.
- `tokens.refreshToken` — umur 30 hari, **dirotasi setiap dipakai** lewat
  `POST /api/auth/refresh`. Token lama yang dipakai ulang = indikasi pencurian
  → seluruh token pengguna langsung dicabut.

### Lapisan tambahan — tanda tangan HMAC

Mekanisme header `x-signature`, `x-signature-timestamp`, `x-signature-nonce`
(HMAC-SHA256, anti-replay) sudah tersedia lengkap (`src/lib/signature.ts`,
helper klien, mode `SIGNATURE_ENFORCE=off|warn|jwt|all`), tetapi pada
implementasi saat ini **belum ada route yang menegakkannya**. Klien mobile
dapat mulai mengirim header dari sekarang. Format kanonik & contoh klien:
`docs/API.md` §"Tanda tangan request".

## Bentuk Respons

Sukses:

```json
{ "success": true, "data": { }, "meta": { "page": 1, "perPage": 20, "total": 57, "totalPages": 3 } }
```

Gagal:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Data yang dikirim tidak valid", "details": { "email": "Format email tidak valid" } } }
```

Kode error: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403),
`NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429),
`SIGNATURE_INVALID` (401), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500).

## Aplikasi Mobile (Flutter)

Aplikasi Flutter berada di **repo terpisah** dan mengonsumsi API ini. Kontrak
yang harus dijaga saat mengubah backend (checklist migrasi lengkap ada di
`docs/API.md` §"Checklist migrasi klien Flutter"):

1. **ID integer & enum lowercase** di seluruh API (role `admin|guru|siswa`,
   status `invited|joined|in_progress|submitted|timed_out|kicked|terminated|absent`,
   dst.). Login `POST /api/auth/token` `{ identifier, password, deviceId }` →
   simpan access/refresh token di secure storage; refresh via
   `POST /api/auth/refresh` (rotasi).
2. Header signature HMAC per request hanya ditolak bila `SIGNATURE_ENFORCE`
   diaktifkan (saat ini belum ditegakkan di route mana pun); helper klien:
   `src/lib/signature-client.ts`.
3. Alur ujian (tanpa join code — peserta sudah dibuatkan saat guru publish):
   `GET /api/student/quizzes` (dapat `participantId` + `action`) →
   `POST .../participants/{id}/join` → `POST .../start` setelah guru menekan
   Start → `GET .../questions` → `POST .../answers` (autosave batch via
   `quizQuestionId`, idempoten) → `POST .../violations` (batch) →
   `POST .../heartbeat` (tiap 15 detik; `remainingSeconds` dihitung dari
   `scheduledEndAt`) → `POST .../submit`.
4. Payload pelanggaran: `{ "violations": [{ "typeCode", "clientEventId",
   "metadata" }] }` — kirim `clientEventId` unik per event agar retry tidak
   terhitung ganda. Jenis mobile: `APP_BACKGROUND`, `SPLIT_SCREEN`,
   `NOTIFICATION_SHADE`, `LOCK_SCREEN`, `INCOMING_CALL`, `SCREENSHOT_TAKEN`,
   `SCREEN_RECORDING`, `USB_DEBUGGING`, `ROOT_DETECTED`, `DEBUGGER_ATTACHED`,
   `EMULATOR_DETECTED`, `SSL_MITM_DETECTED`, `PERMISSION_REVOKED`,
   `NETWORK_DISCONNECT` — sertakan `metadata.platform/model/osVersion`.

Detail request/response: `docs/API.md` §"Sisi siswa (web dan mobile)".

## Verifikasi

```bash
brew install jq                       # bila belum ada
./scripts/smoke-test.sh               # E2E: kedua jalur auth + siklus quiz penuh
npx tsx scripts/verify-signature.ts   # 9 kasus logika HMAC, tanpa container
npm run typecheck && npm run lint     # kualitas kode
```

## Ujian Skala Besar (1000+ siswa serentak)

Kapasitas teruji desain: ±1200–1500 siswa online bersamaan dengan heartbeat
15 detik di atas Postgres + Redis dalam Docker (VM 4 vCPU / 8 GB).

| Titik panas (1231 siswa) | Mitigasi di kode |
|---|---|
| Auth Bearer per request | Cache profil in-process TTL 30 dtk (`src/lib/auth.ts`) |
| Heartbeat 15 dtk | Select sempit + tulis `lastSeenAt` di-throttle >20 dtk |
| GET soal serentak saat Start | Payload quiz di-cache 60 dtk (`src/lib/services/quiz-payload.ts`) |
| Deadline serentak + sweep | `updateMany` atomik + recompute batch + lock anti sweep ganda |
| Pool koneksi | `connection_limit=30` per instance; Postgres `max_connections` 300–400 |

Runbook hari ujian lengkap: `docs/PERFORMANCE.md`.

## Catatan Sebelum Produksi

1. **Email reset password belum ada** — tautan dicetak ke log server.
   Integrasi SMTP: `src/app/api/auth/forgot-password/route.ts`.
2. **Secret JWT di `.env.example` adalah contoh** — buat baru dengan
   `openssl rand -base64 48`.
3. **CORS masih `*`** — setel `CORS_ORIGIN` ke domain frontend sebenarnya.
4. **`TRUST_PROXY` default `true`** — setel `false` bila API terpapar langsung
   ke internet tanpa proxy.
5. **Jangan jalankan seed di produksi** — kredensialnya terdokumentasi publik.
6. **Deteksi pelanggaran berjalan di sisi klien** — indikator untuk pengawas,
   bukan bukti mutlak; aktifkan minimal `SIGNATURE_ENFORCE=warn` untuk
   mendeteksi kejanggalan.

Checklist lengkap: `docs/SECURITY.md`.

## Dokumentasi Lain

- Swagger UI: `http://localhost:3000/docs` — coba endpoint langsung dari browser
  (**khusus admin**; anonim diarahkan ke `/login`, role lain dialihkan)
- OpenAPI 3.0: `GET /api/docs/openapi.json` (source: `src/lib/openapi.ts`,
  **khusus admin** — bawa cookie session admin atau Bearer token admin;
  bisa diimpor ke Postman/Insomnia atau dipakai codegen klien Flutter)
- `docs/API.md` — daftar endpoint + detail request/response per endpoint
- `docs/SECURITY.md` — postur keamanan, hasil audit, checklist produksi
- `docs/PERFORMANCE.md` — kapasitas, titik panas & mitigasi, runbook hari ujian
- `docs/ERD.md` — diagram relasi dan alasan desain basis data
- `docs/CHANGELOG-MAIN.md` — changelog semua update sejak awal proyek yang
  SUDAH masuk branch `main` (rilis), web & mobile siswa (`mobile-quiz`)
- `docs/CHANGELOG-DEVELOPMENT.md` — changelog update di branch `development`
  yang BELUM di-merge ke `main`, web & mobile, plus sorotan terkini
- `docs/QUIZ-DELETE.md` — perilaku final & riwayat perubahan fitur hapus quiz
  (hard delete ber-cascade untuk guru pemilik, blokir quiz `ongoing`)
