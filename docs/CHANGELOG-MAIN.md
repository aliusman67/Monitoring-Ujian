# Changelog — Branch `main` (Rilis)

Catatan SEMUA update dari awal proyek sampai kondisi branch `main` terakhir,
untuk kedua aplikasi. `main` adalah branch stabil/rilis — perubahan masuk lewat
pull request dari `development` (web: PR #1–#31, mobile: PR #1–#5).

- **Web** — repo `Monitoring-Ujian`, referensi commit: `origin/main`
  (tip per 2026-10-29, `cb394bdb` Merge PR #31)
- **Mobile** — repo `mobile-quiz`, referensi commit: `origin/main`
  (tip per 2026-10-19, `5bbb0d6` Merge PR #5)

> ⚠️ `main` lokal bisa tertinggal dari `origin/main` (cek dengan
> `git rev-list --count main..origin/main`). Update yang sudah di-merge ke
> `main` tetapi BELUM ada di daftar di bawah = belum pernah di-fetch —
> jalankan ulang `git log origin/main --no-merges` untuk menyegarkan tabel ini.

Update yang masih ada di `development` dan belum masuk `main` dicatat terpisah
di [`CHANGELOG-DEVELOPMENT.md`](CHANGELOG-DEVELOPMENT.md).

## Web — Monitoring-Ujian (6 Okt → 29 Okt 2026)

| Tanggal | Commit | Perubahan |
|---|---|---|
| 2026-10-28 | `371b448d` | Update Pengelompokan soal & Disable Essai Endpoint |
| 2026-10-28 | `98539517` | Update Pengelompokan soal & Disable Essai Endpoint |
| 2026-10-28 | `1782b98f` | Fixing Setup |
| 2026-10-28 | `e661ddaf` | Fixing responsive layout |
| 2026-10-28 | `fdb55b63` | add setup |
| 2026-10-13 | `3bbc5239` | Fixing import user on admin role & add mapel field |
| 2026-10-13 | `2d58416a` | feat: pembatasan agama quiz, pratinjau impor soal, dan bobot per soal |
| 2026-10-13 | `30cf08c9` | update & add feature temporary password |
| 2026-10-13 | `14b19f37` | fix(export): normalisasi tipe writeBuffer exceljs 3.x ke ArrayBuffer |
| 2026-10-13 | `51c08a29` | Update Slicing UI & Fixing export detail exam |
| 2026-10-12 | `6a678500` | feat(api): waktu mulai dan pelanggaran terakhir pada hasil siswa |
| 2026-10-12 | `6f8f6fdc` | feat(api): total poin dan nama guru pada daftar quiz siswa |
| 2026-10-12 | `4cee77e1` | feat(api): info perangkat pada penolakan login sesi ganda |
| 2026-10-12 | `80909faa` | feat(api): toleransi keluar aplikasi divalidasi di server |
| 2026-10-12 | `ca2f6cb3` | fix(api): skor siswa hanya dibuka setelah quiz selesai dan diizinkan |
| 2026-10-12 | `3e84dc09` | fix(api): autosave jawaban siswa tidak lagi mengembalikan skor |
| 2026-10-11 | `189358b7` | chore: hapus konfigurasi mobile/ setelah aplikasi mobile pindah repo |
| 2026-10-11 | `1bf1b61c` | docs: perbarui stack mobile di CLAUDE.md menjadi Expo/React Native |
| 2026-10-11 | `aa9ee4e1` | fix(api): sembunyikan benar/salah dan poin per soal sebelum canReview |
| 2026-10-11 | `e2c7f6d6` | feat(api): sertakan violationCount pada daftar quiz siswa |
| 2026-10-11 | `92c56499` | feat(auth): batasi satu sesi aktif untuk akun siswa |
| 2026-10-11 | `1a1c3173` | feat(api): endpoint ruang tunggu sisi siswa |
| 2026-10-11 | `a8b64c07` | feat(api): sertakan periode tahun ajaran pada daftar quiz siswa |
| 2026-10-11 | `d8cd0b9d` | docs(api): jelaskan sumber waktu dan estimasi durasi ujian |
| 2026-10-11 | `07abb022` | feat(api): agama siswa dan tahun ajaran pada profil serta quiz |
| 2026-10-11 | `f0b16de3` | feat(api): tambahkan master mata pelajaran pada kelompok soal |
| 2026-10-11 | `29909d91` | feat(api): tambahkan questionCount pada daftar quiz siswa dan detail quiz |
| 2026-10-11 | `51f8a790` | chore: siapkan repo untuk aplikasi mobile Expo di mobile/ |
| 2026-10-07 | `f8c38b6b` | Fixing bank soal tools & custom text |
| 2026-10-07 | `5ee2336b` | FIxing Logout UI & Reset Password Form |
| 2026-10-07 | `abe85d5b` | Update login feature, using NIP & Slicing page for teacher |
| 2026-10-07 | `001b1731` | Restructure database to DBML schema and build web portal UI |
| 2026-10-06 | `8e71c7a6` | Fixing bug & update dockerfile |
| 2026-10-06 | `7e622005` | Update Docker compose dan env |
| 2026-10-06 | `6af2a76b` | update development API |
| 2026-10-06 | `420180de` | Monitoring Ujian |

## Mobile — mobile-quiz (11 Okt → 19 Okt 2026)

| Tanggal | Commit | Perubahan |
|---|---|---|
| 2026-10-19 | `39ae717` | chore(android): konfigurasi build APK debug & release lokal |
| 2026-10-19 | `5471fcc` | feat(layout): center icon in restoring state view |
| 2026-10-19 | `37be444` | feat(home): urutkan undangan quiz, sembunyikan jadwal lewat, maks. 2 card pada home |
| 2026-10-13 | `389ed62` | style: wrap cell content in a navigator |
| 2026-10-12 | `de6a461` | docs: exam protection, mode offline, tutup paksa, dan catatan package id |
| 2026-10-12 | `1d7ab7c` | fix(ui): safe area bawah, badge rata tengah, periode riwayat, tombol kartu quiz |
| 2026-10-12 | `f22e30e` | feat(result): hasil quiz dan tinjauan jawaban |
| 2026-10-12 | `ddb125c` | feat(exam): ruang quiz, waktu habis, dan layar ujian dihentikan |
| 2026-10-12 | `35336fe` | feat(quiz): detail quiz dan ruang tunggu |
| 2026-10-12 | `14b035e` | feat(auth): pemulihan sesi menunggu koneksi tanpa menghapus token |
| 2026-10-12 | `145b037` | feat(protection): antrean offline, penanda percobaan aktif, dan exam protection v2 |
| 2026-10-12 | `bb38d23` | feat: layar Beranda, Quiz, Riwayat, dan Profil |
| 2026-10-12 | `01c4a74` | feat: layar login sesuai desain dengan modal sesi ganda |
| 2026-10-12 | `7d1b14b` | feat: design system aplikasi siswa |
| 2026-10-12 | `f1384c1` | feat: sinkronkan kontrak API dengan perubahan backend |
| 2026-10-11 | `8901f4a` | chore: ESLint, Prettier, dan dokumentasi aplikasi mobile |
| 2026-10-11 | `68d7fd8` | feat: kerangka modul exam protection |
| 2026-10-11 | `c8af624` | feat: kerangka navigasi Expo Router dengan guard login |
| 2026-10-11 | `6e3ceae` | feat: lapisan API dan autentikasi siswa |
| 2026-10-11 | `4ecf6a3` | feat: tipe kontrak API dan skema Zod untuk aplikasi siswa |
| 2026-10-11 | `f720016` | feat: inisialisasi aplikasi Expo siswa (development build) |
| 2026-10-11 | `93470ce` | first commit |
