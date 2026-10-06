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

## Bentuk respons

Sukses:

```json
{ "success": true, "data": { }, "meta": { "page": 1, "perPage": 20, "total": 57, "totalPages": 3 } }
```

Gagal:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Data yang dikirim tidak valid", "details": { "email": "Format email tidak valid" } } }
```

Kode error: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

## Verifikasi

Setelah container berjalan, jalankan smoke test untuk memastikan alur utama bekerja. Skrip ini menguji kedua jalur auth lalu satu siklus quiz penuh: buat → publish → siswa bergabung → start → jawab → pelanggaran → monitoring → akhiri → hasil → export.

```bash
brew install jq          # bila belum ada
./scripts/smoke-test.sh
```

## Dokumentasi lain

- `docs/ERD.md` — diagram relasi dan alasan di balik keputusan desain basis data
- `docs/API.md` — daftar endpoint beserta payload
- `prisma/schema.prisma` — sumber kebenaran skema

## Catatan sebelum produksi

Beberapa hal sengaja disederhanakan untuk kebutuhan pengembangan dan perlu diganti sebelum dipakai di sekolah:

1. **Pengiriman email reset password belum ada.** Tautan reset dicetak ke log server. Integrasikan layanan SMTP/transaksional di `src/app/api/auth/forgot-password/route.ts`.
2. **Event bus dan rate limiter bersifat in-memory per proses.** Jika API dijalankan lebih dari satu instance, ganti dengan Redis — antarmukanya sudah dipisah di `src/lib/services/event-bus.ts` dan `src/lib/rate-limit.ts`.
3. **Secret JWT di `.env.example` adalah nilai contoh.** Buat yang baru dengan `openssl rand -base64 48`.
4. **CORS masih `*`.** Setel `CORS_ORIGIN` ke domain frontend yang sebenarnya.
5. **Deteksi pelanggaran berjalan di sisi klien.** Data ini adalah indikator untuk pengawas, bukan bukti yang tidak terbantahkan — siswa yang paham teknis dapat menekan pelaporannya. Perlakukan sebagai alat bantu pengawasan, bukan pengganti pengawasan.
