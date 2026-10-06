# Daftar endpoint

Base URL pengembangan: `http://localhost:3000`

Kolom **Akses**: `ADMIN`, `GURU`, `SISWA`, `SEMUA` (siapa pun yang sudah login), `PUBLIK`.

Semua endpoint menerima kedua jalur auth — cookie session maupun `Authorization: Bearer`. Request yang mengubah data lewat cookie session wajib menyertakan header `x-csrf-token`.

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
| POST | `/api/users/import` | ADMIN | Import CSV/Excel. Query: `role`, `defaultPassword`, `upsert`. |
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
| Fokus halaman | `TAB_SWITCH`, `WINDOW_BLUR` |
| Navigasi & fullscreen | `FULLSCREEN_EXIT`, `PAGE_RELOAD`, `PAGE_LEAVE_ATTEMPT` |
| Input & developer tools | `COPY_ATTEMPT`, `PASTE_ATTEMPT`, `RIGHT_CLICK`, `DEVTOOLS_OPEN`, `PRINT_SCREEN` |
| Proctoring kamera | `FACE_NOT_DETECTED`, `MULTIPLE_FACES`, `CAMERA_BLOCKED` |
| Lainnya | `NETWORK_DISCONNECT`, `OTHER` |

Tingkat keparahan (`LOW`/`MEDIUM`/`HIGH`) terisi otomatis per jenis bila tidak dikirim klien.

## Utilitas

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/health` | PUBLIK | Status API dan konektivitas database. |

## Pembatasan laju

| Endpoint | Batas |
|---|---|
| `/api/auth/login`, `/api/auth/token` | 20 per IP dan 8 per akun / 5 menit |
| `/api/auth/forgot-password` | 10 per IP dan 3 per email / 15 menit |
| `/api/student/quizzes/join` | 15 per siswa / 5 menit |
| `.../violations` | 120 per peserta / menit |

Melebihi batas membalas `429 RATE_LIMITED`.
