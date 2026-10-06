# ERD basis data monitoring ujian (skema DBML, migrasi 2026-10)

Sumber kebenaran skema ada di `prisma/schema.prisma` (baseline migration
`20261006171054_baseline`). Dokumen ini menjelaskan relasi dan keputusan desainnya.

## Diagram

```mermaid
erDiagram
    roles ||--o{ users : "role"
    users ||--o| siswa : "profil siswa"
    users ||--o| guru : "profil guru"
    users ||--o{ sessions : "login web"
    users ||--o{ auth_sessions : "login mobile/API"
    users ||--o{ password_reset_tokens : "reset"
    users ||--o{ question_groups : "membuat"
    users ||--o{ quizzes : "membuat"
    users ||--o{ quiz_participants : "mengikuti"

    academic_years ||--o{ classes : "tahun ajaran"
    classes ||--o{ student_classes : "anggota"
    siswa ||--o{ student_classes : "riwayat kelas"
    siswa ||--o{ quiz_targets : "target individu"
    classes ||--o{ quiz_targets : "target kelas"
    classes ||--o{ quiz_participants : "snapshot kelas"

    question_groups ||--o{ questions : "bank soal"
    questions ||--o{ question_options : "opsi"
    questions ||--o{ quiz_questions : "sumber snapshot"

    quizzes ||--o{ quiz_questions : "snapshot soal"
    quizzes ||--o{ quiz_targets : "target"
    quizzes ||--o{ quiz_participants : "peserta"
    quizzes ||--o{ violations : "pelanggaran"

    quiz_questions ||--o{ quiz_question_options : "snapshot opsi"
    quiz_questions ||--o{ quiz_answers : "dijawab"
    quiz_question_options ||--o{ quiz_answers : "opsi dipilih"
    quiz_participants ||--o{ quiz_answers : "mengisi"
    quiz_participants ||--o{ violations : "memicu"
    violation_types ||--o{ violations : "jenis"

    users ||--o{ import_jobs : "mengimpor"
    users ||--o{ audit_logs : "aktor"
```

## Tabel inti

| Tabel | Peran |
|---|---|
| `roles` + `users` | Role menjadi data (`admin`, `guru`, `siswa`), bukan enum. `users` menyimpan autentikasi (`username` unik, `email` unik opsional, `password_hash`, `status`); penonaktifan = `status inactive` + `deactivated_at`. |
| `siswa` / `guru` | Profil per role dengan `nis` / `nip` unik; riwayat kelas siswa hanya lewat `student_classes`. |
| `sessions` | Auth jalur web (cookie, server-side, CSRF double-submit). Dipertahankan di luar DBML. |
| `auth_sessions` | Auth jalur mobile/API: hash refresh token + `device_id`. Rotasi memakai `replaced_by_id`; pemakaian token yang sudah dicabut = indikasi pencurian -> seluruh sesi user dicabut. |
| `academic_years` + `classes` + `student_classes` | Kelas per tahun ajaran; maksimal satu tahun ajaran aktif dijaga partial unique index `academic_years_single_active`. |
| `question_groups` + `questions` + `question_options` | Bank soal. Tipe hanya `multiple_choice` & `essay`. Group diarsipkan lewat `status`, penghapusan hanya untuk group kosong (FK RESTRICT). |
| `quizzes` | Konfigurasi ujian: jendela `scheduled_start_at`/`scheduled_end_at` (sekaligus deadline pengerjaan — tidak ada durasi per peserta), `max_violations`, acak soal/opsi, `passing_score`, `show_result_to_student`. |
| `quiz_targets` | Target publish: per baris tepat satu dari `class_id` / `student_id` (validasi XOR di aplikasi; NULL distinct pada unique index Postgres). |
| `quiz_questions` + `quiz_question_options` | **Snapshot** soal & opsi yang disalin dari bank soal saat publish; tidak berubah setelahnya, sehingga edit bank soal tidak memengaruhi ujian berjalan/riwayat. `source_question_id` merujuk `questions.id` (SET NULL bila sumber dihapus). |
| `quiz_participants` | Satu baris per siswa per quiz, dimaterialisasi saat publish dengan snapshot `class_id`. Status: `invited, joined, in_progress, submitted, timed_out, kicked, terminated, absent`. `violation_count` & `last_violation_at` didenormalisasi untuk live monitoring; `score` Decimal(5,2) 0-100, NULL sampai ada nilai tergraded. |
| `quiz_answers` | Baris dibuat saat attempt dimulai (satu per soal): `position` = urutan soal yang diterima peserta, `option_order` = urutan opsi acaknya (JSON). Autosave = UPDATE baris ini. `answer_text` menampung jawaban esai; `is_correct`/`points_awarded` esai NULL sampai dinilai guru. |
| `violation_types` + `violations` | Lookup jenis pelanggaran (code/label/category) + catatan kejadian. `client_event_id` unik per peserta = idempotensi event klien; severity/durasi/screenshot dilipat ke `metadata`; `action` = `warning` atau `terminated` (pelanggaran pemicu auto-terminate). |
| `import_jobs` / `audit_logs` | Tabel operasional di luar DBML, dipertahankan dengan id integer. |

## Keputusan desain yang perlu diketahui

**Snapshot soal, bukan referensi hidup.** `quiz_questions` menyalin konten/tipe/bobot
saat publish. Konsekuensi: bank soal bebas diedit kapan pun; riwayat ujian kekal;
`answers` tidak lagi butuh FK ke bank soal.

**Urutan soal & opsi per peserta disimpan di `quiz_answers`.** `position` dan
`option_order` dikunci saat attempt dimulai, sehingga reload tidak mengacak ulang
dan guru tetap bisa merekonstruksi apa yang dilihat peserta.

**Deadline global, bukan per peserta.** Jendela `scheduled_end_at` quiz adalah
batas semua peserta; yang masih `in_progress` saat lewat diubah `timed_out` dan
yang tidak pernah join menjadi `absent` (route `end` + sweep berkala).

**Skor disimpan denormal (`score`), agregat lain dihitung on-the-fly.**
Leaderboard/export butuh sort by score; `raw_points` dkk. dihapus dan dihitung
lewat satu `groupBy` per quiz (pola batch yang sama dengan sweep timeout).

**Penilaian esai manual.** Autosave esai hanya menyimpan `answer_text`; guru
menilai lewat `PATCH /api/quizzes/{id}/grading/answers/{answerId}` yang
meng-clamp poin ke bobot soal dan menghitung ulang skor peserta dalam transaksi
yang sama.

**Hard delete bukan operasi aplikasi.** Peserta/quiz/creator saling mengunci
lewat FK RESTRICT agar jejak ujian permanen; "hapus" pengguna = nonaktif,
"hapus" quiz terpublish = `cancelled`. Group soal hanya bisa dihapus bila kosong.

**Id integer autoincrement; bigint untuk tabel bervolume tinggi** (`quiz_answers`,
`violations`). JWT `sub` = string dari id integer; respons JSON men-serialize
BigInt/Decimal menjadi number lewat `serializePayload` di `src/lib/http.ts`.

## Indeks

- `quiz_participants(quiz_id, user_id)` unique; `(quiz_id, status)`, `(quiz_id, class_id)`, `user_id`, `class_id` — waiting room, monitor, leaderboard.
- `quiz_answers(quiz_participant_id, quiz_question_id)` unique; `(quiz_participant_id, position)` — runner siswa.
- `violations(quiz_participant_id, client_event_id)` unique (idempotensi); `(quiz_participant_id, occurred_at)` — linimasa.
- `quizzes(status, scheduled_start_at)` — daftar & pengecekan bentrok jadwal.
- `auth_sessions(user_id, revoked_at)`, `(expires_at)` — pembersihan sesi.
- `academic_years(is_active) WHERE is_active` (partial unique, raw SQL di baseline) — satu tahun ajaran aktif.
