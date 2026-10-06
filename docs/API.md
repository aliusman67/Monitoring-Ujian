# Daftar endpoint

> **Mau langsung coba endpoint?** Jalankan server lalu buka **`/docs`**
> (Swagger UI interaktif, baca dari `GET /api/docs/openapi.json`). Dokumen ini
> adalah referensi naratif pelengkapnya; spec field-level untuk Swagger ada di
> `src/lib/openapi.ts` — perbarui keduanya saat mengubah endpoint.

Base URL pengembangan: `http://localhost:3000`

Kolom **Akses**: `ADMIN`, `GURU`, `SISWA`, `SEMUA` (siapa pun yang sudah login), `PUBLIK`.

Semua endpoint menerima kedua jalur auth — cookie session maupun `Authorization: Bearer`. Request yang mengubah data lewat cookie session wajib menyertakan header `x-csrf-token`.

## Tanda tangan request (HMAC-SHA256)

Sebagai lapisan DI ATAS auth, endpoint yang menjalankan aksi sensitif dapat
mewajibkan **tanda tangan request** agar payload tidak bisa diubah (tamper) di
tengah jalan dan tidak bisa diulang (replay). Auth menjawab *siapa* pengirim;
signature menjawab *apakah request ini utuh, baru, dan benar-benar dikirim
aplikasi yang sah*.

Dikonfigurasi lewat environment (lihat `.env.example` / `README.md`):

| `SIGNATURE_ENFORCE` | Perilaku |
|---|---|
| `off` (default dev) | Tidak diperiksa sama sekali |
| `warn` | Header opsional; yang salah/repaly **dicatat ke log** tanpa menolak - untuk rollout bertahap |
| `jwt` | **Wajib** untuk jalur `Authorization: Bearer` (mobile/API); jalur cookie web dibebaskan |
| `all` | Wajib untuk semua request pada endpoint yang dipasangi |

Endpoint yang menerapkan: `POST /api/student/quizzes/join`, `POST /api/student/participants/{id}/answers`, `.../violations`, `.../heartbeat`, `.../submit`, serta `POST /api/quizzes/{id}/publish`, `.../start`, `.../end`, `.../participants/{pid}/kick`.

### Header yang dikirim klien

| Header | Isi |
|---|---|
| `x-signature` | `base64url( HMAC-SHA256(secret, canonical ) )` |
| `x-signature-timestamp` | epoch **milidetik** (13 digit) |
| `x-signature-nonce` | 16-128 char acak `[A-Za-z0-9_-]`, **unik per request** |
| `x-signature-key-id` | opsional; label perangkat (mis. `deviceId`) |

### String kanonik (versi `v1`)

Gabungkan baris berikut dengan `\n` (LF), lalu HMAC dengan `API_SIGNATURE_SECRET`:

```text
v1
METHOD                        (huruf besar)
/pathname                     (tanpa query)
canonicalQuery                (pasangan key=value terurut naik, gabung '&'; '' bila tanpa query)
x-signature-timestamp
x-signature-nonce
x-signature-key-id            ('' bila header tidak dikirim)
hex(sha256(body))             (hex dari '' bila tanpa body)
```

### Aturan penolakan

- `timestamp` menyimpang lebih dari `SIGNATURE_MAX_SKEW_SECONDS` (default 300) dari jam server → **ditolak** (celah replay).
- `nonce` sudah pernah terlihat dalam window → **ditolak** (repaly). Nonce disimpan lintas-instance lewat Redis (`SET NX`) bila `REDIS_URL` diset, selain itu in-memory.
- HMAC tidak cocok (mis. body/query/header diubah setelah ditandatangani) → `SIGNATURE_INVALID` (401).

Bantu klien memakai `src/lib/signature-client.ts` (`signedFetch` / `buildSignatureHeaders`).

> **Catatan realistis:** secret di bundle browser dapat diekstraksi, jadi pada
> jalur web signature memberi nilai **anti-replay dan anti-tamper MITM**, bukan
> pertahanan terhadap pemilik perangkat. Untuk anti-cheat serius, gunakan
> `SIGNATURE_ENFORCE=jwt` dengan aplikasi mobile yang menyimpan secret di
> Keychain/Keystore. Deteksi pelanggaran tetap indikator, bukan bukti mutlak.

## Auth

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | PUBLIK | Login jalur web. Menyetel cookie session, membalas `csrfToken`. |
| POST | `/api/auth/token` | PUBLIK | Login jalur mobile/API. Membalas access + refresh token. |
| POST | `/api/auth/refresh` | PUBLIK | Tukar refresh token (rotasi, deteksi penggunaan ulang). |
| POST | `/api/auth/logout` | SEMUA | Keluar. Body opsional `{ refreshToken, allDevices }`. |
| GET | `/api/auth/me` | SEMUA | Profil pengguna aktif. |
| POST | `/api/auth/forgot-password` | PUBLIK | Minta tautan reset. Selalu membalas sukses. |
| POST | `/api/auth/reset-password` | PUBLIK | Setel password baru dengan token dari email. |
| POST | `/api/auth/change-password` | SEMUA | Ganti password sendiri. |

```jsonc
// POST /api/auth/login
{ "email": "admin@smpn5.sch.id", "password": "Admin#12345" }

// POST /api/auth/token  (tambahkan deviceId untuk klien mobile)
{ "email": "siswa20251000@smpn5.sch.id", "password": "Siswa#12345", "deviceId": "android-123" }
```

## Dashboard

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/dashboard/overview` | SEMUA | Welcome card dan ringkasan sesuai role. |

## Manajemen pengguna

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/users` | GURU | Daftar + pencarian nama/email/NIS/NIP, filter role & kelas. |
| POST | `/api/users` | ADMIN | Buat pengguna. Field wajib mengikuti role. |
| GET | `/api/users/{id}` | GURU | Detail pengguna. |
| PATCH | `/api/users/{id}` | ADMIN | Ubah data, password, kelas, atau status aktif. |
| DELETE | `/api/users/{id}` | ADMIN | Nonaktifkan pengguna (bukan hapus permanen). |
| POST | `/api/users/import` | ADMIN | Import CSV/Excel. Query: `role`, `upsert`. Multipart field: `file`, `defaultPassword` (opsional). |
| GET | `/api/users/template` | ADMIN | Unduh template import. Query: `role`, `format`. |

```jsonc
// POST /api/users — siswa
{ "role": "STUDENT", "fullName": "Andi Pratama", "email": "andi@smpn5.sch.id",
  "nis": "20251234", "classroomId": "<uuid>" }

// POST /api/users — guru
{ "role": "TEACHER", "fullName": "Budi Santoso", "email": "budi@smpn5.sch.id",
  "nip": "198503152010011002" }
```

Parameter daftar yang berlaku umum: `page`, `perPage` (maks 100), `search`, `sortBy`, `sortDir`.

## Master data

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET / POST | `/api/subjects` | GURU / ADMIN | Daftar dan tambah mata pelajaran. |
| GET / PATCH / DELETE | `/api/subjects/{id}` | GURU / ADMIN | Detail, ubah, nonaktifkan. |
| GET / POST | `/api/classrooms` | GURU / ADMIN | Daftar dan tambah kelas. |
| GET / PATCH / DELETE | `/api/classrooms/{id}` | GURU / ADMIN | Detail, ubah, nonaktifkan. |
| GET / POST / DELETE | `/api/classrooms/{id}/students` | GURU / ADMIN | Lihat, daftarkan, dan keluarkan siswa dari kelas. |

## Manajemen soal

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/questions` | GURU | Daftar + pencarian soal, filter mapel/tipe/kesulitan. |
| POST | `/api/questions` | GURU | Buat soal beserta opsinya. |
| GET | `/api/questions/{id}` | GURU | Detail soal termasuk kunci jawaban. |
| PUT | `/api/questions/{id}` | GURU | Ubah soal. Ditolak bila soal dipakai quiz yang sedang berjalan. |
| DELETE | `/api/questions/{id}` | GURU | Nonaktifkan soal. |
| POST | `/api/questions/import` | GURU | Import soal dari CSV/Excel. |
| GET | `/api/questions/template` | GURU | Unduh template import soal. |

```jsonc
// POST /api/questions
{
  "subjectId": "<uuid>", "type": "MULTIPLE_CHOICE", "difficulty": "MEDIUM",
  "gradeLevel": 7, "text": "Hasil dari 15 + 27 adalah ...", "points": 1,
  "explanation": "15 + 27 = 42", "tags": ["bilangan"],
  "options": [
    { "label": "A", "text": "32", "isCorrect": false },
    { "label": "B", "text": "42", "isCorrect": true },
    { "label": "C", "text": "41", "isCorrect": false },
    { "label": "D", "text": "52", "isCorrect": false }
  ]
}
```

Tipe soal: `MULTIPLE_CHOICE`, `MULTIPLE_ANSWER`, `TRUE_FALSE`, `SHORT_ANSWER`. Untuk `SHORT_ANSWER`, isi `answerKey` dan pisahkan varian jawaban yang diterima dengan `|`.

## Quiz — pengelolaan

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes` | GURU | Daftar quiz. Filter `status`, `subjectId`, `classroomId`, rentang tanggal. |
| POST | `/api/quizzes` | GURU | Buat quiz (lahir sebagai `DRAFT`). |
| GET | `/api/quizzes/{id}` | GURU | Detail lengkap beserta soal. |
| PATCH | `/api/quizzes/{id}` | GURU | Ubah quiz. Ditolak bila `ONGOING` atau `COMPLETED`. |
| DELETE | `/api/quizzes/{id}` | GURU | Hapus bila belum ada peserta; selain itu dibatalkan. |
| GET / PUT | `/api/quizzes/{id}/questions` | GURU | Lihat dan ganti susunan soal. |
| POST | `/api/quizzes/{id}/publish` | GURU | `DRAFT` → `SCHEDULED`, memicu validasi bentrok jadwal. |

```jsonc
// POST /api/quizzes
{
  "title": "Ulangan Harian Matematika - Bab 1",
  "subjectId": "<uuid>",
  "scheduledStartAt": "2026-10-10T01:00:00.000Z",
  "scheduledEndAt": "2026-10-10T04:00:00.000Z",
  "durationMinutes": 45,
  "maxViolations": 3,
  "shuffleQuestions": true,
  "shuffleOptions": true,
  "passingScore": 70,
  "classroomIds": ["<uuid>"],
  "questions": [{ "questionId": "<uuid>", "points": 2 }]
}
```

Status quiz: `DRAFT` → `SCHEDULED` → `ONGOING` → `COMPLETED`, dengan `CANCELLED` sebagai jalur keluar.

### Validasi waktu quiz yang sama

Saat publish atau mengubah jadwal quiz berstatus `SCHEDULED`, server menolak jadwal yang beririsan dengan quiz lain pada kelas peserta yang sama. Responsnya `409 CONFLICT` dengan rincian bentrok:

```jsonc
{ "success": false, "error": { "code": "CONFLICT",
  "message": "Jadwal bentrok dengan 1 quiz lain pada kelas yang sama",
  "details": { "conflicts": [{ "quizId": "...", "title": "...", "classroomNames": ["7A"] }] } } }
```

Durasi pengerjaan yang melebihi rentang jadwal juga ditolak.

## Quiz — pelaksanaan dan monitoring

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes/{id}/waiting-room` | GURU | Daftar peserta yang sudah join dan yang belum. |
| POST | `/api/quizzes/{id}/start` | GURU | Tombol Start. Memindahkan semua peserta ke `IN_PROGRESS`. |
| GET | `/api/quizzes/{id}/monitor` | GURU | Tabel live: nama, total alert, alert terakhir, skor, kategori pelanggaran. |
| GET | `/api/quizzes/{id}/monitor/stream` | GURU | Server-Sent Events untuk pembaruan realtime. |
| GET | `/api/quizzes/{id}/participants/{participantId}` | GURU | Detail satu peserta beserta linimasa pelanggaran. |
| POST | `/api/quizzes/{id}/participants/{participantId}/kick` | GURU | Keluarkan peserta. Body `{ "reason": "..." }`. |
| POST | `/api/quizzes/{id}/end` | GURU | Akhiri quiz dan kunci seluruh nilai. |

Event SSE yang dikirim: `connected`, `quiz.started`, `quiz.ended`, `participant.joined`, `participant.started`, `participant.submitted`, `participant.kicked`, `participant.disqualified`, `participant.heartbeat`, `violation.recorded`.

```js
const es = new EventSource(`/api/quizzes/${quizId}/monitor/stream`, { withCredentials: true });
es.addEventListener('violation.recorded', (e) => console.log(JSON.parse(e.data)));
```

Klien yang tidak dapat memakai SSE cukup melakukan polling `/api/quizzes/{id}/monitor` tiap 5–10 detik.

## Quiz — hasil dan riwayat

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes/{id}/results` | GURU | Informasi quiz, statistik, dan leaderboard. |
| GET | `/api/quizzes/{id}/export` | GURU | Unduh hasil. Query: `format` (`xlsx`/`csv`), `includeViolations`, `includeAnswers`. |

Riwayat quiz memakai `GET /api/quizzes?status=COMPLETED`.

Setiap baris leaderboard membawa `violationCategories` — struktur bertingkat kategori → jenis → jumlah, siap dipakai komponen collapsible:

```jsonc
{ "rank": 1, "student": { "fullName": "Andi Pratama", "nis": "20251000" },
  "score": 86.67, "totalAlerts": 4,
  "violationCategories": [
    { "category": "FOCUS", "label": "Fokus halaman", "count": 3,
      "items": [{ "type": "TAB_SWITCH", "label": "Pindah tab", "count": 3 }] },
    { "category": "INPUT", "label": "Input & developer tools", "count": 1,
      "items": [{ "type": "PASTE_ATTEMPT", "label": "Upaya menempel teks", "count": 1 }] }
  ] }
```

Export `xlsx` menghasilkan sheet Ringkasan, Hasil, Pelanggaran, dan opsional Jawaban. Export `csv` hanya memuat sheet Hasil.

## Sisi siswa (web dan mobile)

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/student/quizzes` | SISWA | Daftar quiz miliknya beserta `action` yang disarankan. |
| POST | `/api/student/quizzes/join` | SISWA | Masuk dengan kode join. |
| GET | `/api/student/participants/{id}/questions` | SISWA | Ambil soal (tanpa kunci jawaban). |
| POST | `/api/student/participants/{id}/answers` | SISWA | Autosave jawaban, mendukung batch. |
| POST | `/api/student/participants/{id}/violations` | SISWA | Rekam pelanggaran, tunggal atau batch. |
| POST | `/api/student/participants/{id}/heartbeat` | SISWA | Tanda masih terhubung + sinkron sisa waktu. |
| POST | `/api/student/participants/{id}/submit` | SISWA | Kumpulkan jawaban. |
| GET | `/api/student/participants/{id}/result` | SISWA | Hasil dan pembahasan, bila diizinkan guru. |

### Alur pengerjaan

1. `POST /api/student/quizzes/join` dengan `joinCode` → dapat `participantId`.
2. Tunggu guru menekan Start (polling heartbeat) atau langsung `IN_PROGRESS` bila bergabung terlambat.
3. `GET .../questions` untuk memuat soal — urutan sudah dikunci per peserta.
4. `POST .../answers` setiap kali jawaban berubah (idempoten, aman diulang).
5. `POST .../violations` setiap kali deteksi anti-cheat terpicu.
6. `POST .../heartbeat` tiap 15 detik.
7. `POST .../submit` untuk mengumpulkan.

### Format pelanggaran

```jsonc
// tunggal
{ "type": "TAB_SWITCH", "durationMs": 4200, "metadata": { "hiddenAt": "2026-10-10T02:11:04.000Z" } }

// batch, untuk sinkronisasi setelah offline
{ "violations": [ { "type": "COPY_ATTEMPT" }, { "type": "FULLSCREEN_EXIT", "durationMs": 1500 } ] }
```

Respons memberi tahu sisa toleransi dan apakah peserta didiskualifikasi:

```jsonc
{ "recorded": 1, "totalViolations": 3, "maxViolations": 3, "remainingAllowance": 0,
  "warningLevel": "EXCEEDED", "disqualified": true,
  "message": "Anda didiskualifikasi karena melewati batas 3 pelanggaran" }
```

### Jenis pelanggaran yang didukung

| Kategori | Jenis |
|---|---|
| Fokus halaman (web) | `TAB_SWITCH`, `WINDOW_BLUR` |
| Fokus aplikasi (mobile) | `APP_BACKGROUND` (pindah app/home), `SPLIT_SCREEN`, `NOTIFICATION_SHADE`, `LOCK_SCREEN`, `INCOMING_CALL` |
| Navigasi & fullscreen | `FULLSCREEN_EXIT`, `PAGE_RELOAD`, `PAGE_LEAVE_ATTEMPT` |
| Input & developer tools | `COPY_ATTEMPT`, `PASTE_ATTEMPT`, `RIGHT_CLICK`, `DEVTOOLS_OPEN`, `PRINT_SCREEN` |
| Proctoring kamera | `FACE_NOT_DETECTED`, `MULTIPLE_FACES`, `CAMERA_BLOCKED`, `PERMISSION_REVOKED` (izin kamera dicabut saat sesi) |
| Lainnya & integritas perangkat | `SCREENSHOT_TAKEN`, `SCREEN_RECORDING`, `USB_DEBUGGING`, `ROOT_OR_JAILBREAK`, `EMULATOR_DETECTED`, `NETWORK_DISCONNECT`, `OTHER` |

Tingkat keparahan (`LOW`/`MEDIUM`/`HIGH`) terisi otomatis per jenis bila tidak dikirim klien.

Jenis bertanda **mobile** dikirim oleh aplikasi siswa (Android/iOS), mis. deteksi via
`onPause`/app-switch (`APP_BACKGROUND`), screenshot notification (iOS) / `MediaStore`
listener (Android) (`SCREENSHOT_TAKEN`), `MediaProjection`/ReplayKit (`SCREEN_RECORDING`),
pemeriksaan root/jailbreak, dan ciri emulator. Jenis web (`RIGHT_CLICK`, `DEVTOOLS_OPEN`,
`PAGE_RELOAD`, `PAGE_LEAVE_ATTEMPT`) tidak dikirim dari aplikasi mobile. Contoh request mobile:

```jsonc
// POST /api/student/participants/{participantId}/violations — siswa pindah aplikasi
{ "type": "APP_BACKGROUND", "durationMs": 8500,
  "metadata": { "platform": "android", "model": "SM-A032F", "osVersion": "Android 13" } }
```

## Utilitas

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/health` | PUBLIK | Status API dan konektivitas database. |

## Pembatasan laju

| Endpoint | Batas |
|---|---|
| `/api/auth/login`, `/api/auth/token` | 20 per IP dan 8 per akun / 5 menit |
| `/api/auth/refresh` | 30 per IP dan 20 per user / 5 menit |
| `/api/auth/forgot-password` | 10 per IP dan 3 per email / 15 menit |
| `/api/auth/reset-password` | 20 per IP / 15 menit |
| `/api/student/quizzes/join` | 15 per siswa / 5 menit |
| `.../answers` (autosave) | 30 per peserta / menit |
| `.../violations` | 120 per peserta / menit |
| `.../heartbeat` | 30 per peserta / menit |
| `.../questions`, `.../result` | 30-60 per peserta / menit |
| `/api/quizzes/{id}/monitor` (polling) | 120 per guru / menit |
| `/api/quizzes/{id}/monitor/stream` (SSE) | 10 per user / 5 menit, maks 12 stream aktif per quiz |
| `/api/quizzes/{id}/export` | 20 per user / 15 menit |

Batas dihitung lewat Redis bila `REDIS_URL` diset (akurat lintas instance), selain itu in-memory per proses. Melebihi batas membalas `429 RATE_LIMITED`.

---

# Lampiran: detail request/response per endpoint

## Konvensi bersama

**Selubung respons.** Semua JSON memakai satu bentuk:

```jsonc
// sukses
{ "success": true, "data": { }, "meta": { "page": 1, "perPage": 20, "total": 57, "totalPages": 3 } }
// `meta` hanya ada pada endpoint berpaginasi.

// gagal
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": { "email": "Format email tidak valid" } } }
```

**Kode error & status HTTP**

| Code | HTTP | Arti |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Body/query tidak lolos skema Zod (`details` = peta field → pesan) |
| `UNAUTHORIZED` | 401 | Belum login / token kedaluwarsa / session dicabut |
| `FORBIDDEN` | 403 | Role tidak cukup, bukan pemilik data, atau CSRF hilang/salah |
| `NOT_FOUND` | 404 | Tidak ditemukan — termasuk ID non-UUID yang ditolak dini |
| `CONFLICT` | 409 | Keunikan terlanggar, status machine menolak aksi, bentrok jadwal |
| `UNPROCESSABLE` | 422 | Kondisi bisnis menolak (quiz belum mulai, sesi ditutup, berkas salah) |
| `RATE_LIMITED` | 429 | Melebihi batas laju; pesan memuat detik tunggu |
| `SIGNATURE_INVALID` | 401 | Tanda tangan HMAC salah/kedaluwarsa/replay/tidak dikirim |
| `PAYLOAD_TOO_LARGE` | 413 | Body JSON > 1 MB (atau > `SIGNATURE_MAX_BODY_BYTES` bila bertanda tangan) |
| `INTERNAL_ERROR` | 500 | Kesalahan tak terduga; pesan generik, detail hanya di log server |

**Parameter paginasi (semua endpoint daftar).** Query: `page` (1-10.000, default 1),
`perPage` (1-100, default 20), `search`, `sortBy` (allowlist per endpoint),
`sortDir` (`asc`/`desc`). Response `meta`: `{ page, perPage, total, totalPages }`.

**Header keamanan** yang dikirim server di semua respons: `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`
(kamera/mikrofon/geolokasi/payment/usb dimatikan), plus `Strict-Transport-Security`
di produksi. CORS: `Access-Control-Allow-Headers` memuat `Content-Type, Authorization,
x-csrf-token, x-signature, x-signature-timestamp, x-signature-nonce, x-signature-key-id`.

**Aturan auth jalur cookie.** Request non-GET wajib `x-csrf-token` (nilai dari
respons login); tanpanya → `FORBIDDEN`. GET tidak pernah butuh CSRF.

---

## Utilitas

### GET /api/health — PUBLIK
Tanpa parameter. Respons 200:
```jsonc
{ "success": true, "data": {
  "status": "healthy",        // "degraded" bila DB tidak terjangkau
  "database": "up",           // "up" | "down"
  "cache": "redis",           // "redis" | "memory" (backend rate limit/nonce/bus)
  "cacheConfigured": true,    // REDIS_URL diset?
  "latencyMs": 3,
  "timestamp": "2026-10-06T04:00:00.000Z"
} }
```

## Auth

### POST /api/auth/login — PUBLIK (jalur cookie web)
```jsonc
// request
{ "email": "admin@smpn5.sch.id", "password": "Admin#12345" }
```
200 + menyetel cookie `exam_session` (httpOnly, SameSite=Lax, Secure di produksi):
```jsonc
{ "success": true, "data": {
  "user": { "id": "…uuid…", "email": "…", "fullName": "…", "role": "ADMIN",
            "avatarUrl": null, "mustChangePassword": false },
  "session": { "expiresAt": "2026-10-06T16:00:00.000Z", "csrfToken": "…" }
} }
```
Gagal: `401 UNAUTHORIZED` ("Email atau password salah" — samapun kasusnya: email
tak terdaftar maupun password salah, durasi pun disamakan), `403` akun nonaktif,
`429`.

### POST /api/auth/token — PUBLIK (jalur JWT mobile/API)
```jsonc
// request — deviceId opsional, mengikat refresh token ke perangkat
{ "email": "siswa20251000@smpn5.sch.id", "password": "Siswa#12345", "deviceId": "android-123" }
```
```jsonc
{ "success": true, "data": {
  "user": { "id": "…", "email": "…", "fullName": "…", "role": "STUDENT",
            "avatarUrl": null, "mustChangePassword": true },
  "tokens": { "tokenType": "Bearer", "accessToken": "eyJ…", "refreshToken": "eyJ…",
              "expiresIn": 1800, "refreshExpiresAt": "2026-11-05T04:00:00.000Z" }
} }
```
Refresh token = JWT yang membungkus id baris di tabel `refresh_tokens`; nilai
opaque disimpan sebagai hash SHA-256. Gunakan access sebagai
`Authorization: Bearer <token>`.

### POST /api/auth/refresh — PUBLIK
```jsonc
{ "refreshToken": "eyJ…" }
```
200: sama seperti blok `tokens` di atas. Rotasi: token lama dicabut & diganti
(`replaced_by_id`). Token yang sudah terpakai dikirim ulang → dianggap curian:
**seluruh** refresh token user dicabut, `401`. Nonaktif user → `403`.

### POST /api/auth/logout — SEMUA
Body opsional; jalur cookie boleh tanpa CSRF (kegagalan CSRF tidak membuat user
mengira sudah keluar padahal belum — keputusan sadar, lihat komentar kode).
```jsonc
{ "refreshToken": "…",        // cabut satu refresh token (mobile)
  "allDevices": true }         // cabut semua session + refresh token user ini
```
200 `{ "message": "Berhasil keluar" }`. Access token JWT tetap berlaku sampai TTL
(30 menit) — sifat stateless JWT.

### GET /api/auth/me — SEMUA
```jsonc
{ "success": true, "data": {
  "id": "…", "email": "…", "fullName": "…", "role": "TEACHER",
  "nis": null, "nip": "1985…", "phone": null, "gender": null, "avatarUrl": null,
  "isActive": true, "mustChangePassword": false, "lastLoginAt": "…", "createdAt": "…",
  "classrooms": [ { "id": "…", "name": "7A", "gradeLevel": 7, "academicYear": "2025/2026" } ],
  "authStrategy": "jwt"        // "jwt" | "session"
} }
```

### POST /api/auth/forgot-password — PUBLIK
`{ "email": "…" }` — **selalu** 200 dengan pesan generik (anti user-enumeration):
```jsonc
{ "message": "Jika email terdaftar, tautan reset password telah dikirim" }
```
Satu tautan aktif per user (permintaan sebelumnya dibatalkan). Development: URL
reset dicetak ke log server; produksi wajib integrasi SMTP.

### POST /api/auth/reset-password — PUBLIK
```jsonc
{ "token": "…", "password": "PasswordBaru1" }   // password: min 8, huruf+angka, maks 72
```
Sukses → ganti hash + **cabut seluruh session & refresh token** user.
Token tak valid/kedaluwarsa/terpakai → `422 UNPROCESSABLE`.

### POST /api/auth/change-password — SEMUA
```jsonc
{ "currentPassword": "Lama123", "newPassword": "Baru1234" }
```
Syarat: password lama benar, baru ≠ lama. Session aktif ini tetap hidup; session
lain & seluruh refresh token dicabut.

## Dashboard

### GET /api/dashboard/overview — SEMUA (bentuk ikut role)
```jsonc
// ADMIN — agregat sekolah
{ "welcome": {…}, "stats": { "totalStudents": 320, "totalTeachers": 14,
    "quizzesByStatus": {…}, … },
  "recentQuizzes": [ {…kartu quiz, createdBy…} ], "upcomingQuizzes": [ … ] }

// TEACHER — hanya data milik sendiri (filter createdById)
{ "welcome": {…}, "stats": { "totalQuestions": 42, "quizzesByStatus": {…}, … },
  "ongoingQuizzes": [ … ], "upcomingQuizzes": [ … ] }

// STUDENT — hanya partisipasi milik sendiri
{ "welcome": {…}, … }
```

## Manajemen pengguna (list item `users`)

Objek pengguna (select tetap — `passwordHash` tak pernah keluar):
```jsonc
{ "id": "…", "email": "…", "fullName": "…", "role": "STUDENT", "nis": "20251001",
  "nip": null, "phone": null, "gender": "L", "avatarUrl": null,
  "isActive": true, "mustChangePw": true, "lastLoginAt": "…", "createdAt": "…",
  "classrooms": [ { "id": "…", "name": "7A", "gradeLevel": 7, "academicYear": "2025/2026" } ] }
```

### GET /api/users — GURU/ADMIN
Filter query tambahan: `role` (`ADMIN|TEACHER|STUDENT`), `classroomId` (uuid),
`isActive` (`"true"|"false"`), `search` (nama/email/NIS/NIP).

### POST /api/users — ADMIN
Body mengikuti role (discriminated union — field salah role ditolak 422):
```jsonc
// siswa: nis wajib, classroomId opsional; tanpa password => password default = NIS, mustChangePw
{ "role": "STUDENT", "fullName": "Andi Pratama", "email": "andi@smpn5.sch.id",
  "nis": "20251234", "classroomId": "…uuid…" }
// guru/admin: nip wajib
{ "role": "TEACHER", "fullName": "Budi Santoso", "email": "budi@smpn5.sch.id",
  "nip": "198503152010011002", "password": "opsional" }
```
201 → objek pengguna. Benturan keunikan email/NIS/NIP → `409 CONFLICT`.

### GET/PATCH/DELETE /api/users/{id}
- GET — GURU/ADMIN. Detail + `summary` statistik.
- PATCH — ADMIN. Field whitelist: `email, fullName, phone, gender, avatarUrl,
  nis, nip, classroomId, isActive, password`. Penolakan konsistensi role:
  `nis` hanya untuk STUDENT (`422`), `nip` tidak untuk STUDENT (`422`).
  Ganti password atau `isActive=false` → session & refresh token user dicabut
  (kecuali session yang dipakai request ini). Tak bisa menonaktifkan diri sendiri.
- DELETE — ADMIN. Soft delete = nonaktifkan + cabut semua akses; 409 jika
  mencoba menonaktifkan diri sendiri via endpoint ini.

### POST /api/users/import — ADMIN (multipart)
```
POST /api/users/import?role=STUDENT&upsert=true
Content-Type: multipart/form-data
  file=<users.csv|xlsx>            # kolom: nama, email, nis|nip, [password], [jenis_kelamin], [telepon], [kelas]
  defaultPassword=Ganti123         # FIELD body, BUKAN query (kredensial tak boleh masuk URL/log)
```
200:
```jsonc
{ "success": true, "data": {
  "totalRows": 120, "successRows": 118, "failedRows": 2,
  "errors": [ { "row": 7, "message": "Kelas \"9Z\" tidak ditemukan",
                "data": { "nama": "…", "password": "[diraedaksi]" } } ],
  "importJobId": "…" } }
```
Batas: berkas ≤ 5 MB, ≤ 5.000 baris, error dibatasi 200 entri pertama. Format
berkas dideteksi dari isi (magic bytes zip = xlsx), bukan dari nama. Baris dengan
kolom `password` saat `upsert=true` mengganti password DAN mencabut akses user
tersebut.

### GET /api/users/template — ADMIN
Query `role`, `format` (`xlsx|csv`). Respons = biner unduhan template.

## Master data

### Subjects — GET/POST `/api/subjects`, GET/PATCH/DELETE `/api/subjects/{id}`
```jsonc
{ "id": "…", "code": "MTK", "name": "Matematika", "isActive": true, "createdAt": "…",
  "updatedAt": "…", "_count": { "questions": 15, "quizzes": 3 } }
```
POST/PATCH/DELETE = ADMIN; GET = GURU/ADMIN. PATCH hanya field yang dikirim
(`code`/`name`), kosong → 422. DELETE = soft delete (nonaktif) — 422 bila diminta
hapus permanen. Bentrok `code` → 409.

### Classrooms — GET/POST `/api/classrooms`, GET/PATCH/DELETE `/api/classrooms/{id}`
```jsonc
{ "id": "…", "name": "7A", "gradeLevel": 7, "academicYear": "2025/2026",
  "isActive": true, "homeroomTeacher": { "id": "…", "fullName": "…", "email": "…" },
  "_count": { "enrollments": 10 } }
```
POST: `name, gradeLevel (7-9), academicYear, homeroomId` (wali wajib role
TEACHER → 422 jika bukan). Bentrok `name+academicYear` → 409. DELETE ditolak (409)
bila kelas masih jadi target quiz `SCHEDULED/ONGOING`.

### Classrooms students — GET/POST/DELETE `/api/classrooms/{id}/students`
GET daftar siswa kelas itu; POST `{ "studentIds": ["…uuid…"] }` (semua id wajib
role STUDENT, validasi jumlah → 422; transaksi, idempoten `skipDuplicates`);
DELETE body sama = keluarkan enrollment. POST/DELETE = ADMIN.

## Bank soal

### GET /api/questions — GURU/ADMIN
Item list **tidak memuat opsi/kunci** (hanya `_count.options`):
```jsonc
{ "id": "…", "type": "MULTIPLE_CHOICE", "difficulty": "MEDIUM", "gradeLevel": 7,
  "text": "Hasil dari 15 + 27 adalah …", "points": 1, "tags": ["bilangan"],
  "isActive": true, "subject": { "id": "…", "code": "MTK", "name": "Matematika" },
  "createdBy": { "id": "…", "fullName": "Budi Santoso" }, "_count": { "options": 4 } }
```
Filter: `subjectId`, `type`, `difficulty`, `search`.

### POST /api/questions — GURU/ADMIN (201)
```jsonc
{ "subjectId": "…", "type": "MULTIPLE_CHOICE", "difficulty": "MEDIUM", "gradeLevel": 7,
  "text": "…", "points": 1, "explanation": "…", "tags": ["bilangan"],
  "options": [ { "label": "A", "text": "32", "isCorrect": false },
               { "label": "B", "text": "42", "isCorrect": true } ] }
```
MULTIPLE_CHOICE/TRUE_FALSE harus tepat 1 opsi benar; MULTIPLE_ANSWER ≥ 2;
SHORT_ANSWER pakai `answerKey` (varian dipisah `|`), tanpa opsi. Aturan label
opsi `A..E`, jumlah 2-6.

### GET/PUT/DELETE /api/questions/{id}
GET — GURU/ADMIN; detail penuh termasuk `isCorrect` & `answerKey` (siswa tak bisa
mencapai endpoint ini). PUT — pemilik/admin (siswa lain 403), ditolak 409 bila
soal dipakai quiz `ONGOING`; opsi dibangun ulang (replace). DELETE — pemilik/
admin; soft delete bila direferensi quiz, hard ditolak 422.

### POST /api/questions/import — GURU/ADMIN | GET /api/questions/template
Konsisten dengan import users (multipart, `file` field; kolom: `mapel`, `type`,
`difficulty`, `text`, `points`, `opsi_a`..`opsi_e`, `jawaban_benar`, `penjelasan`,
`tags`). Batas panjang sel divalidasi per baris sebelum insert.

## Quiz — pengelolaan

### GET/POST /api/quizzes — GURU/ADMIN
List item:
```jsonc
{ "id": "…", "title": "…", "status": "SCHEDULED",
  "effectiveStatus": "SCHEDULED",          // status terkoreksi jadwal
  "joinCode": "K7M2QP",                    // guru hanya menerima quiz miliknya sendiri; scope tidak bisa ditimpa query
  "scheduledStartAt": "…", "scheduledEndAt": "…", "durationMinutes": 45,
  "maxViolations": 3, "shuffleQuestions": true, "startedAt": null, "endedAt": null,
  "createdAt": "…", "subject": {…}, "createdBy": {…}, "classrooms": [ {…} ],
  "questionCount": 5, "participantCount": 30 }
```
**Scoping:** TEACHER hanya melihat quiz miliknya — filter `createdById` query
diabaikan paksa; ADMIN boleh memakai `?createdById=`. Filter: `status`,
`subjectId`, `classroomId`, `from`, `to`, `search` (judul/deskripsi/kode).

POST (201, lahir sebagai `DRAFT`): lihat `createQuizSchema` di atas —
`title, scheduledStartAt, scheduledEndAt, durationMinutes (1-600), classroomIds
(min 1), questions[], maxViolations (0-100, 0=matikan), autoKickOnMax,
shuffleQuestions, shuffleOptions, showResult, passingScore (0-100), subjectId?,
description?`. Validasi server: kelas harus ada & aktif (422), soal ada & aktif
(422), durasi ≤ rentang jadwal (422), joinCode unik (retry 5×).

### GET/PATCH/DELETE /api/quizzes/{id}
GET — pemilik/admin; detail penuh **termasuk opsi `isCorrect`** dan `joinCode`.
PATCH — pemilik/admin; ditolak 409 bila `ONGOING|COMPLETED` (buat duplikat).
`classroomIds` divalidasi keberadaan+aktif sebelum tulis (422); `questions`
replace-all dengan bobot opsional per item; bentrok jadwal diverifikasi ulang
bila quiz `SCHEDULED`. DELETE — dengan peserta → ubah `CANCELLED`
(`{ cancelled: true }`); `ONGOING` → 409; sisanya hard delete.

### GET/PUT /api/quizzes/{id}/questions — pemilik/admin
GET: `{ questions: [ { id, orderIndex, points, question {…opts isCorrect} } ],
totalQuestions, totalPoints }`. PUT: `syncQuizQuestionsSchema` (min 1, `points`
override 1-100); 409 saat `ONGOING`; duplikat `questionId` ditolak 422; mengubah
susunan membatalkan cache payload soal.

### POST /api/quizzes/{id}/publish — pemilik/admin
Hanya `DRAFT` → `SCHEDULED` (409 selain itu). Validasi ulang: soal ≥ 1 (422),
kelas target ≥ 1 (422), jadwal belum lewat (422), bentrok kelas (409 +
`details.conflicts`). Dampak: baris `INVITED` dibuat untuk semua siswa target.
```jsonc
{ "message": "Quiz berhasil dijadwalkan", "status": "SCHEDULED", "invitedParticipants": 30 }
```

### POST /api/quizzes/{id}/start — pemilik/admin
Hanya `SCHEDULED` (409), soal ≥ 1 (422). `ONGOING`; semua `JOINED` → `IN_PROGRESS`
dengan `deadlineAt = now + durationMinutes` (satu `updateMany` atomik). Shuffle
soal di-defer ke load soal pertama per peserta.
```jsonc
{ "message": "Quiz dimulai", "status": "ONGOING", "startedAt": "…",
  "deadlineAt": "…", "startedParticipants": 28 }
```

### POST /api/quizzes/{id}/end — pemilik/admin
Hanya `ONGOING` (409). Peserta `IN_PROGRESS|JOINED` → `ABANDONED` (nilai dari
jawaban tersimpan), quiz → `COMPLETED` + event `quiz.ended`.
```jsonc
{ "message": "Quiz telah diakhiri", "status": "COMPLETED", "endedAt": "…",
  "autoClosedParticipants": 3 }
```

### GET /api/quizzes/{id}/waiting-room — pemilik/admin (desain untuk polling)
```jsonc
{ "quiz": {…}, "summary": { "invited": 30, "joined": 12, "missing": 18, "canStart": true },
  "participants": [ { "participantId": "…", "student": {…}, "status": "JOINED",
                      "joinedAt": "…", "device": {…} } ],
  "joinCode": "K7M2QP" }
```

## Quiz — pelaksanaan & monitoring

### GET /api/quizzes/{id}/monitor — pemilik/admin
Satu baris per peserta + agregat; query konstan (groupBy, bukan per peserta):
```jsonc
{ "quiz": { "id": "…", "title": "…", "status": "ONGOING",
            "effectiveStatus": "ONGOING", "questionCount": 5,
            "maxViolations": 3, "autoKickOnMax": true, "durationMinutes": 45 },
  "summary": { "total": 30, "inProgress": 26, "submitted": 2, "kicked": 1,
               "notJoined": 1, "totalAlerts": 9, "flagged": 1 },
  "participants": [ { "participantId": "…",
      "student": { "id": "…", "fullName": "…", "nis": "…", "avatarUrl": null },
      "status": "IN_PROGRESS", "score": 60.0, "rawPoints": 3, "maxPoints": 5,
      "correctCount": 3, "answeredCount": 4, "totalQuestions": 5, "progressPercent": 80,
      "totalAlerts": 2, "lastAlert": { "type": "TAB_SWITCH", "severity": "HIGH", "detectedAt": "…" },
      "lastAlertAt": "…", "violationCategories": [ { "category": "FOCUS", "label": "Fokus halaman",
            "count": 2, "items": [ { "type": "TAB_SWITCH", "label": "Pindah tab", "count": 2 } ] } ],
      "joinedAt": "…", "startedAt": "…", "deadlineAt": "…", "submittedAt": null,
      "lastSeenAt": "…", "remainingSeconds": 1830, "isStale": false,
      "kickReason": null, "canKick": true } ],
  "serverTime": "…" }
```
Sisi efek: menutup peserta lewat deadline sebelum menyusun tabel (batch atomik).

### GET /api/quizzes/{id}/monitor/stream — SSE (pemilik/admin)
`Content-Type: text/event-stream`. Frame pertama `event: connected`, lalu event
bus (lihat daftar event di atas); komentar `: ping` tiap 20 dtk sebagai keep-alive.
Batas: 10 koneksi baru/user/5 mnt; maks 12 stream aktif per quiz (422 bila penuh —
tutup tab monitoring lain). `maxDuration` 300 dtk; klien reconnect otomatis = aman
karena abort membersihkan listener+interval.

### GET /api/quizzes/{id}/participants/{participantId} — pemilik/admin
```jsonc
{ "participant": { "id": "…", "status": "KICKED", "student": { "…email, classrooms…" },
    "joinedAt": "…", "startedAt": "…", "deadlineAt": "…", "submittedAt": "…",
    "lastSeenAt": "…", "kickedAt": "…", "kickReason": "Menyontek", "kickedBy": {…},
    "device": { "ipAddress": "…", "userAgent": "…", "deviceId": "…" } },
  "result": { "score": 40, "rawPoints": 2, "maxPoints": 5, "correctCount": 2,
              "wrongCount": 2, "unansweredCount": 1, "totalQuestions": 5,
              "passingScore": 70, "isPassed": false },
  "violations": { "total": 3, "lastAt": "…", "maxAllowed": 3,
    "categories": [ …sama seperti monitor… ],
    "timeline": [ { "id": "…", "type": "PASTE_ATTEMPT", "severity": "HIGH",
                    "durationMs": null, "metadata": {…terbatas…}, "screenshotUrl": null,
                    "detectedAt": "…", "label": "Upaya menempel teks", "category": "INPUT" } ] },
  "answers": [ { "id": "…", "questionId": "…", "isCorrect": true, "pointsAwarded": 1,
                 "isFlagged": false, "timeSpentSeconds": 22, "answeredAt": "…",
                 "question": { "text": "…", "type": "MULTIPLE_CHOICE" } } ] }
```
`participantId` harus benar-benar milik quiz di path (cek dua arah → 404).

### POST /api/quizzes/{id}/participants/{participantId}/kick — pemilik/admin
```jsonc
// request
{ "reason": "Membuka tab lain berulang kali" }   // 3-255 karakter, wajib
```
Sukses: pesan + `{ participant: { id, status: "KICKED", score, kickedAt, kickReason } }`.
Peserta sudah terminal → 409 dengan status sebenarnya. Kompetisi dengan submit
ditangani atomik: tidak ada event `participant.kicked` palsu, `409` bila peserta
keburu `SUBMITTED`.

## Quiz — hasil & export

### GET /api/quizzes/{id}/results — pemilik/admin
```jsonc
{ "quiz": { …info + statistik soal (points saja, tanpa kunci)… },
  "statistics": { "participants": 29, "completed": 27, "average": 68.4, "highest": 100,
                  "lowest": 20, "passRate": 0.62, "totalAlerts": 9 },
  "leaderboard": [ { "rank": 1, "student": { "fullName": "…", "nis": "…" },
      "score": 86.67, "totalAlerts": 4,
      "violationCategories": [ { "category": "FOCUS", "label": "Fokus halaman", "count": 3,
          "items": [ { "type": "TAB_SWITCH", "label": "Pindah tab", "count": 3 } ] } ] } ] }
```

### GET /api/quizzes/{id}/export — pemilik/admin
Query: `format` (`xlsx` default | `csv`), `includeViolations` (`true` default),
`includeAnswers` (`false` default). Respons biner
(`Content-Disposition: attachment`, nama berkas disanitasi).
XLSX: sheet Ringkasan, Hasil, Pelanggaran, Jawaban (opsional). CSV: sheet Hasil
saja; sel teks yang diawali `= + - @` diberi prefix `'` (anti formula injection
saat guru membuka CSV di Excel). Audit `quiz.export` dicatat.

## Sisi siswa

### POST /api/student/quizzes/join — SISWA
```jsonc
// request
{ "joinCode": "k7m2qp", "deviceId": "android-123" }   // case-insensitive, 4-10 char
```
200:
```jsonc
{ "participantId": "…", "status": "JOINED",           // atau IN_PROGRESS bila sudah ONGOING
  "joinedAt": "…", "startedAt": null, "deadlineAt": null, "remainingSeconds": null,
  "totalViolations": 0,
  "quiz": { "id": "…", "title": "…", "status": "SCHEDULED", "durationMinutes": 45,
            "maxViolations": 3, "questionCount": 5, "shuffleOptions": true,
            "scheduledEndAt": "…" },
  "serverTime": "…" }
```
Penolakan: 404 kode salah; 422 DRAFT/selesai/jadwal lewat; 403 bukan siswa di
kelas target; 409 sudah selesai/dikeluarkan. `deadlineAt` dipotong agar tidak
melewati `scheduledEndAt`.

### GET /api/student/participants/{participantId}/questions — SISWA (milik sendiri)
Tanpa `isCorrect`/`answerKey`/`explanation` — selamanya. Urutan terkunci per
peserta (`questionOrder`); opsi diacak per muat bila `shuffleOptions`.
```jsonc
{ "participantId": "…", "quiz": { "id": "…", "title": "…", "durationMinutes": 45, "maxViolations": 3 },
  "deadlineAt": "…", "remainingSeconds": 2400, "totalViolations": 1,
  "totalQuestions": 5, "answeredCount": 2,
  "questions": [ { "number": 1, "quizQuestionId": "…", "questionId": "…",
      "type": "MULTIPLE_CHOICE", "text": "…", "imageUrl": null, "points": 1,
      "options": [ { "id": "…", "label": "A", "text": "…", "imageUrl": null } ],
      "savedAnswer": { "selectedOptionId": "…", "selectedOptionIds": [],
                       "textAnswer": null, "isFlagged": false } } ],
  "serverTime": "…" }
```

### POST /api/student/participants/{participantId}/answers — SISWA
Satu atau banyak (≤ 200) jawaban; upsert idempoten (retries aman):
```jsonc
// request
{ "answers": [ { "questionId": "…", "selectedOptionId": "…" },
               { "questionId": "…", "selectedOptionIds": ["…","…"] },
               { "questionId": "…", "textAnswer": "42", "isFlagged": true,
                 "timeSpentSeconds": 30 } ] }
// respons
{ "saved": 3, "rejected": [ { "questionId": "…", "message": "Opsi jawaban tidak valid" } ],
  "answeredCount": 5, "remainingSeconds": 1800, "serverTime": "…" }
```
Penilaian server-side penuh (bobot dari `quizQuestion.points`). Tulis ditolak
(`422`) bila sesi sudah terminal/kuis selesai/deadline lewat — guard atomik di
dalam transaksi yang sama dengan upsert.

### POST /api/student/participants/{participantId}/violations — SISWA
Tunggal atau batch (≤ 50 per request, body ≤ 128 KB):
```jsonc
// request
{ "type": "TAB_SWITCH", "durationMs": 4200,
  "metadata": { "hiddenAt": "2026-10-06T04:11:04.000Z" },   // ≤20 kunci, primitif, ≤2KB
  "screenshotUrl": "https://…",                              // wajib http/https
  "detectedAt": "2026-10-06T04:11:00.000Z" }                 // jam klien tak dipercaya:
                                                              // masa depan => now,
                                                              // lebih awal dari mulai sesi => awal sesi
// respons
{ "recorded": 1, "totalViolations": 3, "maxViolations": 3, "remainingAllowance": 0,
  "warningLevel": "EXCEEDED",          // NORMAL | FINAL_WARNING | EXCEEDED
  "disqualified": true,
  "message": "Anda didiskualifikasi karena melewati batas 3 pelanggaran" }
```
Masih boleh dicatat beberapa detik setelah submit (event datang terlambat);
sesi `KICKED/DISQUALIFIED/ABANDONED` → 422.

### POST /api/student/participants/{participantId}/heartbeat — SISWA
```jsonc
// request (opsional)
{ "currentQuestionIndex": 2 }
// respons saat aktif
{ "status": "IN_PROGRESS", "active": true, "quizStatus": "ONGOING",
  "totalViolations": 1, "maxViolations": 3, "deadlineAt": "…",
  "remainingSeconds": 1799, "serverTime": "…" }
// respons saat sesi sudah ditutup / waktu habis
{ "status": "ABANDONED", "active": false, "remainingSeconds": 0,
  "message": "Waktu pengerjaan habis. Jawaban Anda otomatis dikumpulkan", "serverTime": "…" }
```
Deadline server yang memutuskan, bukan jam perangkat. Body tidak valid diabaikan
(heartbeat tetap jalan).

### POST /api/student/participants/{participantId}/submit — SISWA
```jsonc
// request (jawaban terakhir opsional disertakan; telat pun tetap diterima => ABANDONED)
{ "answers": [ { "questionId": "…", "selectedOptionId": "…" } ], "reason": "MANUAL" } // MANUAL|TIMEOUT
// respons
{ "participantId": "…", "status": "SUBMITTED", "submittedAt": "…",
  "quiz": { "id": "…", "title": "…" }, "totalViolations": 2,
  "message": "Jawaban berhasil dikumpulkan",
  "result": null }                     // objek skor hanya bila showResult guru
```
Sudah terminal → 409; belum `IN_PROGRESS` → 422.

### GET /api/student/participants/{participantId}/result — SISWA (milik sendiri)
Gerbang berjenjang: (1) peserta harus selesai; (2) `showResult` guru; (3) **kunci
pembahasan hanya keluar setelah quiz `COMPLETED`/jadwal lewat** — selama quiz
masih `ONGOING` siswa yang submit awal hanya dapat skornya (`review: null`) agar
kunci tak tersebar ke yang masih mengerjakan.
```jsonc
{ "participantId": "…", "status": "SUBMITTED",
  "quiz": { "id": "…", "title": "…", "subject": {…}, "questionCount": 5, "passingScore": 70 },
  "startedAt": "…", "submittedAt": "…", "kickReason": null,
  "violations": { "total": 2, "categories": [ … ] },
  "result": { "score": 86.67, "rawPoints": 13, "maxPoints": 15, "correctCount": 4,
              "wrongCount": 1, "unansweredCount": 0, "isPassed": true },
  "review": [ { "question": { "text": "…", "type": "…", "explanation": "…" },
                "isCorrect": true, "pointsAwarded": 3, "textAnswer": null,
                "selectedOptionId": "…",
                "options": [ { "id": "…", "label": "A", "text": "…", "isCorrect": false } ] } ] }
```
Atau: `{ "result": null, "message": "Nilai belum dipublikasikan oleh pengajar" }`,
atau `{ "result": {…}, "review": null, "message": "Pembahasan dan kunci jawaban baru dibuka setelah quiz berakhir" }`.

## Event SSE

`connected` (frame pertama, berisi `quizId/status/at`), `quiz.started`,
`quiz.ended`, `participant.joined`, `participant.started`, `participant.submitted`
(`reason: TIMEOUT|MANUAL|<enum>`), `participant.kicked` (`reason`, `kickedBy`),
`participant.disqualified` (`totalViolations`, `maxViolations`),
`participant.heartbeat` (`currentQuestionIndex`), `violation.recorded`
(`type/label/category/severity/count/totalViolations`). Payload `at` = ISO time
server. Event tidak membawa token; hanya guru pemilik/admin yang menerima.

## Multi-instance & cache

Bila `REDIS_URL` diset: rate limiter, nonce signature, dan bus event SSE bekerja
lintas instance (akurat & konsisten); `cache` pada `/api/health` melaporkan
`"redis"`. Tanpa Redis (atau Redis mati) semua fallback ke memori per proses —
akurat untuk satu instance. Koneksi Redis yang putus tidak pernah membuat request
gagal (fail-fast + fallback).
