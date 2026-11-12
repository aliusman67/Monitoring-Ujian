# Changelog — Branch `development` (Belum Dirilis)

Catatan update di branch `development` yang **belum masuk `main`** — yaitu
seluruh pekerjaan sejak merge `main` terakhir, dari awal sampai titik terkini.
History `development` = riwayat `main` penuh (lihat
[`CHANGELOG-MAIN.md`](CHANGELOG-MAIN.md)) **plus** commit di bawah.

- **Web** — repo `Monitoring-Ujian`, selisih `origin/main..development`
  (29 Okt → 3 Nov 2026, tip `f7619ddc`)
- **Mobile** — repo `mobile-quiz`, selisih `origin/main..development`
  (29 Okt → 3 Nov 2026, tip `a9a9419`)

> ⚠️ Semua baris di file ini BELUM ada di rilis `main` — deploy produksi
> (VPS 0xnote.tech) baru menampilkan tabel `main`. Saat PR development → main
> di-merge, pindahkan barisnya ke `CHANGELOG-MAIN.md` lalu segarkan dari git:
> `git log origin/main..development --no-merges --date=short --pretty='| %ad | \`%h\` | %s |'`

## Sorotan development (web)

- **Hapus Quiz** — hard delete permanen oleh guru pemilik, semua status kecuali
  `ongoing` (blokir 409), ber-cascade ke peserta/jawaban/pelanggaran + audit
  log; tombol Hapus di menu Ujian & Riwayat. Detail desain:
  [`QUIZ-DELETE.md`](QUIZ-DELETE.md). (`238da2e9`…`f7619ddc`)
- **Penegakan HMAC signature** (`648a4131`) — pasangan klien mobile `523c4cb`.
- **Jadwal ujian & auto-close EOD** (`3db39b68`, `bf36160c`).
- **Anti-cheat & violation** (`10cf6c92`, `2f8f3951`, `48434a64`).
- **Stabilitas** — memory leak Redis (`e928554a`), memori Docker (`8098c9a4`).
- **Keamanan** — audit RBAC & guard halaman (`8996e77f`), batas input
  (`aa044d48`), upload gambar soal (`a2d7b78b`).

## Web — Monitoring-Ujian (29 Okt → 3 Nov 2026, belum di main)

| Tanggal | Commit | Perubahan |
|---|---|---|
| 2026-11-03 | `f7619ddc` | feat: Teacher can be delete exam has completed |
| 2026-11-03 | `12d7f3d4` | feat: hard delete in admin only when exam has completed |
| 2026-11-03 | `dc2b295a` | feat: Add remove button in quizz menu |
| 2026-11-03 | `648a4131` | Activate HMAC signature enforcement |
| 2026-11-03 | `a2d7b78b` | Fixing file upload |
| 2026-11-03 | `10cf6c92` | Fixing Concurrent Checking in Violation |
| 2026-10-31 | `bf36160c` | Add Scheduled Exam |
| 2026-10-31 | `3db39b68` | Fixing EOD scheduled |
| 2026-10-30 | `2f8f3951` | Fixing violation Bug |
| 2026-10-30 | `e928554a` | Fixing Memory leak in redis service |
| 2026-10-30 | `48434a64` | adjust violation |
| 2026-10-29 | `8098c9a4` | Bug Memory Docker |
| 2026-10-29 | `8996e77f` | Security Audit & Fixing RBAC |
| 2026-10-29 | `aa044d48` | Fixing input lenght in student/techers |
| 2026-10-29 | `238da2e9` | Sync Violations |

## Mobile — mobile-quiz (29 Okt → 3 Nov 2026, belum di main)

| Tanggal | Commit | Perubahan |
|---|---|---|
| 2026-11-03 | `a9a9419` | Fixing Bug Image Render in Exam |
| 2026-11-03 | `523c4cb` | Add signature verification in client |
| 2026-11-03 | `437146c` | Fixing UI & Adjust Dimensity screen |
| 2026-10-31 | `0d598be` | Fixing Join button |
| 2026-10-30 | `f90c907` | add splash screen, fixing delay alert, add image in exam, add device security |
| 2026-10-29 | `14a75a4` | Update violation check, Device Security, fixing login |
