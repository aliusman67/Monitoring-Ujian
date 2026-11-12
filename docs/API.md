# Daftar endpoint

> **Mau langsung coba endpoint?** Jalankan server lalu buka **`/docs`**
> (Swagger UI interaktif, baca dari `GET /api/docs/openapi.json`). **Khusus
> admin** — halaman dan JSON-nya menolak sesi anonim (401) dan role lain (403).
> Dokumen ini adalah referensi naratif pelengkapnya; spec field-level untuk
> Swagger ada di `src/lib/openapi.ts` — perbarui keduanya saat mengubah endpoint.
> Kontrak ringkas untuk frontend web: `docs/WEB_CONTRACT.md`.

Base URL pengembangan: `http://localhost:3000`

Kolom **Akses**: `ADMIN`, `GURU`, `SISWA`, `SEMUA` (siapa pun yang sudah login), `PUBLIK`.
`GURU/ADMIN` pada quiz & bank soal berarti **pemilik atau admin** — guru lain
ditolak `403` (`assertOwnerOrAdmin`).

Aturan bentuk yang berlaku di seluruh API sejak migrasi skema (DBML):

- **ID integer** (auto-increment) di path, body, query, maupun respons.
  Tidak ada lagi UUID/string id — kecuali `answerId` pada endpoint grading yang
  dikirim sebagai **string** (id `quiz_answers` bertipe BigInt).
- **Enum lowercase** di mana pun: role `admin|guru|siswa`, status quiz
  `draft|scheduled|ongoing|completed|cancelled`, status peserta
  `invited|joined|in_progress|submitted|timed_out|kicked|terminated|absent`,
  tipe soal `multiple_choice|essay` — `essay` hanya untuk data lama; **pembuatan
  dan impor soal baru hanya `multiple_choice`** (`essay` ⇒ `422`). (Kode jenis pelanggaran tetap string
  UPPERCASE seperti `TAB_SWITCH` karena kini menjadi data tabel
  `violation_types`, bukan enum.)
- Parameter id yang bukan angka positif ditolak dini dengan `404 NOT_FOUND`
  (`assertId`), bukan error 500.

Semua endpoint menerima kedua jalur auth — cookie session maupun
`Authorization: Bearer`. Request yang mengubah data lewat cookie session wajib
menyertakan header `x-csrf-token` (dari cookie `exam_csrf` / respons login).

## Tanda tangan request (HMAC-SHA256) — mekanisme

Sebagai lapisan DI ATAS auth, endpoint sensitif *dapat* diwajibkan memakai
**tanda tangan request** agar payload tidak bisa diubah (tamper) di tengah jalan
dan tidak bisa diulang (replay). Auth menjawab *siapa* pengirim; signature
menjawab *apakah request ini utuh, baru, dan benar-benar dikirim aplikasi yang
sah*.

> **Status implementasi (update 2026-11-03):** penegakan kini **aktif** —
> `requireAuth()` (`src/lib/auth.ts`) memanggil `assertSignedRequest` untuk
> SETIAP endpoint terautentikasi; mode menentukan siapa yang wajib tanda tangan
> (lihat tabel). Sebelumnya `SIGNATURE_ENFORCE` adalah kode mati (tidak ada
> route pemanggil). Aplikasi mobile juga sudah mengirim signature:
> `mobile-quiz/src/lib/signature.ts` (pure JS, kanonik `v1` identik —
> terverifikasi silang vs `node:crypto` dan vs server live) dikirim bila build
> menyetel `EXPO_PUBLIC_SIGNATURE_SECRET`. Portal web (jalur cookie) tidak
> mengirim signature dan memang dibebaskan oleh mode `jwt`.

Dikonfigurasi lewat environment (lihat `.env.example` / `README.md`):

| `SIGNATURE_ENFORCE` | Perilaku |
|---|---|
| `off` (default dev) | Tidak diperiksa sama sekali |
| `warn` | Header opsional; yang salah/replay **dicatat ke log** tanpa menolak — untuk rollout bertahap |
| `jwt` | **Wajib** untuk jalur `Authorization: Bearer` (mobile/API); jalur cookie web dibebaskan |
| `all` | Wajib untuk semua request pada endpoint yang dipasangi |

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
- `nonce` sudah pernah terlihat dalam window → **ditolak** (replay). Nonce disimpan lintas-instance lewat Redis (`SET NX`) bila `REDIS_URL` diset, selain itu in-memory.
- HMAC tidak cocok (mis. body/query/header diubah setelah ditandatangani) → `SIGNATURE_INVALID` (401).

Bantu klien memakai `src/lib/signature-client.ts` (`signedFetch` / `buildSignatureHeaders`).

> **Catatan realistis:** secret di bundle browser dapat diekstraksi, jadi pada
> jalur web signature memberi nilai **anti-replay dan anti-tamper MITM**, bukan
> pertahanan terhadap pemilik perangkat. Untuk anti-cheat serius, aktifkan
> `SIGNATURE_ENFORCE=jwt` dengan aplikasi mobile yang menyimpan secret di
> Keychain/Keystore. Deteksi pelanggaran tetap indikator, bukan bukti mutlak.

## Auth

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | PUBLIK | Login jalur web — **admin/guru saja**; siswa ditolak `403` (login siswa hanya via `/api/auth/token`). Menyetel cookie session, membalas `csrfToken`. |
| POST | `/api/auth/token` | PUBLIK | Login jalur mobile/API. Membalas access + refresh token. |
| POST | `/api/auth/refresh` | PUBLIK | Tukar refresh token (rotasi, deteksi penggunaan ulang). |
| POST | `/api/auth/logout` | SEMUA | Keluar. Body opsional `{ refreshToken, allDevices }`. |
| GET | `/api/auth/me` | SEMUA | Profil pengguna aktif. |
| POST | `/api/auth/forgot-password` | PUBLIK | Minta tautan reset. Selalu membalas sukses. |
| POST | `/api/auth/reset-password` | PUBLIK | Setel password baru dengan token dari tautan reset. |
| POST | `/api/auth/change-password` | SEMUA | Ganti password sendiri. |
| POST | `/api/users/{id}/reset-session` | GURU/ADMIN | Akhiri seluruh sesi login **siswa** (web & mobile) — aturan satu sesi aktif. |

Login menerima **`identifier`** — username ATAU **NIP guru** (dicocokkan dari
kolom `guru.nip`; username siswa = NIS). Login via email belum dibutuhkan,
jadi email tidak diterima sebagai identifier.

```jsonc
// POST /api/auth/login
{ "identifier": "admin", "password": "Admin#12345" }

// POST /api/auth/token  (tambahkan deviceId untuk klien mobile)
{ "identifier": "20251010", "password": "Siswa#12345", "deviceId": "android-123" }
```

### Satu sesi aktif per siswa

Berlaku **hanya untuk role siswa**, pada jalur login yang tersedia bagi siswa:
`/api/auth/token` (mobile). Login web (`/api/auth/login`) tidak melayani siswa
— ditolak `403` — dan sesi cookie web siswa yang masih hidup dicabut otomatis
oleh `resolveSession`. Guru dan admin tidak berubah.

- **Sesi aktif** = sesi cookie (`sessions`) atau refresh token (`auth_sessions`)
  yang belum dicabut/kedaluwarsa **dan** punya aktivitas dalam
  `STUDENT_SESSION_IDLE_SECONDS` terakhir (default 300).
- **Heartbeat**: setiap request terautentikasi siswa menghitung sebagai
  aktivitas — heartbeat ujian (15 dtk), autosave, polling, `GET /api/auth/me`.
  Access token kini membawa klaim `sid` (id `auth_sessions`); jalur cookie
  memakai `last_activity_at`. Aplikasi yang ditutup berhenti mengirim → sesinya
  kedaluwarsa sendiri setelah jendela lewat. **Klien mobile sebaiknya melakukan
  request ringan (mis. `GET /api/auth/me`) minimal tiap 60 dtk saat di depan
  layar** agar sesi tidak diambil alih perangkat lain.
- **Login kedua ditolak** selama sesi lain aktif:
  ```jsonc
  // 409
  { "success": false, "error": { "code": "SESSION_ACTIVE",
    "message": "Akun ini sedang aktif di perangkat lain. …",
    "details": { "retryAfterSeconds": 240,
      "device": "Chrome di Windows",          // label kasar dari user agent; tanpa IP/UA mentah
      "lastActiveAt": "2026-10-06T02:12:00.000Z" } } }
  ```
  Pengecualian (dianggap perangkat yang sama): login mobile dengan `deviceId`
  yang sama dengan sesi aktif. (Pengecualian cookie web tidak berlaku lagi
  karena siswa tidak login lewat web.)
- **Login berhasil mencabut semua sesi siswa yang lain.** Access token dari
  sesi yang dicabut langsung ditolak `401` (cache validitas ≤ 30 dtk per
  instance). Refresh token-nya dibalas
  `401 { details: { reason: "superseded" | "reset" } }` **tanpa** memicu
  deteksi reuse (sesi baru tidak ikut dicabut).
- **Reset oleh guru/admin**: `POST /api/users/{id}/reset-session` (tombol
  "Reset Sesi Login" di drawer peserta halaman monitor, dan "Reset sesi" di
  Manajemen Pengguna). Target harus siswa (`422` selain itu).
- **Logout Bearer siswa** tanpa `refreshToken` ikut mencabut sesi `sid`-nya.
- Catatan: `change-password` lewat Bearer mencabut seluruh refresh token
  (perilaku lama), sehingga token siswa ber-`sid` ikut mati — klien wajib
  login ulang dengan password baru (sama seperti alur web).
- Keterbatasan: access token yang terbit sebelum rotasi refresh tetap sah
  sampai TTL-nya habis (≤ `ACCESS_TOKEN_TTL_MINUTES`), seperti sebelumnya.
  Token lama tanpa klaim `sid` tidak menjadi heartbeat.

## Dashboard

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/dashboard/overview` | SEMUA | Kartu ringkasan + quiz berjalan/mendatang, bentuk ikut role. |

## Manajemen pengguna

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/users` | ADMIN | Daftar + pencarian nama/username/email/NIS/NIP, filter `role`, `status`, `classId`. |
| POST | `/api/users` | ADMIN | Buat pengguna. Field wajib mengikuti role. |
| GET | `/api/users/{id}` | ADMIN | Detail pengguna. |
| PATCH | `/api/users/{id}` | ADMIN | Ubah data, password, kelas (`classId`), atau `status`. |
| DELETE | `/api/users/{id}` | ADMIN | Nonaktifkan (soft). `?hard=true` menolak 409 bila ada riwayat ujian. |
| POST | `/api/users/import` | ADMIN | Import CSV/Excel. Query: `role`, `upsert`. Multipart field: `file`, `defaultPassword` (wajib). |
| GET | `/api/users/template` | ADMIN | Unduh template import. Query: `role`, `format`. |

```jsonc
// POST /api/users — siswa
{ "role": "siswa", "name": "Andi Pratama", "username": "20251234",
  "email": "andi@smpn5.sch.id", "password": "Siswa#12345",
  "nis": "20251234", "classId": 3, "gender": "L" }

// POST /api/users — guru
{ "role": "guru", "name": "Budi Santoso", "email": "budi@smpn5.sch.id",
  "nip": "198503152010011002", "password": "Guru#12345" }
```

Password **wajib** pada create (tidak ada lagi default = NIS). Role di luar
siswa tidak boleh membawa `classId` (422). `username` default = `nis`/`nip`.

Parameter daftar yang berlaku umum: `page`, `perPage` (maks 100), `search`,
`sortBy`, `sortDir`.

## Kelas & tahun ajaran

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET / POST | `/api/academic-years` | ADMIN | Daftar (dengan `classCount`) dan buat tahun ajaran (`name` format `YYYY/YYYY`). |
| PATCH | `/api/academic-years/{id}/activate` | ADMIN | Aktifkan satu tahun ajaran (yang lain otomatis nonaktif). |
| GET | `/api/classes` | GURU/ADMIN | Daftar kelas (filter `academicYearId`, `status`) — guru butuh ini untuk memilih target kelas di wizard quiz. |
| GET | `/api/classes/{id}` | GURU/ADMIN | Detail (`studentCount`). |
| PATCH | `/api/classes/{id}` | ADMIN | Ubah `{ name?, status? }`. Tidak ada DELETE — pakai `status: "inactive"`. |
| GET | `/api/classes/{id}/students` | GURU/ADMIN | Roster kelas (dipakai wizard quiz saat memilih siswa individu). |
| POST / DELETE | `/api/classes/{id}/students` | ADMIN | Daftarkan `{ studentIds: number[], replaceExisting? }` (id = id tabel `siswa`; default `replaceExisting=true` memindah dari kelas lain di tahun ajaran sama), keluarkan via `?studentId=`. |

`classrooms` **tidak ada lagi** — digantikan `classes` (per tahun ajaran).
Mata pelajaran kembali sebagai master data **read-only** `GET /api/subjects`
(diisi seeder) yang menempel pada kelompok soal lewat `question_groups.subject_id`
(nullable). Quiz tidak menyimpan mapel sendiri: field `subjects` pada respons
quiz diturunkan dari snapshot soal → soal bank → kelompok → mapel (daftar unik,
kosong bila tidak ada; soal bank yang sudah dihapus tidak berkontribusi).

## Bank soal

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/subjects` | GURU/ADMIN | Daftar mata pelajaran `[{ id, name }]` (master dari seeder, read-only). |
| GET / POST | `/api/question-groups` | GURU/ADMIN | Daftar & buat judul ujian / kelompok soal (`subjectId` opsional; respons memuat `questionCount`). |
| GET / PATCH / DELETE | `/api/question-groups/{id}` | GURU/ADMIN (modify: pemilik/admin) | Detail, ubah `{ title?, description?, status?, subjectId? }`, hapus (409 bila masih berisi soal — arsipkan via `status: "archived"`). |
| GET | `/api/questions` | GURU/ADMIN | Daftar + pencarian isi soal, filter `groupId`, `type`. |
| POST | `/api/questions` | GURU/ADMIN | Buat soal beserta opsinya — **hanya tipe `multiple_choice`; `essay` ⇒ 422.** |
| GET | `/api/questions/{id}` | GURU/ADMIN | Detail soal termasuk kunci jawaban. |
| PUT | `/api/questions/{id}` | GURU/ADMIN | Ganti penuh soal + opsi. Konversi MC → esai ditolak (422); esai lama tetap dapat diedit. Quiz terpublish tidak terpengaruh (punya snapshot). |
| DELETE | `/api/questions/{id}` | GURU/ADMIN | Hapus dari bank. Snapshot quiz tetap utuh. |
| POST | `/api/questions/import/preview` | GURU/ADMIN | Pratinjau dry-run import (tanpa write). |
| POST | `/api/questions/import` | GURU/ADMIN | Import CSV/Excel. `groupId` kanonik di form-data; query hanya fallback. Baris bertipe esai DITOLAK per baris. |
| GET | `/api/questions/template` | GURU/ADMIN | Unduh template import. Query: `format`. |
| POST | `/api/uploads/question-image` | GURU/ADMIN | Unggah gambar soal (multipart `file`). Balas `{ url }` untuk `imageUrl`. |
| GET | `/api/uploads/questions/{file}` | PUBLIK | Sajikan gambar terunggah. Cache `immutable`; nama token acak. |

**Rich text isi soal:** `content` disimpan sebagai teks polos dengan subset
markup yang dihasilkan toolbar editor (dan dirender `<RichText/>` di web):
\`**tebal**\`, \`*miring*\`, \`__garis bawah__\`, \`- daftar\` (baris berprefix),
\`$rumus$\` / \`\\`kode\\`\`, \`[label](https://…)\` (hanya skema http/https;
\`javascript:\` dan HTML mentah jadi teks literal — anti-XSS). Marker tak
berpasangan = literal. Laporan/ekspor (xlsx/csv/pdf) menampilkan teks mentah.

**Gambar soal:** JANGAN kirim base64/data URL di `imageUrl` — selalu unggah
file dulu ke `/api/uploads/question-image` (browser sebaiknya sudah
resize ≤1600px + kompres WebP iteratif hingga ≤500 KB), lalu simpan URL yang
dibalaskan. Server memvalidasi magic bytes (PNG/JPG/WEBP/GIF), menolak SVG,
batas `UPLOAD_MAX_BYTES` (default **500 KB** — optimasi server; file mentah
guru boleh sampai ±20 MB karena kompresi terjadi di klien), menyimpan ke
disk `UPLOAD_DIR`, dan membatasi laju 20/IP/5 menit.

```jsonc
// POST /api/questions
{
  "questionGroupId": 1,
  "type": "multiple_choice",              // pembuatan baru hanya pilihan ganda
  "content": "Hasil dari 15 + 27 adalah ...",
  "points": 1,
  "explanation": "15 + 27 = 42",
  "imageUrl": null,
  "options": [                             // ≥2 opsi, tepat satu benar
    { "optionLabel": "A", "optionText": "32", "isCorrect": false },
    { "optionLabel": "B", "optionText": "42", "isCorrect": true }
  ]
}
```

**Pembuatan soal dibatasi `multiple_choice`**: `POST` dengan `type: "essay"`
⇒ `422` ("Tipe esai dinonaktifkan…"); `PUT` tidak dapat mengubah soal menjadi
esai (esai LAMA tetap dapat diedit dengan tipenya dipertahankan — enum `essay`
masih ada untuk data tersebut, runner, dan grading). Aturan MC: minimal 2 opsi,
label unik, **tepat satu** `isCorrect: true`. Tidak ada lagi `difficulty`,
`gradeLevel`, `tags`, `answerKey`, `MULTIPLE_ANSWER`, `TRUE_FALSE`,
`SHORT_ANSWER`.

Import soal menerima kolom `tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan`;
label tipe diterima dalam bentuk Indonesia/Inggris (`pg`, `pilgan`,
`pilihan ganda`, `multiple choice` → `multiple_choice`); label esai (`esai`,
`uraian`, `essay`) dikenali tetapi **barisnya ditolak** ("Tipe esai
dinonaktifkan; ubah baris ini menjadi pilihan ganda"). Kolom bobot diterima sebagai `poin`/`bobot`/`points`/
`skor` (kosong → 1; rentang 0,25–1000; desimal koma Indonesia diterima).

## Quiz — pengelolaan

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes` | GURU/ADMIN | Daftar quiz. Filter `status` (lowercase), `search`. Guru dipaksakan scope miliknya sendiri. |
| POST | `/api/quizzes` | GURU/ADMIN | Buat quiz (lahir sebagai `draft`) lengkap dengan target & pick soal. |
| GET | `/api/quizzes/{id}` | GURU/ADMIN | Detail beserta `targets` dan susunan soal (snapshot). |
| PATCH | `/api/quizzes/{id}` | GURU/ADMIN | Simpan wizard (bentuk body sama dengan POST, penuh). Ditolak `409` bila `ongoing`/`completed`. |
| DELETE | `/api/quizzes/{id}` | GURU/ADMIN | `draft` tanpa peserta → hapus permanen (204); terpublish → batalkan (`cancelled`). |
| GET / PUT | `/api/quizzes/{id}/questions` | GURU/ADMIN | Lihat susunan (dengan kunci) dan ganti susunan (hanya `draft|scheduled`). |
| POST | `/api/quizzes/{id}/publish` | GURU/ADMIN | `draft` → `scheduled`: segarkan snapshot soal+opsi, kunci urutan, materialisasi peserta `invited` dari target. Quiz ber-`agama`: hanya siswa beragama cocok (siswa tanpa agama tidak ikut); tanpa peserta cocok ⇒ 422. |
| GET | `/api/quizzes/participant-count` | GURU/ADMIN | Estimasi peserta sebelum publish: `classIds`, `studentIds` (csv), `agama` opsional → `{ count }`. |

```jsonc
// POST /api/quizzes
{
  "title": "Ulangan Harian Matematika - Bab 1",
  "description": "Latihan bilangan bulat",
  "scheduledStartAt": "2026-10-10T01:00:00.000Z",
  "scheduledEndAt": "2026-10-10T04:00:00.000Z",   // = deadline pengerjaan; tidak ada durasi individual
  "maxViolations": 3,                              // 0 = auto-terminate dimatikan
  "randomizeQuestions": true,
  "randomizeAnswers": true,
  "passingScore": 70,
  "showResultToStudent": true,
  "agama": "Islam",   // opsional; null/absen = semua agama (lihat catatan publish)
  "targets": [ { "classId": 2 }, { "studentId": 15 } ],  // tepat satu per baris
  "questions": [ { "sourceQuestionId": 1 }, { "sourceQuestionId": 2, "points": 2 } ]
}
```

Tidak ada lagi `subjectId`, `classroomIds`, `durationMinutes`, `joinCode`,
`shuffleQuestions/shuffleOptions` (nama baru: `randomizeQuestions`,
`randomizeAnswers`), `autoKickOnMax`, `showResult` (nama baru:
`showResultToStudent`). Target quiz bisa campuran kelas (`classId`) dan siswa
langsung (`studentId`, id tabel `siswa`).

Status quiz: `draft` → `scheduled` → `ongoing` → `completed`, dengan `cancelled`
sebagai jalur keluar. Semua lowercase.

Quiz baru otomatis dikaitkan ke **tahun ajaran aktif** saat dibuat
(`quizzes.academic_year_id`, nullable; quiz lama diisi tahun ajaran aktif oleh
migrasi). Nilai ini menjadi "periode" pada riwayat siswa.

### Validasi bentrok jadwal

Saat create, PATCH, maupun publish, server menolak jadwal yang beririsan dengan
quiz `scheduled|ongoing` lain yang menyentuh peserta yang sama (kelas sama,
siswa sama, atau siswa langsung yang terdaftar di kelas target quiz lain).
Dua quiz yang sama-sama ber-`agama` dengan nilai berbeda dikecualikan —
kohort pesertanya saling lepas karena peserta difilter per agama saat
publish; bila salah satu quiz tanpa agama, aturan lama tetap berlaku.
Respons `409 CONFLICT` dengan rincian bentrok:

```jsonc
{ "success": false, "error": { "code": "CONFLICT",
  "message": "Jadwal bentrok dengan quiz lain",
  "details": { "conflicts": [
    { "id": 12, "title": "Ulangan Harian IPA",
      "scheduledStartAt": "2026-10-10T02:00:00.000Z",
      "scheduledEndAt": "2026-10-10T03:00:00.000Z" } ] } } }
```

## Quiz — pelaksanaan dan monitoring

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes/{id}/waiting-room` | GURU/ADMIN | Kehadiran peserta (`counts.invited/joined/inProgress/total`). |
| POST | `/api/quizzes/{id}/start` | GURU/ADMIN | Tombol Start. Semua peserta `joined` langsung `in_progress` (baris jawaban dibuat per peserta). |
| GET | `/api/quizzes/{id}/monitor` | GURU/ADMIN | Tabel live + agregat pelanggaran per jenis dan per kategori. |
| GET | `/api/quizzes/{id}/monitor/stream` | GURU/ADMIN | Server-Sent Events untuk pembaruan realtime. |
| GET | `/api/quizzes/{id}/participants/{participantId}` | GURU/ADMIN | Detail satu peserta beserta linimasa pelanggaran dan jawabannya. |
| POST | `/api/quizzes/{id}/participants/{participantId}/kick` | GURU/ADMIN | Keluarkan peserta. Body `{ "reason": "..." }` (3-255 char). |
| POST | `/api/quizzes/{id}/end` | GURU/ADMIN | Akhiri quiz: `in_progress` → `timed_out`, yang tak pernah join → `absent`, skor dihitung ulang massal. Quiz `ongoing` yang melewati `scheduledEndAt` juga ditutup **otomatis** oleh server (sweep ±15 detik, hasil identik dengan end manual; event `quiz.ended` dengan `endedBy: "system:timeout"`). |

Event SSE yang dikirim: `connected`, `quiz.started`, `quiz.ended`,
`participant.joined`, `participant.started`, `participant.submitted`,
`participant.kicked`, **`participant.terminated`** (pengganti
`participant.disqualified`), `participant.heartbeat`, `violation.recorded`.

```js
const es = new EventSource(`/api/quizzes/${quizId}/monitor/stream`, { withCredentials: true });
es.addEventListener('violation.recorded', (e) => console.log(JSON.parse(e.data)));
```

Payload tiap frame SSE dibungkus objek event: `{ "type", "quizId", "payload": {…}, "at" }`
— seluruh id di dalamnya integer. Klien yang tidak dapat memakai SSE cukup
melakukan polling `/api/quizzes/{id}/monitor`.

## Quiz — penilaian esai (grading)

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes/{id}/grading` | GURU/ADMIN | Antrean peserta yang punya esai: `{ participantId, userName, username, className, status, score, essayCount, gradedCount, pendingCount }`. |
| GET | `/api/quizzes/{id}/grading/{participantId}` | GURU/ADMIN | Lembar penilaian: `{ participant, items: [{ answerId, position, type, content, points, explanation, answerText, selectedOptionLabel, selectedOptionText, options, pointsAwarded, isCorrect }] }`. |
| PATCH | `/api/quizzes/{id}/grading/answers/{answerId}` | GURU/ADMIN | Nilai satu jawaban esai: `{ "pointsAwarded": 1.5, "isCorrect": true }` → `{ message, score }`. |

Catatan: `answerId` adalah id BigInt `quiz_answers` yang pada lembar penilaian
datang sebagai **string** dan dipakai apa adanya di path PATCH. Poin di-clamp
ke bobot soal; hanya esai yang bisa dinilai (`422` untuk MC); peserta yang
masih `invited/joined/in_progress` belum boleh dinilai (`422`). Skor peserta
0-100 tetap `null` selama ada esai belum dinilai — kolom `essayPending` pada
`/results` menandainya.

## Quiz — hasil dan riwayat

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/quizzes/{id}/results` | GURU/ADMIN | Info quiz, `stats` (average/highest/lowest/passedCount), daftar peserta terurut skor desc. |
| GET | `/api/quizzes/{id}/report` | GURU/ADMIN | Laporan aktivitas ujian: agregat nilai, baris peserta berperingkat + enam kolom aktivitas, matriks pelanggaran per jenis, ringkasan alert/diblokir. |
| GET | `/api/quizzes/{id}/export` | GURU/ADMIN | Unduh laporan. Query: `format` (`xlsx`/`csv`/`pdf`), `includeViolations`, `includeAnswers`. XLSX 3 sheet (Hasil siswa/Ringkasan/Aktivitas), CSV ber-pemisah `;`. |

Riwayat quiz memakai `GET /api/quizzes?status=completed`. Baris monitor
membawa agregat pelanggaran dua bentuk: `violationTotals` (per jenis:
`{ code, label, category, count }`) dan `violationCategories` (bertingkat
kategori → jenis, siap dipakai komponen collapsible):

```jsonc
[ { "category": "FOCUS", "label": "Fokus halaman & aplikasi", "count": 3,
    "items": [ { "typeCode": "TAB_SWITCH", "label": "Pindah tab", "count": 3 } ] } ]
```

Export `xlsx` menghasilkan sheet Ringkasan, Hasil, Pelanggaran, dan opsional
Jawaban. Export `csv` hanya memuat sheet Hasil. Export `pdf` merender tiap
sheet sebagai tabel (generator PDF minimal tanpa dependensi,
`src/lib/services/pdf.ts`).

## Sisi siswa (web dan mobile)

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/student/quizzes` | SISWA | Daftar kepesertaan quiz miliknya beserta `action` yang disarankan. |
| POST | `/api/student/participants/{id}/join` | SISWA | Masuk ruang tunggu (`invited` → `joined`). Bebas sejak quiz dipublish; `409` hanya setelah `scheduledEndAt` lewat (lihat §Batas waktu gabung). |
| GET | `/api/student/participants/{id}/waiting-room` | SISWA | Ruang tunggu sisi siswa: info quiz + daftar peserta (nama & sudah bergabung saja). |
| POST | `/api/student/participants/{id}/start` | SISWA | Mulai mengerjakan (`joined` → `in_progress`, baris jawaban dibuat). |
| GET | `/api/student/participants/{id}/questions` | SISWA | Ambil soal (tanpa kunci jawaban). |
| POST | `/api/student/participants/{id}/answers` | SISWA | Autosave jawaban, mendukung batch. |
| POST | `/api/student/participants/{id}/violations` | SISWA | Rekam pelanggaran (batch, idempoten). |
| POST | `/api/student/participants/{id}/heartbeat` | SISWA | Tanda masih terhubung + sinkron sisa waktu. |
| POST | `/api/student/participants/{id}/submit` | SISWA | Kumpulkan jawaban. |
| GET | `/api/student/participants/{id}/result` | SISWA | Hasil dan pembahasan, bila diizinkan guru. |

**Tidak ada lagi `POST /api/student/quizzes/join` dan join code.** Baris peserta
sudah dimaterialisasi saat guru mempublish quiz (dari target kelas/siswa); siswa
cukup memanggil `GET /api/student/quizzes` untuk menemukan `participantId`-nya,
lalu `join` → tunggu Start guru → `start` → kerjakan.

### Batas waktu gabung

Siswa **bebas** memanggil `join` sejak quiz dipublish — tidak ada jendela
"berapa menit sebelum mulai". Satu-satunya penolakan waktu: setelah
`scheduledEndAt` lewat, `join` ditolak `409`
(`Waktu ujian telah melewati batasnya...`) — termasuk quiz `scheduled` yang
tidak pernah dimulai guru lalu tanggalnya terlewat, dan `ongoing` yang belum
sempat tersweep penutup otomatis.

Aturan ini satu sumber kebenaran di `src/lib/join-window.ts` (dipakai endpoint
join dan portal web siswa) dan dicerminkan di aplikasi mobile
(`mobile-quiz/src/lib/status.ts`, `isJoinExpired`) — ubah keduanya bersama.

### Alur pengerjaan

1. `GET /api/student/quizzes` → pilih item dengan `action: "join"`, catat
   `participantId` (integer).
2. `POST .../join` → status `joined` (ruang tunggu). `action` selanjutnya:
   `wait` (menunggu guru Start), `continue`, `view_result`, `locked`
   (kicked/terminated/absent).
3. Setelah guru menekan Start: `POST .../start` → `in_progress`; server membuat
   baris jawaban sesuai urutan (dan urutan opsi) milik peserta ini.
4. `GET .../questions` memuat soal (butuh `startedAt`; `409` bila belum mulai).
5. `POST .../answers` setiap kali jawaban berubah (≤200 per request, idempoten).
6. `POST .../violations` setiap kali deteksi anti-cheat terpicu (batch,
   `clientEventId` untuk anti-duplikat).
7. `POST .../heartbeat` tiap 15 detik — mengembalikan `remainingSeconds` dari
   jam server (deadline = `scheduledEndAt` quiz, bukan durasi individual).
8. `POST .../submit` untuk mengumpulkan; `GET .../result` untuk melihat hasil.

### Durasi & sumber waktu

Tidak ada field durasi. Klien menampilkan:

- **Sebelum quiz dimulai** (detail/ruang tunggu): *estimasi* durasi =
  `quiz.scheduledEndAt − quiz.scheduledStartAt`.
- **Selama ujian**: hanya `remainingSeconds` dari heartbeat (jam server).
  Jangan menghitung mundur dari durasi lokal; antar-heartbeat cukup
  interpolasi lokal lalu koreksi pada heartbeat berikutnya.

Semantik kolom (terverifikasi di kode):

- `quizzes.started_at` = saat guru menekan Start
  (`POST /api/quizzes/{id}/start`).
- `quiz_participants.started_at` = saat attempt peserta dimulai (batch saat
  guru Start, atau `POST .../participants/{id}/start` bagi yang menyusul).
- `remainingSeconds = scheduledEndAt − now` — **tidak** bergantung pada
  `started_at`.

**Risiko:** bila guru memulai terlambat (atau siswa menyusul), waktu efektif
siswa memendek karena deadline tetap `scheduledEndAt`. Sebaliknya Start
sebelum `scheduledStartAt` diizinkan dan memperpanjang waktu efektif.

### Format pelanggaran

Body **selalu batch** (`{ "violations": [...] }`, 1-50 item, body ≤ 128 KB).
Satuan event: `{ typeCode, clientEventId?, occurredAt?, durationMs?,
screenshotUrl?, metadata? }`.

```jsonc
// POST /api/student/participants/{participantId}/violations
{ "violations": [
  { "typeCode": "TAB_SWITCH", "clientEventId": "dev1-2026-10-10-0001",
    "durationMs": 4200,
    "metadata": { "hiddenAt": "2026-10-10T02:11:04.000Z" } },
  { "typeCode": "APP_BACKGROUND", "clientEventId": "dev1-2026-10-10-0002",
    "metadata": { "platform": "android", "model": "SM-A032F" } }
] }

// respons
{ "recorded": 2,        // 0 bila semua clientEventId sudah pernah tercatat
  "ignored": 0,         // event dibuang: toleransi APP_BACKGROUND + dedup jendela
  "deduped": 0,         // bagian `ignored` yang dibuang karena dedup tipe (lihat bawah)
  "violationCount": 3,  // total tersimpan untuk peserta ini
  "terminated": false } // true saat batas maxViolations tercapai → status "terminated"
```

- `clientEventId` unik per peserta (kolom `client_event_id`): kirim ulang event
  yang sama setelah sinkronisasi offline aman — duplikat diabaikan
  (`createMany skipDuplicates`), `recorded` tidak bertambah.
- **Dedup tipe (jendela `VIOLATION_DEDUP_WINDOW_MS`, default 10 s):** event
  `typeCode` sama dari peserta sama dalam jendela dianggap SATU kejadian fisik
  (mis. burst `APP_BACKGROUND` saat transisi split-screen) — hanya yang pertama
  dicatat, sisanya masuk `deduped`. Berlaku di dalam satu batch maupun lintas
  request; request **concurrent** diserialisasi per peserta dengan kunci advisory
  Postgres sehingga tidak mungkin dua duplikat lolos bersamaan. `0` mematikan dedup.
- `durationMs` dan `screenshotUrl` dilipat ke dalam `metadata` di server;
  `metadata` maksimal 20 kunci, primitif, 2 KB.
- `occurredAt` dari klien tidak dipercaya: di luar `[awal sesi, sekarang]`
  diganti waktu server.
- Bisa dicatat saat status `joined` atau `in_progress` saja; sesi terminal → `409`.

### Jenis pelanggaran yang didukung

Kode tinggal di tabel `violation_types` (di-seed dari
`src/lib/violation-catalog.ts`); katalog saat ini:

| Kategori | Kode |
|---|---|
| FOCUS — fokus halaman/aplikasi | `TAB_SWITCH`, `WINDOW_BLUR`, `APP_BACKGROUND`, `SPLIT_SCREEN`, `NOTIFICATION_SHADE`, `LOCK_SCREEN`, `INCOMING_CALL` |
| NAVIGATION — navigasi & fullscreen | `FULLSCREEN_EXIT`, `PAGE_RELOAD`, `PAGE_LEAVE_ATTEMPT` |
| INPUT — input & developer tools | `COPY_ATTEMPT`, `PASTE_ATTEMPT`, `RIGHT_CLICK`, `DEVTOOLS_OPEN`, `PRINT_SCREEN` |
| CAMERA — proctoring kamera | `FACE_NOT_DETECTED`, `MULTIPLE_FACES`, `CAMERA_BLOCKED`, `PERMISSION_REVOKED` |
| OTHER — lainnya & integritas perangkat | `SCREENSHOT_TAKEN`, `SCREEN_RECORDING`, `USB_DEBUGGING`, `ROOT_DETECTED`, `DEBUGGER_ATTACHED`, `EMULATOR_DETECTED`, `SSL_MITM_DETECTED`, `NETWORK_DISCONNECT`, `OTHER` |

Jenis bertanda mobile (`APP_BACKGROUND`, `SCREENSHOT_TAKEN`, dsb.) dikirim oleh
aplikasi siswa Android/iOS; jenis web (`RIGHT_CLICK`, `DEVTOOLS_OPEN`,
`PAGE_RELOAD`, `PAGE_LEAVE_ATTEMPT`) tidak dikirim dari aplikasi mobile. Tidak
ada lagi field `severity` tingkat event — baris violation hanya mencatat `action`
`warning|terminated`.

## Utilitas

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/health` | PUBLIK | Status API, konektivitas database, backend cache. |
| GET | `/api/docs/openapi.json` | ADMIN | Dokumen OpenAPI 3.0 (sumber: `src/lib/openapi.ts`). Anonim 401, role lain 403. |

## Pembatasan laju

Saat ini baru **endpoint auth** yang dibatasi per proses/Redis:

| Endpoint | Batas |
|---|---|
| `/api/auth/login` | 100 per IP dan 8 per identifier / 5 menit¹ |
| `/api/auth/token` | 300 per IP dan 8 per identifier / 5 menit¹ |
| `/api/auth/refresh` | 30 per IP dan 20 per user / 5 menit |
| `/api/auth/forgot-password` | 10 per IP dan 3 per identifier / 15 menit |
| `/api/auth/reset-password` | 20 per IP / 15 menit |
| `/api/uploads/question-image` | 20 per IP / 5 menit |

¹ Batas per-IP sengaja longgar (bukan 20): satu sekolah berbagi NAT keluar yang
sama, sehingga bucket "per-IP" adalah bucket "per-sekolah". 20 login/5 menit
ternyata mengunci seluruh sekolah (termasuk admin) saat login serentak —
gejalanya `429 RATE_LIMITED` yang pulih sendiri tiap 5 menit. Pertahanan
credential stuffing yang sesungguhnya ada di batas per-identifier (8/5 menit).

Selain itu: stream SSE dibatasi **maks 12 koneksi aktif per quiz** (`409` bila
penuh — tutup tab monitoring lain). Batas dihitung lewat Redis bila `REDIS_URL`
diset (akurat lintas instance), selain itu in-memory per proses. Melebihi batas
membalas `429 RATE_LIMITED`.

---

# Checklist migrasi klien Flutter

Repo Flutter (siswa & pengawas) mengonsumsi API yang sama. Perubahan terbesar
setelah migrasi skema — pakai daftar ini sebagai sprint checklist:

1. **ID jadi integer.** Semua id di path, body, query, dan response adalah
   angka (deserialisasi `int`, BUKAN `String`/UUID): `participantId`, `quizId`,
   `quizQuestionId`, `selectedOptionId`, `classId`, `studentId`, dll.
   Pengecualian: `answerId` pada endpoint grading adalah string (BigInt) — dan
   ia hanya dipakai sisi pengawas/guru, bukan siswa. Parser yang masih
   mengharapkan UUID akan gagal `assertId` dan mendapat `404`.
2. **Enum lowercase.** Role `admin|guru|siswa` (bukan `ADMIN|TEACHER|STUDENT`);
   status quiz `draft|scheduled|ongoing|completed|cancelled`; tipe soal
   `multiple_choice|essay`. Bandingkan status secara case-sensitive terhadap
   nilai lowercase.
3. **Status peserta lengkap 8 nilai** — `invited`, `joined`, `in_progress`,
   `submitted`, `timed_out`, `kicked`, `terminated`, `absent`. Mesin status baru:
   `invited` →(join)→ `joined` →(start)→ `in_progress` →
   →(`submitted` | `timed_out` | `kicked` | `terminated`); `absent` ditetapkan
   server saat quiz berakhir tanpa pernah join. `DISQUALIFIED`/`ABANDONED`
   **tidak ada lagi**.
4. **Join code dihapus.** Buang layar input `joinCode` dan
   `POST /api/student/quizzes/join`. Ganti dengan: `GET /api/student/quizzes`
   → daftar kepesertaan (+ `participantId` dan `action`) →
   `POST .../participants/{id}/join` → `POST .../start` (setelah guru Start) →
   `GET .../questions`. Field `durationMinutes`/`deadlineAt` juga hilang —
   sisa waktu dihitung dari `scheduledEndAt` dan dikembalikan heartbeat sebagai
   `remainingSeconds` (sinkronkan dengan clock server, bukan countdown lokal
   berbasis durasi).
5. **Payload violation berubah bentuk.** Kirim batch
   `{ "violations": [{ "typeCode", "clientEventId", "metadata"?, "occurredAt"?,
   "durationMs"?, "screenshotUrl"? }] }` — `type` → `typeCode`; tidak ada
   `severity`. Simpan & kirim `clientEventId` unik per event (mis.
   `${deviceId}-${seq}`) agar replay/retry jaringan tidak menghitung pelanggaran
   ganda. Respons `{ recorded, violationCount, terminated }` — saat
   `terminated: true` sesi berakhir otomatis (status `terminated`).
6. **Event SSE: `participant.terminated` menggantikan `participant.disqualified`.**
   Nama event lain tetap; payload frame berupa
   `{ type, quizId, payload, at }` dengan id integer di dalamnya.
7. **Endpoint grading (aplikasi pengawas/guru).** Baru:
   `GET /api/quizzes/{id}/grading`, `GET .../grading/{participantId}`,
   `PATCH .../grading/answers/{answerId}` `{ pointsAwarded, isCorrect? }`.
   Skor peserta bisa `null`/tidak final sampai semua esai dinilai.
8. **Autosave jawaban memakai id snapshot.** Body
   `{ "answers": [{ "quizQuestionId", "selectedOptionId"? , "answerText"? }] }`
   — `questionId` bank soal tidak dipakai di sisi peserta; gunakan
   `quizQuestionId` dan `options[].id` dari payload `GET .../questions`.
   Jawaban MC hanya satu opsi (tidak ada lagi `selectedOptionIds` /
   `isFlagged` / `timeSpentSeconds`).
9. **Struktur master data berubah.** `classrooms` → `classes` (per
   `academicYears`), mata pelajaran dihapus, `subjects`/bank-per-mapel →
   `question-groups`. Target quiz bisa berupa kelas ATAU siswa individual.
10. **Login & auth.** `POST /api/auth/token` memakai `{ identifier, password,
    deviceId }` (username = NIS/NIP). Refresh tetap rotasi + reuse detection.
    Signature HMAC header sudah siap di sisi server tetapi belum ditegakkan di
    route mana pun — lanjutkan mengirimnya bila helper `signature-client` sudah
    dipakai; `SIGNATURE_ENFORCE` mode `off|warn` tidak akan menolak.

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
| `NOT_FOUND` | 404 | Tidak ditemukan — termasuk id non-angka/non-positif yang ditolak dini |
| `CONFLICT` | 409 | Keunikan terlanggar, mesin status menolak aksi, bentrok jadwal, stream SSE penuh |
| `UNPROCESSABLE` | 422 | Kondisi bisnis menolak (quiz belum mulai, jendela lewat, berkas salah) |
| `RATE_LIMITED` | 429 | Melebihi batas laju; pesan memuat detik tunggu |
| `SIGNATURE_INVALID` | 401 | Tanda tangan HMAC salah/kedaluwarsa/replay (hanya saat penegakan diaktifkan) |
| `SESSION_ACTIVE` | 409 | Login siswa ditolak: akun masih aktif di perangkat lain (`details.retryAfterSeconds`) |
| `PAYLOAD_TOO_LARGE` | 413 | Body JSON > 1 MB (atau > `SIGNATURE_MAX_BODY_BYTES` untuk payload bertanda tangan; violations 128 KB) |
| `INTERNAL_ERROR` | 500 | Kesalahan tak terduga; pesan generik, detail hanya di log server |

**Parameter paginasi (semua endpoint daftar).** Query: `page` (1-10.000, default 1),
`perPage` (1-100, default 20), `search`, `sortBy` (allowlist per endpoint),
`sortDir` (`asc`/`desc`). Response `meta`: `{ page, perPage, total, totalPages }`.

**Serialisasi angka.** Decimal (`points`, `score`, `pointsAwarded`) keluar
sebagai number JSON; BigInt (`quiz_answers.id`, `violations.id`) dikonversi ke
number oleh envelope — kecuali `answerId` pada lembar grading yang sengaja
string.

**Header keamanan** yang dikirim server di semua respons: `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`
(kamera/mikrofon/geolokasi/payment/usb dimatikan), plus `Strict-Transport-Security`
di produksi. CORS lewat `next.config.ts`: origin dari `CORS_ORIGIN`,
`Access-Control-Allow-Headers` memuat `Content-Type, Authorization,
x-csrf-token, x-signature, x-signature-timestamp, x-signature-nonce,
x-signature-key-id`.

**Aturan auth jalur cookie.** Request non-GET wajib `x-csrf-token` (nilai dari
cookie `exam_csrf` yang diset saat login); tanpanya → `FORBIDDEN`. GET tidak
pernah butuh CSRF.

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
{ "identifier": "admin", "password": "Admin#12345" }   // username ATAU NIP
```
200 + menyetel cookie `exam_session` (httpOnly, SameSite=Lax, Secure di produksi)
dan `exam_csrf`:
```jsonc
{ "success": true, "data": {
  "user": { "id": 1, "username": "admin", "name": "Administrator Sekolah",
            "email": "admin@smpn5.sch.id", "role": "admin",
            "avatarUrl": null, "mustChangePassword": false },
  "csrfToken": "…",              // kirim balik via header x-csrf-token
  "expiresAt": "2026-10-06T16:00:00.000Z"
} }
```
Gagal: `401 UNAUTHORIZED` ("Username/NIP atau password salah" — sama untuk
identifier tak terdaftar maupun password salah, durasi pun disamakan lewat hash
dummy), `403` akun `inactive`, `429`.

### POST /api/auth/token — PUBLIK (jalur JWT mobile/API)
```jsonc
// request — deviceId opsional, mengikat refresh token ke perangkat
{ "identifier": "20251010", "password": "Siswa#12345", "deviceId": "android-123" }
```
```jsonc
{ "success": true, "data": {
  "user": { "id": 45, "username": "20251010", "name": "Andi Pratama", "email": "…",
            "role": "siswa", "avatarUrl": null, "mustChangePassword": true },
  "tokens": { "tokenType": "Bearer", "accessToken": "eyJ…", "refreshToken": "eyJ…",
              "expiresIn": 1800, "refreshExpiresAt": "2026-11-05T04:00:00.000Z" }
} }
```
Refresh token = JWT yang membungkus `{id auth_sessions}.{opaque}` (jti); nilai
opaque disimpan sebagai hash SHA-256. Gunakan access sebagai
`Authorization: Bearer <token>`. Access token membawa klaim `sid` (id
`auth_sessions`). Siswa: bisa `409 SESSION_ACTIVE` — lihat "Satu sesi aktif per
siswa".

### POST /api/auth/refresh — PUBLIK
```jsonc
{ "refreshToken": "eyJ…" }
```
200 `{ "tokens": { … } }` — pasangan baru. Rotasi: baris `auth_sessions` lama
dicabut & ditandai `replaced_by_id`. Token terpakai dikirim ulang → dianggap
curian: **seluruh** refresh token user dicabut, `401`. Nonaktif user → `403`.
Pengecualian: baris yang dicabut karena sesi siswa diganti perangkat lain /
direset guru-admin (`auth_sessions.revoke_reason`) dibalas
`401 { details: { reason: "superseded" | "reset" } }` tanpa mencabut sesi lain.

### POST /api/users/{id}/reset-session — GURU/ADMIN
Tanpa body. Hanya untuk akun siswa (`422` selain itu, `404` bila tidak ada).
Mencabut seluruh sesi cookie & refresh token siswa (alasan `reset`).
```jsonc
{ "message": "Sesi login siswa telah direset", "revokedSessions": 2 }
```
Dicatat di audit `auth.session_reset`. Penolakan login sesi ganda dicatat
sebagai `auth.login_session_active`.

### POST /api/auth/logout — SEMUA
Body opsional; jalur cookie logout tetap membersihkan cookie meski CSRF gagal
(keputusan sadar, lihat komentar kode).
```jsonc
{ "refreshToken": "…",        // cabut satu refresh token (mobile)
  "allDevices": true }         // cabut semua session + refresh token user ini
```
200 `{ "message": "Berhasil keluar" }`. Access token JWT tetap berlaku sampai TTL
(30 menit) — sifat stateless JWT.

### GET /api/auth/me — SEMUA
```jsonc
{ "success": true, "data": {
  "id": 45, "username": "20251010", "name": "Andi Pratama", "email": "…",
  "phone": null, "gender": "L", "avatarUrl": null, "status": "active",
  "createdAt": "…", "lastLoginAt": "…",
  "role": "siswa", "mustChangePassword": true,
  "nis": "20251010", "nip": null,
  "classes": [ { "id": 2, "name": "7A", "status": "active" } ],   // [] utk guru/admin
  "agama": "Islam",            // hanya siswa ybs; null utk role lain / belum diisi
  "academicYear": { "id": 1, "name": "2025/2026" },   // tahun ajaran AKTIF; null utk non-siswa
  "authStrategy": "jwt"        // "jwt" | "session"
} }
```
`agama` adalah data sensitif: hanya keluar di sini (milik siswa sendiri) dan di
`GET /api/users/{id}` untuk admin — tidak pernah di daftar pengguna, daftar
peserta, ruang tunggu, monitor, maupun audit log.

### POST /api/auth/forgot-password — PUBLIK
`{ "identifier": "…" }` — **selalu** 200 dengan pesan generik (anti
user-enumeration):
```jsonc
{ "message": "Jika akun terdaftar, tautan reset password telah dikirim" }
```
Satu tautan aktif per user (permintaan sebelumnya dibatalkan). Development: URL
reset dicetak ke log server; produksi wajib integrasi SMTP.

### POST /api/auth/reset-password — PUBLIK
```jsonc
{ "token": "…", "newPassword": "PasswordBaru1" }   // min 8, huruf+angka, maks 72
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
{ "success": true, "data": {
  "role": "admin",
  "cards": [ { "key": "students", "label": "Siswa aktif", "value": 320 }, … ],
  "ongoing": [ { "id": 12, "title": "…", "status": "ongoing",
                 "scheduledStartAt": "…", "scheduledEndAt": "…", "participantCount": 30 } ],
  "upcoming": [ … ]   // siswa: [] — daftar miliknya lewat /api/student/quizzes
} } }
```
- ADMIN: kartu agregat sekolah (siswa/guru aktif, kelas aktif, bank soal, ujian
  berlangsung).
- GURU: hanya quiz `createdBy` sendiri.
- SISWA: kartu partisipasi sendiri; `ongoing` berisi quiz milik sendiri yang
  sedang `ongoing`/`scheduled`.

## Manajemen pengguna (list item `users`)

DTO pengguna (select tetap — `passwordHash` tak pernah keluar):
```jsonc
{ "id": 45, "username": "20251010", "name": "Andi Pratama", "email": "…",
  "phone": null, "gender": "L", "avatarUrl": null, "status": "active",
  "createdAt": "…", "role": "siswa", "nis": "20251010", "nip": null,
  "classes": [ { "id": 2, "name": "7A" } ] }
```

### GET /api/users — ADMIN
Filter query: `role` (`admin|guru|siswa`), `classId` (integer),
`status` (`active|inactive`), `search` (nama/username/email/NIS/NIP).
`sortBy`: `name|username|createdAt`.

### POST /api/users — ADMIN
Body mengikuti role:
```jsonc
// siswa: nis wajib, classId (id tabel classes) & agama opsional
{ "role": "siswa", "name": "Andi Pratama", "nis": "20251234",
  "password": "Siswa#12345", "classId": 3, "agama": "Islam" }
// agama: Islam | Kristen | Katolik | Hindu | Buddha | Khonghucu | Kepercayaan (hanya siswa)
// guru/admin: nip wajib
{ "role": "guru", "name": "Budi Santoso", "nip": "198503152010011002",
  "email": "budi@smpn5.sch.id", "password": "Guru#12345" }
```
201 → DTO pengguna. Benturan keunikan username/email/nis/nip → `409 CONFLICT`.

### GET/PATCH/DELETE /api/users/{id}
- GET — ADMIN. Detail (+ `mustChangePw`, `lastLoginAt`, `deactivatedAt`,
  `classes` dengan `academicYearId`, `agama` untuk siswa).
- PATCH — ADMIN. Field whitelist: `name, username, email, phone, gender,
  avatarUrl, nis, nip, classId, agama, status, password` (`agama` hanya
  berlaku untuk siswa; `null` = kosongkan). `classId` = re-enroll penuh
  (siswa dipindah ke satu kelas, `null` = keluar); `status: "inactive"` →
  session & refresh token dicabut. Tidak bisa menonaktifkan/menghapus diri
  sendiri (`422`). Ganti password hanya mengubah hash — pencabutan otomatis
  terjadi saat `status` menjadi `inactive`.
- DELETE — ADMIN. Default soft delete: `status=inactive` + cabut semua akses →
  204. `?hard=true` menghapus baris HANYA bila user belum pernah jadi peserta /
  pembuat quiz / pemilik kelompok soal; selain itu `409`.

### POST /api/users/{id}/temporary-password — ADMIN
Pengganti aman untuk "melihat password user": password lama **tidak dapat
dipulihkan** (hash bcrypt satu arah), jadi endpoint menerbitkan password BARU.
```jsonc
// 200
{ "userId": 45, "name": "Andi Pratama",
  "temporaryPassword": "Kp7WmQz4Tn2X",   // SATU-SATUNYA kemunculan plaintext
  "mustChangeOnLogin": true,
  "message": "Sampaikan password ini lewat jalur pribadi …" }
```
Efek: `mustChangePw=true` (wajib ganti saat login berikutnya), seluruh session
web & refresh token mobile dicabut, audit `user.temporary_password`. Ditolak
`422` untuk akun sendiri (pakai Ganti Password) dan akun nonaktif. Rate limit
5 permintaan / 15 menit per admin. Bila plaintext-nya hilang sebelum sempat
disampaikan, tidak ada jalur memintanya ulang — terbitkan yang baru.

### POST /api/users/import — ADMIN (multipart)
```
POST /api/users/import?role=siswa&upsert=true
Content-Type: multipart/form-data
  file=<users.csv|xlsx>            # kolom wajib: nis|nip + nama; opsional: email, jenis_kelamin, kelas
  defaultPassword=Siswa#12345      # FIELD body WAJIB (kredensial tak boleh masuk URL/log)
```
200:
```jsonc
{ "success": true, "data": {
  "jobId": 7, "totalRows": 120, "successRows": 118, "failedRows": 2,
  "errors": [ { "row": 7, "message": "Kelas \"9Z\" tidak ditemukan pada tahun ajaran aktif",
                "data": { "nama": "…", "nis": "…" } } ] } }
```
Batas: berkas ≤ 5 MB, ≤ 5.000 baris, error dibatasi 200 entri pertama; baris
gagal tidak menggagalkan keseluruhan. Lookup kolom `kelas` memakai tahun ajaran
AKTIF. Format berkas dideteksi dari isi (magic bytes zip = xlsx), bukan dari
nama. `upsert=true` memperbarui nama/email/jenis kelamin baris yang sudah ada
(password TIDAK diubah oleh import).

### GET /api/users/template — ADMIN
Query `role` (default `siswa`), `format` (`xlsx|csv`). Respons = biner unduhan template.

## Kelas & tahun ajaran

### Academic years — GET/POST `/api/academic-years` | PATCH `/api/academic-years/{id}/activate`
```jsonc
// GET
[ { "id": 1, "name": "2025/2026", "isActive": true, "classCount": 12 } ]
// POST { "name": "2026/2027" } → 201 { "id": 2, "name": "2026/2027", "isActive": false }
// name wajib format YYYY/YYYY (regex server-side)
```
Hanya satu tahun ajaran yang boleh aktif; invariant dijaga transaksi route DAN
partial unique index `academic_years_single_active`.

### Classes — GET `/api/classes` (GURU/ADMIN) · POST `/api/classes` (ADMIN) · GET/PATCH `/api/classes/{id}` (GURU baca, ADMIN ubah)
```jsonc
// list item
{ "id": 2, "name": "7A", "status": "active",
  "academicYear": { "id": 1, "name": "2025/2026" }, "studentCount": 30 }
// POST satu { "name": "8A", "academicYearId": 1 } atau batch { "classes": [ … ] } (≤200)
```
Unik `(academicYearId, name)` → `409` bila bentrok. Tidak ada DELETE:
nonaktifkan via `PATCH { "status": "inactive" }`.

### Class students — GET `/api/classes/{id}/students` (GURU/ADMIN) · POST/DELETE (ADMIN)
```jsonc
// GET → roster
[ { "siswaId": 15, "userId": 45, "nis": "20251010", "name": "Andi Pratama",
    "username": "20251010", "gender": "L" } ]
// POST { "studentIds": [15, 16], "replaceExisting": true } → roster terbaru
// DELETE ?studentId=15 → { "message": "Siswa dikeluarkan dari kelas" }
```
`studentIds` = id tabel `siswa` (1-200 per request), semua harus ada (`422`).
`replaceExisting` default `true`: siswa dikeluarkan dari kelas lain pada tahun
ajaran yang sama sebelum didaftarkan.

## Bank soal

### Question groups — GET/POST `/api/question-groups` | GET/PATCH/DELETE `/api/question-groups/{id}`
```jsonc
// list item
{ "id": 1, "title": "Matematika Bab 1 — Bilangan", "description": null,
  "status": "active", "createdAt": "…",
  "creator": { "id": 3, "name": "Budi Santoso" }, "questionCount": 15,
  "subjectId": 4, "subject": { "id": 4, "name": "Matematika" } }   // subject null bila belum diset
// POST { "title": "…", "description": "…", "subjectId": 4 } → 201 { id, title, description, status, subjectId, subject }
```
PATCH `{ title?, description?, status? (active|archived), subjectId? (null = lepas) }`.
`subjectId` yang tidak ada → `422 UNPROCESSABLE`. DELETE hanya untuk
kelompok kosong — `409` bila masih berisi soal (arsipkan saja via `status`).
Pada web guru kelompok ini berlabel **judul ujian**: `/questions` group-first
dan wizard Pilih Soal menarik seluruh soal satu judul lewat satu klik.

### GET /api/questions — GURU/ADMIN
Item list **tidak memuat opsi/kunci** (hanya `optionCount`):
```jsonc
{ "id": 7, "content": "Hasil dari 15 + 27 adalah …", "type": "multiple_choice",
  "points": 1, "createdAt": "…",
  "group": { "id": 1, "title": "Matematika Bab 1 — Bilangan" },
  "optionCount": 4 }
```
Filter: `groupId`, `type` (`multiple_choice|essay`), `search` (isi soal).

### POST /api/questions — GURU/ADMIN (201)
```jsonc
{ "questionGroupId": 1, "type": "multiple_choice", "content": "…", "points": 1,
  "explanation": "…", "imageUrl": null,
  "options": [ { "optionLabel": "A", "optionText": "32", "isCorrect": false },
               { "optionLabel": "B", "optionText": "42", "isCorrect": true } ] }
```
Respons 201 = `{ id, type, content, points, explanation, options[] }`. Label
diupper-case server; `points` 0,25-1000 (default 1). `type: "essay"` ⇒ `422`
(esai dinonaktifkan untuk soal baru).

### GET/PUT/DELETE /api/questions/{id}
- GET — detail penuh: `group` (id/title/status), `options` dengan `isCorrect`,
  `explanation`, `imageUrl`, `createdAt/updatedAt`.
- PUT — pemilik/admin; body sama dengan POST; opsi dibangun ulang (replace).
  Konversi MC → esai ditolak `422`; esai lama boleh disimpan tetap sebagai esai.
  Quiz yang sudah publish TIDAK terpengaruh (snapshot mandiri).
- DELETE — pemilik/admin; hapus permanen dari bank (`204`). Snapshot quiz tetap
  utuh; relasi `source_question_id` menjadi NULL.

### POST /api/questions/import/preview — GURU/ADMIN
Pratinjau (dry-run) multipart `file` (+ `groupId` opsional untuk cek kelompok
& duplikat). Tidak menulis apa pun. Respons
`{ fileName, totalRows, validCount, invalidCount, firstInvalidRow, truncated, rows[≤500] }`
dengan tiap baris `{ rowNumber, title, valid, message, points, type }`;
`rowNumber` = nomor baris asli di sheet (header = 1, baris kosong tetap
dihitung). Validasi identik dengan impor sungguhan.

### POST /api/questions/import — GURU/ADMIN | GET /api/questions/template
Import multipart `file` + `groupId` (**field form-data kanonik**; query
`?groupId=` hanya fallback klien lama); kolom
`tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan`. Baris invalid dilewati;
respons `{ jobId, totalRows, successRows, failedRows, errors }`; **nol baris
valid ⇒ 422** dengan `details` berisi outcome yang sama. Template menerima
query `format` (`xlsx|csv`).

## Quiz — pengelolaan

### GET/POST /api/quizzes — GURU/ADMIN
List item:
```jsonc
{ "id": 12, "title": "Ulangan Harian Matematika - Bab 1", "status": "scheduled",
  "scheduledStartAt": "…", "scheduledEndAt": "…",
  "maxViolations": 3, "passingScore": 70, "createdAt": "…",
  "creator": { "id": 3, "name": "Budi Santoso" }, "participantCount": 30 }
```
**Scoping:** GURU hanya melihat quiz miliknya (filter dibuat paksa di server);
ADMIN melihat semua. Filter: `status` (lowercase), `search` (judul).

POST (201) — body `createQuizSchema` (lihat contoh di bagian pengelolaan);
lahir `draft`; `targets` min 1, `questions` min 1, `scheduledEndAt >
scheduledStartAt`. Konflik jadwal → `409 + details.conflicts`. Respons ringkas:
```jsonc
{ "id": 12, "title": "…", "status": "draft" }
```

### GET/PATCH/DELETE /api/quizzes/{id}
GET — pemilik/admin; detail:
```jsonc
{ "id": 12, "title": "…", "description": null, "status": "draft",
  "scheduledStartAt": "…", "scheduledEndAt": "…", "startedAt": null, "endedAt": null,
  "maxViolations": 3, "randomizeQuestions": true, "randomizeAnswers": false,
  "passingScore": 70, "showResultToStudent": true, "agama": null,
  "createdAt": "…", "creator": { "id": 3, "name": "…" },
  "targets": [ { "id": 5, "classId": 2, "studentId": null,
                 "class": { "id": 2, "name": "7A" },
                 "student": null } ],
  "questionCount": 1,
  "subjects": [ { "id": 4, "name": "Matematika" } ],
  "questions": [ { "id": 40, "sourceQuestionId": 1, "questionOrder": 1,
                   "type": "multiple_choice", "content": "…", "points": 1 } ] }
```
PATCH — pemilik/admin; **bentuk body penuh** seperti POST (wizard mengirim
seluruh state setiap penyimpanan); ditolak `409` bila `ongoing|completed`;
targets & questions di-replace; bentrok jadwal diverifikasi ulang.
`200 { "message": "Quiz disimpan" }`.
DELETE — pemilik/admin; `204` hard delete quiz beserta seluruh data turunannya
(peserta, jawaban, pelanggaran) untuk semua status kecuali `ongoing`
(`409` — akhiri quiz dulu). Guru hanya menghapus quiz buatannya sendiri.

### GET/PUT /api/quizzes/{id}/questions — pemilik/admin
GET: array snapshot soal **beserta opsi + `isCorrect`** (hanya untuk guru;
siswa memakai endpoint `.../questions` sisi peserta):
```jsonc
[ { "id": 40, "sourceQuestionId": 1, "questionOrder": 1, "type": "multiple_choice",
    "content": "…", "points": 1,
    "options": [ { "id": 101, "optionLabel": "A", "optionText": "…", "isCorrect": false } ] } ]
```
PUT: `{ "questions": [ { "sourceQuestionId": 1, "points"? } ] }` (min 1, maks
200) — hanya `draft|scheduled` (`409` saat `ongoing|completed`); sumber tidak
ada → `422`. `200 { "message": "Susunan soal disimpan" }`.

### POST /api/quizzes/{id}/publish — pemilik/admin
Hanya `draft` (`409` selain itu). Validasi: soal ≥ 1, target ≥ 1,
`scheduledEndAt` belum lewat (`422`), bentrok kelas/siswa (`409 + conflicts`).
Dampak dalam satu transaksi: snapshot soal+opsi disegarkan dari bank, urutan
`questionOrder` dikunci, peserta di-materialisasi dari target dengan snapshot
kelas (`classId`) — status awal `invited`.
```jsonc
{ "message": "Quiz dipublish", "participantCount": 30 }
```

### POST /api/quizzes/{id}/start — pemilik/admin
Hanya `scheduled` (`409`); jendela belum lewat (`422`). Quiz → `ongoing` +
`startedAt`; semua peserta `joined` di-`startAttempt` satu per satu dalam
transaksi (baris `quiz_answers` dibuat dengan `position` dan `option_order`
acak per peserta bila quiz mengaktifkan randomisasi). Event `quiz.started`.
```jsonc
{ "message": "Ujian dimulai", "startedParticipants": 28 }
```

### POST /api/quizzes/{id}/end — pemilik/admin
Hanya `ongoing` (`409`). Batch: `in_progress` → `timed_out` (dihitung sebagai
terkumpul saat waktu habis), `invited|joined` → `absent`, skor semua peserta
dihitung ulang sekali (`recomputeScoresBatch`), quiz → `completed` +
`endedAt` + event `quiz.ended`. Nilai esai yang belum dinilai membuat skor
final menunggu grading.
```jsonc
{ "message": "Ujian diakhiri" }
```

### GET /api/quizzes/{id}/waiting-room — pemilik/admin (desain untuk polling)
```jsonc
{ "quiz": { "id": 12, "title": "…", "status": "scheduled",
            "scheduledStartAt": "…", "scheduledEndAt": "…" },
  "counts": { "invited": 18, "joined": 10, "inProgress": 0, "total": 30 },
  "participants": [ { "id": 501, "status": "joined", "joinedAt": "…",
                      "classId": 2,
                      "user": { "id": 45, "name": "Andi Pratama",
                                "username": "20251010", "avatarUrl": null } } ] }
```

## Quiz — pelaksanaan & monitoring

### GET /api/quizzes/{id}/monitor — pemilik/admin
Satu baris per peserta + agregat; query konstan (groupBy, bukan per peserta):
```jsonc
{ "quiz": { "id": 12, "title": "…", "status": "ongoing",
            "scheduledStartAt": "…", "scheduledEndAt": "…", "startedAt": "…",
            "maxViolations": 3, "questionCount": 5 },
  "participants": [ { "id": 501, "status": "in_progress", "classId": 2,
      "user": { "id": 45, "name": "…", "username": "…", "avatarUrl": null },
      "className": "7A",
      "joinedAt": "…", "startedAt": "…", "submittedAt": null,
      "lastSeenAt": "…", "violationCount": 2, "lastViolationAt": "…",
      "score": 60.0, "kickedAt": null, "kickReason": null,
      "answeredCount": 4, "correctCount": 3,
      "isStale": false } ],                      // true bila in_progress & lastSeenAt > 45 dtk
  "violationTotals": [ { "code": "TAB_SWITCH", "label": "Pindah tab",
                         "category": "FOCUS", "count": 7 } ],
  "violationCategories": [ { "category": "FOCUS", "label": "Fokus halaman & aplikasi",
      "count": 7, "items": [ { "typeCode": "TAB_SWITCH", "label": "Pindah tab", "count": 7 } ] } ] }
```
`score` adalah angka berjalan 0-100 (esai yang belum dinilai menurunkan
maksimum efektif); `null` sampai ada jawaban dinilai.

### GET /api/quizzes/{id}/monitor/stream — SSE (pemilik/admin)
`Content-Type: text/event-stream`. Frame pertama `event: connected`
(`{"quizId":12,"at":"…"}` langsung di data), lalu setiap event bus berbentuk:
```text
event: violation.recorded
data: {"type":"violation.recorded","quizId":12,"payload":{…},"at":"2026-10-06T04:00:00.000Z"}
```
Komentar keep-alive (`: keep-alive`) tiap 25 detik. Batas: maks 12 stream aktif
per quiz — lebih dari itu `409` (`gunakan polling`). Abort koneksi membersihkan
listener. Event yang dikirim: `connected`, `quiz.started`, `quiz.ended`,
`participant.joined`, `participant.started`, `participant.submitted`
(`reason: "timed_out"` saat heartbeat menutup sesi, atau `status` final saat
submit normal), `participant.kicked` (`reason`, `kickedBy`),
`participant.terminated` (`violationCount`), `participant.heartbeat` (`at`),
`violation.recorded` (`typeCode/label/category/violationCount`). Payload
selalu id integer. Event tidak membawa token; hanya guru pemilik/admin yang
menerima.

### GET /api/quizzes/{id}/participants/{participantId} — pemilik/admin
Objek peserta datar (bukan `{ participant, … }`) + linimasa + jawaban:
```jsonc
{ "id": 501, "status": "kicked",
  "joinedAt": "…", "startedAt": "…", "submittedAt": null, "lastSeenAt": "…",
  "violationCount": 3, "score": 40, "kickedAt": "…", "kickReason": "Menyontek",
  "deviceId": "android-123", "ipAddress": "…", "userAgent": "…",
  "user": { "id": 45, "name": "…", "username": "…", "avatarUrl": null },
  "class": { "id": 2, "name": "7A" },
  "violations": [ { "id": 9001, "typeCode": "PASTE_ATTEMPT", "action": "warning",
      "clientEventId": "dev1-42", "occurredAt": "…", "metadata": {…},
      "label": "Upaya menempel teks", "category": "INPUT" } ],   // max 200 terbaru
  "answers": [ { "id": 77001, "position": 1, "selectedOptionId": 101,
      "answerText": null, "isCorrect": true, "pointsAwarded": 1, "answeredAt": "…",
      "quizQuestion": { "id": 40, "type": "multiple_choice", "content": "…",
                        "points": 1, "options": [ … + isCorrect … ] },
      "selectedOption": { "optionLabel": "B", "optionText": "…" },
      "points": 1 } ] }
```
`participantId` harus benar-benar milik quiz di path (cek dua arah → 404).

### POST /api/quizzes/{id}/participants/{participantId}/kick — pemilik/admin
```jsonc
// request
{ "reason": "Membuka tab lain berulang kali" }   // 3-255 karakter, wajib
```
Peserta dipindah ke `kicked` (hanya dari status non-terminal) +
`kickedAt/kickedBy/kickReason`; jawaban yang sudah ada tetap dinilai.
Sukses: `{ "message": "Peserta dikeluarkan" }` + event `participant.kicked`.
Peserta sudah terminal → `409` (tidak ada event palsu; kompetisi dengan submit
ditangani atomik).

## Quiz — hasil & grading

### GET /api/quizzes/{id}/results — pemilik/admin
```jsonc
{ "quiz": { "id": 12, "title": "…", "status": "completed", "passingScore": 70,
            "showResultToStudent": true, "scheduledStartAt": "…",
            "scheduledEndAt": "…", "endedAt": "…" },
  "stats": { "participantCount": 30, "gradedCount": 27, "passedCount": 18,
             "average": 68.4, "highest": 100, "lowest": 20 },
  "participants": [ { "id": 501, "status": "submitted", "score": 86.67,
      "isPassed": true, "submittedAt": "…", "violationCount": 2,
      "essayPending": 0,
      "user": { "id": 45, "name": "…", "username": "…" },
      "className": "7A" } ] }
```
Terurut `score` desc (NULL paling akhir, lalu id asc). `score`/`isPassed`
`null` selama peserta belum dinilai (mis. esai menunggu grading —
`essayPending` menghitung esai yang belum dinilai). Statistik hanya memakai
peserta berskor.

### GET /api/quizzes/{id}/grading — pemilik/admin
Array peserta yang punya ≥1 esai (status `invited/joined/absent` disaring):
```jsonc
[ { "participantId": 502, "userName": "Bella Wijaya", "username": "20251011",
    "className": "7A", "status": "submitted", "score": null,
    "essayCount": 2, "gradedCount": 0, "pendingCount": 2 } ]
```

### GET /api/quizzes/{id}/grading/{participantId} — pemilik/admin
```jsonc
{ "participant": { "id": 502, "status": "submitted", "score": 75.5,
                   "user": { "id": 46, "name": "…", "username": "…" } },
  "items": [ { "answerId": "77002",           // string BigInt — kirim apa adanya ke PATCH
               "position": 2, "type": "essay",
               "content": "Jelaskan …", "points": 4, "explanation": null,
               "answerText": "Teks jawaban siswa",
               "selectedOptionLabel": null, "selectedOptionText": null,
               "options": [],                 // MC terisi {optionLabel, optionText, isCorrect}, read-only
               "pointsAwarded": null, "isCorrect": null } ] }
```

### PATCH /api/quizzes/{id}/grading/answers/{answerId} — pemilik/admin
```jsonc
// request
{ "pointsAwarded": 1.5, "isCorrect": true }   // isCorrect default: poin penuh = true
// respons
{ "message": "Penilaian disimpan", "score": 75.5 }
```
Poin di-clamp ke bobot soal (pembulatan 2 desimal); skor peserta dihitung ulang
atomik; boleh menilai ulang kapan pun selama peserta tidak
`invited/joined/in_progress` (`422`); MC ditolak (`422`); `answerId` harus
milik quiz (`404`).

### GET /api/quizzes/{id}/report — pemilik/admin
Laporan "Detail Riwayat Quiz": agregat nilai, baris peserta berperingkat
(lengkap dengan enam kolom aktivitas), matriks pelanggaran per jenis, dan
ringkasan alert (`action=warning`) vs aktivitas diblokir (`action=terminated`).
Angka agregat & baris peserta disusun `buildQuizReport`
(`src/lib/services/quiz-report.ts`) — sumber yang sama dengan endpoint ekspor.
```jsonc
{ "quiz": { "id": 12, "createdBy": 3, "title": "…", "status": "completed",
            "scheduledStartAt": "…", "scheduledEndAt": "…", "endedAt": "…",
            "teacherName": "Siti Rahmawati", "classNames": ["XI IPA 1"],
            "participantCount": 32, "questionCount": 5,
            "packetName": "Fungsi Kuadrat", "maxViolations": 3,
            "randomizeQuestions": true, "randomizeAnswers": true,
            "passingScore": 70 },
  "stats": { "average": 76.9, "highest": 100, "completed": 31, "stopped": 1,
             "totalWarnings": 8, "gradedCount": 31 },
  "columns": [ { "code": "TAB_SWITCH", "label": "Pindah tab",
                 "category": "FOCUS", "count": 1 } ],
  "rows": [ { "participantId": 501, "rank": 1, "name": "Aditya Pratama",
              "nis": "20251001", "className": "XI IPA 1", "status": "submitted",
              "score": 88, "total": 1, "counts": { "TAB_SWITCH": 1 },
              "activity": { "alih_tab": 1, "fullscreen": 0, "salin": 0,
                            "tempel": 0, "klik_kanan": 0, "fokus": 0 },
              "submittedAt": "…" } ],
  "summary": { "alerts": 4, "blocked": 3, "total": 7,
               "participantsWithAlerts": 2, "stoppedParticipants": 1,
               "completedParticipants": 31 } }
```
Enam kunci `activity` tetap: `alih_tab, fullscreen, salin, tempel, klik_kanan,
fokus` — dipetakan dari kode katalog di `src/lib/violation-activity.ts` (fokus =
seluruh kategori FOCUS kecuali TAB_SWITCH).

### GET /api/quizzes/{id}/export — pemilik/admin
Query: `format` (`xlsx` default | `csv` | `pdf`), `includeViolations` (`true`
default), `includeAnswers` (`false` default) — ketiganya string `"true"/"false"`.
Respons biner (`Content-Disposition: attachment`, nama berkas disanitasi).

Kolom tabel peserta mengikuti format laporan yang disetujui: `Rank, NIS, Nama
siswa, Kelas, Nilai, Beralih tab, Fullscreen, Salin, Tempel, Klik kanan, Fokus,
Peringatan, Status` — status memakai label laporan (`Selesai`, `Dihentikan`,
`Tidak hadir`, …).

- **XLSX**: sheet `Hasil siswa` (baris judul "QUIZKAN | LAPORAN HASIL QUIZ",
  baris identitas quiz+jadwal+perlindungan, blok agregat 4 metrik, lalu tabel
  peserta), sheet `Ringkasan` (pasangan Bagian/Nilai), sheet `Aktivitas` (log
  pelanggaran: Waktu, NIS, Peserta, Jenis, Kategori, Tindakan); `includeAnswers`
  menambah sheet `Jawaban`. Berkas dibangun **exceljs** (bukan SheetJS) sehingga
  benar-benar berhias: pita judul hijau tua berteks putih, baris identitas &
  jadwal, blok agregat berlatar hijau muda, kepala tabel hijau berteks putih,
  baris zebra, garis pemisah tipis, lebar kolom tetap, dan pane beku di bawah
  kepala tabel — palet mengikuti tema aplikasi. Impor berkas & template tetap
  memakai SheetJS (`src/lib/services/spreadsheet.ts`).
- **CSV**: satu tabel header+baris peserta dengan **pemisah titik koma** —
  locale id-ID memakai koma sebagai desimal, jadi koma tidak aman sebagai
  pemisah. Sel teks yang diawali `= + - @` tetap diberi prefix `'`. Berkas teks
  memang tidak punya hiasan; "template" CSV adalah struktur kolomnya, dan
  hiasan hanya ada di halaman pratinjau.
- **PDF**: A4 portrait berhias tema lewat generator minimal
  `src/lib/services/pdf.ts` — pita kepala hijau tua (merek + "LAPORAN HASIL
  QUIZ" + ID), judul hijau, kepala tabel hijau berteks putih, baris zebra, kaki
  halaman beridentitas laporan + nomor halaman. Sebelum perbaikan, generator
  tidak men-set warna teks setelah menggambar rect sehingga seluruh teks
  terwarisi abu-abu terang dan laporan terbaca kosong.

Audit `quiz.export` dicatat (jejak eksfiltrasi data nilai).

### GET /api/quizzes/{id}/export/preview — pemilik/admin
Mengembalikan **model dokumen ekspor** (`ExportDoc`, lihat
`src/lib/services/quiz-export-doc.ts`) sebagai JSON: grid `xlsxAoa`, isi berkas
CSV persis (`csvRaw` + `csvHeader` snake_case), proyeksi `rankTable`/
`activityTable` untuk PDF, blok meta/agregat/ringkasan/tanda tangan, dan rincian
aktivitas satu peserta terpilih. Halaman
`/quizzes/{id}/export/preview?format=xlsx|csv|pdf` merender objek ini apa
adanya, dan `/export` menserialisasi objek yang sama — jadi format berkas
unduhan dijamin identik dengan pratinjau, bukan dua implementasi yang bisa
menyimpang.

## Sisi siswa

### GET /api/student/quizzes — SISWA
Array kepesertaan (baris dibuat saat publish — tanpa join code):
```jsonc
[ { "participantId": 501, "status": "invited", "score": null,
    "joinedAt": null, "startedAt": null, "submittedAt": null, "kickReason": null,
    "violationCount": 0,  // total peringatan tercatat (kartu riwayat)
    "action": "join",     // join | wait | continue | view_result | locked
    "quiz": { "id": 12, "title": "…", "description": null, "status": "scheduled",
              "scheduledStartAt": "…", "scheduledEndAt": "…",
              "maxViolations": 3, "showResultToStudent": true, "passingScore": 70,
              "questionCount": 5,
              "totalPoints": 100,                    // jumlah bobot poin soal
              "teacherName": "Siti Rahmawati",       // pembuat quiz
              "subjects": [ { "id": 4, "name": "Matematika" } ],
              "academicYear": { "id": 1, "name": "2025/2026" } } } ]   // periode; null bila tak terkait
```
Endpoint ini sekaligus sumber **riwayat** siswa: filter item selesai
(`action: "view_result"`/`"locked"`) dan kelompokkan per periode
`quiz.academicYear`. Rata-rata nilai dihitung di klien dari `score` (abaikan
`null` = belum dinilai).
`action`: `join` (invited), `wait` (joined tapi quiz belum ongoing),
`continue` (joined saat ongoing / in_progress), `view_result`
(submitted/timed_out), `locked` (kicked/terminated/absent).

**Kerahasiaan skor (berlaku di daftar ini, `/submit`, dan `/result`):** `score`
siswa bernilai `null` sampai quiz selesai (`completed`/`endedAt` terisi) **dan**
guru mengizinkan (`showResultToStudent`) — aturan yang sama dengan `canReview`.
Monitor/hasil guru tidak terpengaruh.

### POST /api/student/participants/{participantId}/join — SISWA
Tanpa body (atau `{}`). `invited` → `joined`, merekam `joinedAt` + IP/UA.
Respons `{ "id": 501, "status": "joined", "joinedAt": "…" }`.
Quiz `completed|cancelled` → `409 "Ujian ini sudah berakhir"`; sudah bergabung →
`409`. Peserta milik siswa lain → `404`.

### GET /api/student/participants/{participantId}/waiting-room — SISWA (milik sendiri; polling)
```jsonc
{ "quiz": { "id": 12, "title": "…", "status": "scheduled",
            "scheduledStartAt": "…", "scheduledEndAt": "…" },
  "counts": { "joined": 10, "total": 30 },
  "participants": [ { "name": "Andi Pratama", "joined": true },
                    { "name": "Bella Wijaya", "joined": false } ] }   // urut nama
```
Hanya pemilik `participantId` (404 selain itu), hanya peserta quiz yang sama.
Sengaja minimal — tanpa id, NIS, kelas, status detail, atau data pribadi lain.
`joined` = pernah bergabung (`joinedAt` terisi). Deteksi guru menekan Start
tetap lewat polling `GET /api/student/quizzes` sampai `action: "continue"`.

### POST /api/student/participants/{participantId}/start — SISWA
Memulai attempt: quiz harus `ongoing` (`422` "Ujian belum dimulai oleh
pengawas"), status harus `joined|in_progress` (`422`), lalu membuat baris
`quiz_answers` (satu per soal, `position` urutan peserta, `option_order` acak
bila diaktifkan) dan `in_progress`. Idempoten — panggil ulang aman.
```jsonc
{ "participant": { "id": 501, "status": "in_progress", "startedAt": "…" },
  "serverTime": "…", "scheduledEndAt": "…" }
```

### GET /api/student/participants/{participantId}/questions — SISWA (milik sendiri)
Tanpa `isCorrect`/`explanation` — selamanya. Wajib sudah `start` (`409`).
```jsonc
{ "participant": { "id": 501, "status": "in_progress", "startedAt": "…" },
  "quiz": { "id": 12, "title": "…", "status": "ongoing", "scheduledEndAt": "…",
            "showResultToStudent": true, "passingScore": 70 },
  "serverTime": "…",
  "items": [ { "quizQuestionId": 40, "position": 1, "type": "multiple_choice",
               "content": "…", "imageUrl": null, "points": 1,
               "options": [ { "id": 101, "optionLabel": "A", "optionText": "…",
                              "imageUrl": null } ],          // urutan = option_order peserta
               "saved": { "selectedOptionId": 101, "answerText": null } } ] }
```
Esai: `options: []`, jawab lewat `answerText`.

### POST /api/student/participants/{participantId}/answers — SISWA
Satu atau banyak (≤ 200); hanya meng-UPDATE baris jawaban yang sudah dibuat saat
`start`:
```jsonc
// request
{ "answers": [ { "quizQuestionId": 40, "selectedOptionId": 101 },
               { "quizQuestionId": 42, "answerText": "Jawaban esai…" } ] }
// respons
{ "saved": 2, "rejected": 0,     // rejected = quizQuestionId tak dikenal
  "answeredCount": 10,           // soal terjawab pada attempt ini
  "remainingSeconds": 1799 }     // sisa waktu menurut jam server
```
Respons **hanya mengonfirmasi penyimpanan** — tidak ada skor, benar/salah,
maupun kunci selama ujian (field `score` lama dihapus; satu-satunya konsumen
web tidak membacanya). Penilaian server-side: MC dinilai seketika dari snapshot
opsi dan skor berjalan tetap dihitung untuk monitor guru; esai disimpan
mentah (`isCorrect/pointsAwarded` tetap NULL sampai grading). Ditolak `409`
bila status bukan `in_progress` atau quiz sudah selesai/jendela lewat.

### POST /api/student/participants/{participantId}/violations — SISWA
Batch `{ "violations": [ … ] }` (1-50, body ≤ 128 KB); lihat bagian
"Format pelanggaran" di depan untuk semantik `clientEventId` dan auto-terminate.
```jsonc
// respons
{ "recorded": 1,          // duplikat clientEventId => 0, tanpa error
  "ignored": 0,           // dibuang: APP_BACKGROUND di bawah toleransi + duplikat dedup jendela
  "deduped": 0,           // bagian `ignored` karena typeCode sama tercatat dalam VIOLATION_DEDUP_WINDOW_MS
  "violationCount": 3,
  "terminated": true }    // => status peserta "terminated", kirim SSE participant.terminated
```
Status selain `joined|in_progress` → `409`; `typeCode` tak dikenal → `422`
dengan `details.typeCode`.

**Toleransi keluar aplikasi (server):** event `APP_BACKGROUND` yang membawa
`durationMs` < `APP_EXIT_TOLERANCE_MS` (default 500) diabaikan — tidak
dicatat, tidak menambah hitungan, dilaporkan di `ignored`. Klien mobile mengirim
jeda apa adanya (termasuk jeda setelah aplikasi ditutup paksa) dan server yang
memutuskan. Event tanpa `durationMs` tetap dicatat seperti sebelumnya.
Idempotensi memakai `clientEventId` (sudah didukung; tidak perlu kunci baru).

### POST /api/student/participants/{participantId}/heartbeat — SISWA
Tanpa body.
```jsonc
{ "status": "in_progress", "serverTime": "…", "remainingSeconds": 1799 }
```
Tulis `last_seen_at` di-throttle (>20 dtk). Bila jendela `scheduledEndAt` sudah
lewat saat peserta masih `in_progress`, sesi ditutup di tempat menjadi
`timed_out` (+ skor, + event `participant.submitted reason="timed_out"`);
respons membawa status final.

### POST /api/student/participants/{participantId}/submit — SISWA
```jsonc
// request — jawaban terakhir opsional, disimpan dulu sebelum finalize
{ "answers": [ { "quizQuestionId": 42, "answerText": "…" } ] }
// respons
{ "status": "submitted",     // "timed_out" bila dikirim setelah jendela lewat
  "score": null,             // null selama quiz belum selesai/tidak diizinkan, atau esai belum dinilai
  "submittedAt": "…" }
```
Sudah `submitted|timed_out` → `409`; status lain selain `in_progress` → `409`.
Skor dihitung dari bobot snapshot soal; esai yang belum dinilai menurunkan
maksimum efektif sampai grading selesai.

### GET /api/student/participants/{participantId}/result — SISWA (milik sendiri)
Gerbang: pembahasan + kunci (`review`) hanya keluar bila quiz sudah selesai
(`completed` atau `endedAt` terisi) DAN guru mengizinkan
(`showResultToStudent`) — ditandai `canReview`.
```jsonc
{ "participant": { "id": 501, "status": "submitted", "score": 86.67,
                   "isPassed": true, "submittedAt": "…",
                   "violationCount": 2, "kickReason": null,
                   "startedAt": "…",
                   "lastViolation": { "typeCode": "APP_BACKGROUND", "label": "Aplikasi pindah ke latar belakang",
                                      "occurredAt": "…" } },   // null bila tidak ada
  "quiz": { "id": 12, "title": "…", "status": "completed", "endedAt": "…",
            "scheduledEndAt": "…", "passingScore": 70,
            "showResultToStudent": true,
            "subjects": [ { "id": 4, "name": "Matematika" } ] },
  "canReview": true,
  "items": [ { "position": 1, "type": "multiple_choice", "content": "…",
               "points": 1, "selectedOptionLabel": "B", "answerText": null,
               "isCorrect": true, "pointsAwarded": 1,
               "review": { "explanation": "15 + 27 = 42",
                           "options": [ { "optionLabel": "A", "optionText": "32",
                                          "isCorrect": false },
                                        { "optionLabel": "B", "optionText": "42",
                                          "isCorrect": true } ] } } ] }
```
Saat `canReview: false`, `review`, `isCorrect`, dan `pointsAwarded` per item
bernilai `null` — soal dan jawaban siswa tetap tampil, tetapi benar/salah,
poin per soal, kunci, dan pembahasan belum dibuka; `participant.score` dan
`isPassed` juga `null`. Saat `canReview: true`, `score`/`isPassed` `null`
artinya penilaian belum final (esai menunggu grading).

## Event SSE

`connected` (frame pertama, berisi `quizId/at`), `quiz.started`
(`startedBy/startedCount`), `quiz.ended` (`endedBy`), `participant.joined`,
`participant.started`, `participant.submitted` (`status` final / `reason:
"timed_out"`), `participant.kicked` (`reason`, `kickedBy`),
`participant.terminated` (`violationCount` — pengganti `participant.disqualified`
desain lama), `participant.heartbeat` (`at`), `violation.recorded`
(`typeCode/label/category/violationCount`). Bentuk frame:
`data: { "type", "quizId", "payload": {…}, "at" }` — payload berisi id integer.
Event tidak membawa token; hanya guru pemilik/admin yang menerima.

## Multi-instance & cache

Bila `REDIS_URL` diset: rate limiter, nonce signature, dan bus event SSE bekerja
lintas instance (akurat & konsisten); `cache` pada `/api/health` melaporkan
`"redis"`. Tanpa Redis (atau Redis mati) semua fallback ke memori per proses —
akurat untuk satu instance. Koneksi Redis yang putus tidak pernah membuat request
gagal (fail-fast + fallback).
