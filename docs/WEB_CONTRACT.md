# Kontrak API untuk Portal Web (sumber kebenaran frontend–backend)

Seluruh endpoint memakai envelope `{ success: true, data, meta? }` /
`{ success: false, error: { code, message, details? } }`. Paginasi: query
`page`, `perPage`, `search`, `sortBy`, `sortDir`; meta `{ page, perPage, total, totalPages }`.
ID integer. Enum lowercase. Mutasi dari browser wajib header `x-csrf-token`
(diambil dari cookie `exam_csrf`; helper `api` di `src/lib/api-client.ts` melakukannya).

## Auth
- `POST /api/auth/login` `{ identifier, password }` → `{ user: { id, username, name, email, role, avatarUrl, mustChangePassword }, csrfToken, expiresAt }`
- `GET /api/auth/me` → profil + `role`, `nis`, `nip`, `classes: [{id,name,status}]`, `authStrategy`
- `POST /api/auth/logout` `{ allDevices? }`; `POST /api/auth/change-password` `{ currentPassword, newPassword }`
- **Menu profil (Topbar)** → dropdown tiga aksi: *Lihat Profil* (`/profile`), *Ganti Password* (`/profile#password` — hash membuka tab kedua), *Keluar* (POST logout → `/login`). Halaman `/profile` (admin/guru) memakai kedua endpoint di atas; tidak ada endpoint baru.
- `POST /api/auth/forgot-password` `{ identifier }`; `POST /api/auth/reset-password` `{ token, newPassword }`

## Dashboard
- `GET /api/dashboard/overview` → `{ role, cards: [{ key, label, value, hint? }], ongoing: QuizRingkas[], upcoming: QuizRingkas[] }`
  `QuizRingkas = { id, title, status, scheduledStartAt, scheduledEndAt, participantCount }`

## Users (admin)
- `GET /api/users?page&perPage&search&role&status` → `[{ id, username, name, email, role, status, nis?, nip?, classes: [{ id, name }], createdAt }]`
- `POST /api/users` `{ role: 'admin'|'guru'|'siswa', name, username?, email?, password, nis?, nip?, classId?, phone?, gender? }` (username default = nis/nip untuk guru/siswa)
- `GET /api/users/{id}`; `PATCH /api/users/{id}` (field sama, opsional; `status` untuk aktif/nonaktif); `DELETE /api/users/{id}` = nonaktifkan (`?hard=true` menolak bila ada riwayat ujian)
- `POST /api/users/{id}/temporary-password` → `{ userId, name, temporaryPassword, mustChangeOnLogin, message }` — plaintext hanya pada respons ini; UI menampilkannya sekali di dialog lalu tidak bisa diminta ulang. Password lama memang tidak dapat dilihat (hash bcrypt satu arah)
- `POST /api/users/import` multipart `file` + query `role`; `GET /api/users/template?role=` → blob xlsx. Kolom opsional siswa: `agama` (Islam/Kristen/Katolik/Hindu/Buddha/Khonghucu/Kepercayaan, case-insensitive; nilai lain ⇒ baris dilewati)

## Kelas & tahun ajaran (admin; **GET kelas/roster juga guru** — wizard quiz butuh daftar kelas & siswa)
- `GET /api/academic-years` → `[{ id, name, isActive, classCount }]`; `POST /api/academic-years` `{ name }`; `PATCH /api/academic-years/{id}/activate`
- `GET /api/classes?page&search&academicYearId&status` → `[{ id, name, status, academicYear: { id, name }, studentCount }]`
- `POST /api/classes` `{ name, academicYearId }` atau batch `{ classes: [{ name, academicYearId }] }`
- `PATCH /api/classes/{id}` `{ name?, status? }`
- `GET /api/classes/{id}/students` → `[{ siswaId, userId, nis, name, gender }]`
- `POST /api/classes/{id}/students` `{ studentIds: number[] }`; `DELETE /api/classes/{id}/students?studentId=`

## Bank soal (guru/admin)
- `GET /api/question-groups?page&search&status&subjectId` → `[{ id, title, description, status, subjectId, subject: { id, name } | null, creator: { id, name }, questionCount, createdAt }]`
- `POST /api/question-groups` `{ title, description?, subjectId? }`; `PATCH /api/question-groups/{id}` `{ title?, description?, status?, subjectId? }`; `DELETE` 409 bila masih berisi soal
- **UI Bank Soal group-first**: `/questions` tab utama = daftar judul ujian (label guru untuk QuestionGroup; `PATCH`/`DELETE` kini dipakai web, gated creator/admin via `GET /api/auth/me`), detail per kelompok di `/questions/group/{groupId}` (+ Tambah Soal/Import dengan `?groupId=` prapilih); list soal datar dipindah ke tab `?view=questions`. Payload API tidak berubah.
- `GET /api/subjects` → `[{ id, name }]` (master mapel read-only; dipakai cascade mapel → kelompok)
- `GET /api/questions?page&search&groupId&subjectId&type` → `[{ id, content, type, points, group: { id, title, subject: { id, name } | null }, optionCount, createdAt }]`; `meta` membawa `activeCount`/`draftCount` (footer "N soal · X aktif · Y draft")
- `GET /api/questions/{id}` → + `options: [{ id, optionLabel, optionText, isCorrect }]`, `explanation`, `imageUrl`
- `POST /api/questions` / `PUT /api/questions/{id}` `{ questionGroupId, type: 'multiple_choice'|'essay', content, points, explanation?, imageUrl?, options?: [{ optionLabel, optionText, isCorrect }] }` (essay: tanpa options; MC: tepat satu isCorrect). **Tipe esai DITUTUP untuk pembuatan baru**: `POST` essay ⇒ 422; `PUT` hanya boleh mempertahankan/mengedit esai lama (konversi MC → essay ditolak); baris impor bertipe essay ditolak per baris. UI `QuestionEditor` mengunci pilihan ke Pilihan Ganda kecuali saat mengedit esai lama.
- `DELETE /api/questions/{id}`; `GET /api/questions/template` blob (kolom: tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan)
- `POST /api/questions/import/preview` multipart `file` (+`groupId` opsional) → pratinjau dry-run `{ fileName, totalRows, validCount, invalidCount, firstInvalidRow, truncated, rows[≤500]: [{ rowNumber, title, valid, message, points, type }] }` — TANPA write; nomor baris = baris sheet asli
- `POST /api/questions/import` multipart `file` + `groupId` (**field form-data kanonik**; query `?groupId=` hanya fallback klien lama) → `{ jobId, totalRows, successRows, failedRows, errors[≤200] }`; baris invalid DILEWATI; **nol baris valid ⇒ 422** dengan detail sama; kolom `poin`/`bobot`/`points`/`skor` opsional (kosong → 1; rentang 0,25–1000; desimal koma diterima); duplikat dalam berkas / dalam kelompok ditolak per baris
- **Rich text `content`**: subset markup toolbar — `**b** *i* __u__ - daftar $rumus$ [teks](https://…)`; dirender komponen `<RichText/>` (exam, hasil, modal, wizard preview pakai `stripRichText`). Simpan apa adanya; tanpa sanitasi HTML karena renderer tak pernah menyuntikkan markup mentah.
- **Gambar soal**: form memanggil `POST /api/uploads/question-image` (multipart `file`, kirim via `api.upload`) → `{ url }`, nilai `url` itulah yang dikirim sebagai `imageUrl` ke POST/PUT questions. Browser WAJIB kompres dulu: resize sisi terpanjang ≤1600px + `canvas.toBlob('image/webp', 0.85)` (fallback jpeg). Base64 di `imageUrl` ditolak validasi server.

## Quiz (guru/admin)
- `GET /api/quizzes?page&search&status` → `[{ id, title, status, scheduledStartAt, scheduledEndAt, maxViolations, passingScore, agama, participantCount, creator: { id, name } }]`; `meta.statusCounts` = jumlah per status milik user (footer "1 berlangsung · 5 terjadwal · …")
- `GET /api/quizzes/{id}` → detail draft: + `targets: [{ id, classId?, studentId?, class?: { id, name }, student?: { id, nis, name } }]`, `questions: [{ id, sourceQuestionId, questionOrder, type, content, points }]`, flag perlindungan, `agama`
- `POST /api/quizzes` & `PATCH /api/quizzes/{id}` `{ title, description?, scheduledStartAt, scheduledEndAt, maxViolations, randomizeQuestions, randomizeAnswers, passingScore, showResultToStudent, agama?, targets: [{ classId } | { studentId }][], questions: [{ sourceQuestionId, points? }][] }`
- **Wizard step "Pilih Soal" group-first**: tab utama "Judul ujian" — klik judul = tarik SEMUA soal kelompoknya ke `questions` (dedupe, cap 200, klik lagi saat semuanya terpilih = keluarkan); chevron membuka checklist per soal; tab "Cari soal" untuk menambah satuan. Bentuk body tidak berubah.
- `GET /api/quizzes/participant-count?classIds=&studentIds=&agama=` → `{ count }` (agregat; estimasi peserta wizard sebelum publish)
- **Quiz ber-agama**: bila `agama` terisi, `publish` hanya mematerialisasi peserta yang `siswa.agama`-nya cocok (siswa tanpa agama TIDAK ikut); publish tanpa peserta cocok ⇒ 422. Dua quiz ber-agama BERBEDA boleh paralel (kohort lepas); agama NULL vs terisi tetap aturan bentrok lama.
- Konflik jadwal saat create/PATCH/publish → 409 `details: { conflicts: [{ id, title, scheduledStartAt, scheduledEndAt }] }`
- `POST /api/quizzes/{id}/publish` / `/start` / `/end`; `DELETE /api/quizzes/{id}` (draft = hapus, terpublish = batal)
- `GET /api/quizzes/{id}/waiting-room` → `{ quiz, counts: { invited, joined, inProgress, total }, participants: [{ id, user: { id, name, username }, classId, status, joinedAt }] }`
- `GET /api/quizzes/{id}/monitor/stream` penuh (12 koneksi) → 409 CONFLICT.
- `GET /api/quizzes/{id}/monitor` → `{ quiz, participants: [{ id, user, className, status, score (number|null), violationCount, lastViolationAt, lastSeenAt, answeredCount, correctCount }], violationTotals: [{ code, label, category, count }] }`
- `GET /api/quizzes/{id}/monitor/stream` → SSE event: `connected`, `quiz.started`, `quiz.ended`, `participant.joined|started|submitted|kicked|terminated|heartbeat`, `violation.recorded` (payload int ids)
- `GET /api/quizzes/{id}/participants/{participantId}` → detail + timeline pelanggaran `[{ id, typeCode, label, category, action, occurredAt, metadata }]` + answers
- `POST /api/quizzes/{id}/participants/{participantId}/kick` `{ reason }`
- `GET /api/quizzes/{id}/results` → `{ quiz, stats: { average, highest, lowest, passedCount, participantCount }, participants: [{ id, user, className, status, score|null, isPassed|null, violationCount, submittedAt, essayPending }] }`
- `GET /api/quizzes/{id}/report` → `{ quiz: { …, teacherName, classNames, participantCount, questionCount, packetName, maxViolations, randomizeQuestions, randomizeAnswers, passingScore }, stats: { average, highest, completed, stopped, totalWarnings, gradedCount }, columns: [{ code, label, category, count }], rows: [{ participantId, rank, name, nis, className, status, score|null, total, counts: { [typeCode]: n }, activity: { alih_tab, fullscreen, salin, tempel, klik_kanan, fokus }, submittedAt }], summary: { alerts, blocked, total, participantsWithAlerts, stoppedParticipants, completedParticipants } }` — layar "Detail Riwayat Quiz" (`/quizzes/{id}/report`); rincian baris yang dibuka diambil dari `GET /api/quizzes/{id}/participants/{pid}`
- `GET /api/quizzes/{id}/export/preview` → `ExportDoc` (lihat `src/components/quiz/types.ts: ExportDocView`): satu model dokumen yang dirender halaman pratinjau DAN diserialisasi endpoint `/export`, sehingga berkas unduhan identik dengan pratinjau. Berisi `xlsxAoa` (grid sheet pertama), `csvRaw` + `csvHeader` (isi berkas CSV persis, pemisah `;`), `rankTable`/`activityTable` (proyeksi PDF), `meta`, `aggregates`, `ringkasan`, `selectedActivity`, `signature`.
- Halaman pratinjau: `/quizzes/{id}/export/preview?format=xlsx|csv|pdf` — chrome spreadsheet untuk xlsx (tab sheet Hasil siswa/Ringkasan/Aktivitas), tabel + blok teks mentah untuk csv, lembar A4 portrait untuk pdf; tombol "Ekspor FORMAT" mengunduh dari `/export?format=`.
- `GET /api/quizzes/{id}/export?format=xlsx|csv|pdf&includeViolations&includeAnswers` → blob. Kolom tabel: `Rank, NIS, Nama siswa, Kelas, Nilai, Beralih tab, Fullscreen, Salin, Tempel, Klik kanan, Fokus, Peringatan, Status` (label status laporan: Selesai/Dihentikan/Tidak hadir/…). XLSX = sheet `Hasil siswa` (kepala laporan + agregat + tabel), `Ringkasan`, `Aktivitas` (+`Jawaban` bila diminta); CSV = satu tabel ber-pemisah `;` dengan header snake_case (`peringkat;nis;nama;…`); PDF = A4 portrait section 01 ringkasan / 02 peringkat / 03 aktivitas / pengesahan
- Grading esai: `GET /api/quizzes/{id}/grading` → `[{ participantId, userName, nis, className, status, essayCount, gradedCount, pendingCount, score }]`;
  `GET /api/quizzes/{id}/grading/{participantId}` → `{ participant, items: [{ answerId, position, type, content, points, answerText, selectedOptionLabel, pointsAwarded, isCorrect }] }`;
  `PATCH /api/quizzes/{id}/grading/answers/{answerId}` `{ pointsAwarded, isCorrect? }` (answerId = string id bigint quiz_answers)

## Siswa (web runner)
- `GET /api/student/quizzes` → `[{ participantId, status, action: 'join'|'wait'|'continue'|'view_result'|'locked', quiz: { id, title, description, status, scheduledStartAt, scheduledEndAt, maxViolations } }]`
- Akses halaman: `/api/users` dan `/api/classes` (beserta roster) hanya role admin; guru memakai endpoint quiz/questions/monitor.
- `POST /api/student/participants/{participantId}/join` → participant (invited→joined)
- `POST /api/student/participants/{participantId}/start` → `{ participant, serverTime }` (membuat baris jawaban bila belum)
- `GET /api/student/participants/{participantId}/questions` → `{ quiz: { id, title, scheduledEndAt, showResultToStudent }, items: [{ quizQuestionId, position, type, content, imageUrl, points, options: [{ id, optionLabel, optionText, imageUrl }], saved: { selectedOptionId, answerText } }] }` (urutan = position peserta; TANPA isCorrect)
- `POST /api/student/participants/{participantId}/answers` `{ answers: [{ quizQuestionId, selectedOptionId?, answerText? }] }` → `{ saved, rejected }`
- `POST /api/student/participants/{participantId}/heartbeat` → `{ status, serverTime, remainingSeconds }`
- `POST /api/student/participants/{participantId}/violations` `{ violations: [{ typeCode, clientEventId?, occurredAt?, metadata? }] }` → `{ recorded }`
- `POST /api/student/participants/{participantId}/submit` `{ answers? }` → hasil ringkas
- `GET /api/student/participants/{participantId}/result` → `{ participant, quiz, items: [...jawaban + kunci + explanation] , score, isPassed }` (di-gate showResultToStudent & status quiz)

## Kode error yang perlu ditangani form
`VALIDATION_ERROR` (details per-field), `CONFLICT` (unik / bentrok jadwal dengan `details.conflicts`), `FORBIDDEN`, `UNAUTHORIZED`, `NOT_FOUND`, `RATE_LIMITED`.
