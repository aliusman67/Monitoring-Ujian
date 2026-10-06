# ERD basis data monitoring ujian

Sumber kebenaran skema ada di `prisma/schema.prisma`. Dokumen ini menjelaskan relasi dan keputusan desainnya.

## Diagram

```mermaid
erDiagram
    users ||--o{ sessions : "login web"
    users ||--o{ refresh_tokens : "login mobile/API"
    users ||--o{ password_reset_tokens : "reset"
    users ||--o{ class_enrollments : "siswa terdaftar"
    users ||--o{ classrooms : "wali kelas"
    users ||--o{ questions : "membuat"
    users ||--o{ quizzes : "membuat"
    users ||--o{ quiz_participants : "mengikuti"
    users ||--o{ import_jobs : "mengimpor"
    users ||--o{ audit_logs : "aktor"

    classrooms ||--o{ class_enrollments : "berisi"
    classrooms ||--o{ quiz_targets : "jadi target"

    subjects ||--o{ questions : "mengelompokkan"
    subjects ||--o{ quizzes : "mengelompokkan"

    questions ||--o{ question_options : "punya opsi"
    questions ||--o{ quiz_questions : "dipakai di"
    questions ||--o{ answers : "dijawab"

    quizzes ||--o{ quiz_questions : "memuat"
    quizzes ||--o{ quiz_targets : "ditujukan ke"
    quizzes ||--o{ quiz_participants : "diikuti"

    quiz_questions ||--o{ answers : "jawaban"
    question_options ||--o{ answers : "opsi dipilih"

    quiz_participants ||--o{ answers : "mengisi"
    quiz_participants ||--o{ violation_logs : "memicu"
```

## Tabel inti

| Tabel | Peran |
|---|---|
| `users` | Satu tabel untuk ADMIN, TEACHER, STUDENT; dibedakan kolom `role`. NIS khusus siswa, NIP khusus guru/admin. |
| `sessions` | Auth jalur web. Token opaque, state di server sehingga bisa dicabut seketika. |
| `refresh_tokens` | Auth jalur API/mobile. Rotasi dengan `replaced_by_id` untuk mendeteksi token dipakai ulang. |
| `password_reset_tokens` | Token reset sekali pakai, hanya disimpan sebagai hash. |
| `classrooms` + `class_enrollments` | Kelas per tahun ajaran; relasi many-to-many agar siswa dapat pindah kelas antar tahun. |
| `subjects` | Mata pelajaran. |
| `questions` + `question_options` | Bank soal. Opsi terpisah agar jumlah pilihan fleksibel dan jawaban dapat direferensikan dari `answers`. |
| `quizzes` | Konfigurasi ujian: jadwal, durasi, maks pelanggaran, acak soal, KKM, kode join. |
| `quiz_questions` | Susunan soal per quiz; menyimpan `order_index` dan `points` yang menimpa bobot bawaan soal. |
| `quiz_targets` | Kelas yang menjadi peserta; dasar validasi bentrok jadwal. |
| `quiz_participants` | Satu baris per siswa per quiz. Menyimpan status, deadline individual, hasil, dan agregat pelanggaran. |
| `answers` | Jawaban per soal per peserta; sudah dinilai saat disimpan. |
| `violation_logs` | Catatan pelanggaran mentah beserta metadata deteksi. |
| `import_jobs` | Riwayat import CSV/Excel beserta rincian baris gagal. |
| `audit_logs` | Jejak aksi sensitif: login, nonaktifkan user, start/end quiz, kick, export. |

## Keputusan desain yang perlu diketahui

**Satu tabel `users`, bukan tabel terpisah per role.** Ketiga role berbagi alur auth, reset password, dan audit yang sama. Memisahkannya akan menduplikasi semua itu. Perbedaan field ditangani lewat kolom opsional (`nis`, `nip`) yang divalidasi di layer aplikasi sesuai role.

**Penghapusan pengguna adalah penonaktifan.** `isActive = false` plus pencabutan session. Menghapus baris `users` akan merusak jejak hasil ujian dan audit yang merujuk padanya.

**`total_violations` dan `last_violation_at` didenormalisasi di `quiz_participants`.** Live monitoring di-poll berulang kali selama ujian; menghitung ulang agregat dari `violation_logs` pada setiap polling akan membebani database secara tidak perlu. Nilai mentahnya tetap ada di `violation_logs` untuk audit.

**`deadline_at` disimpan per peserta, bukan satu waktu global per quiz.** Siswa yang bergabung terlambat tetap mendapat durasi penuh, selama tidak melewati `scheduled_end_at` quiz.

**`question_order` disimpan sebagai array di `quiz_participants`.** Saat opsi acak soal aktif, urutan dikunci sekali saat peserta mulai, sehingga memuat ulang halaman tidak mengacak ulang soal.

**Skor disimpan sebagai `Decimal(6,2)` yang diskalakan ke 0–100.** Bobot total tiap quiz berbeda; skala tetap membuat leaderboard dan rata-rata antar quiz sebanding. Nilai mentahnya tetap ada di `raw_points` / `max_points`.

**`answers` punya FK ke `quiz_questions` sekaligus `questions`.** FK ke `quiz_questions` menjaga keunikan satu jawaban per soal per peserta dan membawa bobot yang berlaku; FK ke `questions` mempermudah pelaporan lintas quiz.

## Indeks

Indeks dipasang pada kolom yang dipakai untuk filter dan pengurutan di jalur panas:

- `quiz_participants(quiz_id, status)` — tabel live monitoring dan waiting room.
- `quiz_participants(quiz_id, score)` — leaderboard.
- `violation_logs(participant_id, detected_at)` — linimasa pelanggaran.
- `violation_logs(participant_id, type)` — agregasi per kategori.
- `quizzes(status, scheduled_start_at)` — daftar quiz dan pengecekan bentrok jadwal.
- `users(role, is_active)` dan `users(full_name)` — daftar dan pencarian pengguna.
- `sessions(expires_at)` — pembersihan session kedaluwarsa.
