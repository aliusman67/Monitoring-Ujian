# Devlog 2026-11-14 — Perbaikan C1: dedup & penggabungan APP_BACKGROUND

- **Repo:** `Monitoring-Ujian`, branch `fix/c1-violation-dedup-merge` (dari `main` `26517b1`)
- **Pasangan mobile:** `mobile-quiz`, branch `fix/exam-protection-revalidation`
  (lihat `docs/devlog/2026-11-14-c1-h1-h2.md` di repo mobile)
- **Endpoint:** `POST /api/student/participants/{participantId}/violations`

## Latar belakang

Temuan C1: siswa bisa keluar aplikasi lama tanpa tercatat. Re-validasi
menemukan dua masalah di server, di samping masalah klien yang diperbaiki di
repo mobile.

1. **Dedup dalam batch mengabaikan waktu.** Hanya event pertama per tipe yang
   disimpan dari satu request. Antrean offline yang berisi beberapa kali keluar
   berjauhan (mis. mode pesawat, keluar 3 kali beberapa menit) diciutkan
   menjadi satu pelanggaran.
2. **Dedup lintas-request memakai jam server, bukan `occurredAt`, dan
   membuang event.** Jendela dihitung dari `now` server sehingga tidak sama
   dengan aturan klien, dan durasi event yang dibuang hilang.

Toleransi keluar aplikasi sudah 500 ms sejak `80909fa`
(`APP_EXIT_TOLERANCE_MS`, default di `src/lib/env.ts`); tidak ada perubahan
nilai.

## Aturan baru (hanya APP_BACKGROUND)

- Event `APP_BACKGROUND` di bawah toleransi tetap diabaikan, seperti sebelumnya.
- Jangkar = pelanggaran `APP_BACKGROUND` yang sudah tercatat. Event yang
  `occurredAt`-nya dalam `VIOLATION_DEDUP_WINDOW_MS` (10 dtk) **setelah**
  jangkar dianggap satu aksi dengan jangkar itu.
- Event tersebut **digabung**: `metadata.durationMs` jangkar diperpanjang
  menjadi `akhir terjauh − awal jangkar`; `violationCount` tidak bertambah.
- Event di luar jendela menjadi pelanggaran baru, termasuk antar-item dalam
  satu batch.
- Acuan waktu adalah `occurredAt` efektif (setelah clamp ke rentang sesi),
  bukan waktu request diterima.
- Penggabungan memakai `max()`, sehingga retry atau flush ganda tidak menambah
  durasi maupun jumlah pelanggaran.
- Tipe pelanggaran lain **tidak berubah**: pertama per tipe dalam batch +
  jendela berbasis jam server.

Respons endpoint mendapat field baru `merged` (jumlah item yang digabung;
juga ikut dihitung di `ignored`). Klien mobile mengabaikan field tak dikenal.

## Commit

| Commit | Perubahan |
|---|---|
| `c1efdac` | feat(test): tambah script test node:test + tsx |
| `7bcbea1` | refactor(violations): ekstrak toleransi & dedup ke fungsi murni |
| `0bafb5f` | fix(violations): dedup APP_BACKGROUND berbasis jendela occurredAt (C1) |
| `1477b2d` | fix(violations): gabungkan durasi APP_BACKGROUND dalam jendela dedup (C1) |

## File

- `src/lib/violation-dedup.ts` — fungsi murni: `applyAppExitTolerance`,
  `dedupFirstPerType`, `dropRecentTypes`, `effectiveOccurredAt`,
  `planAppExits`.
- `src/app/api/student/participants/[participantId]/violations/route.ts` —
  memisahkan `APP_BACKGROUND` dari tipe lain, mengambil baris jangkar dalam
  rentang `(min occurredAt − jendela, max occurredAt]`, menyimpan baris baru,
  dan memperbarui `metadata.durationMs` jangkar yang diperpanjang. Semua di
  dalam transaksi yang memegang `pg_advisory_xact_lock` per peserta.
- `tests/violation-dedup.test.ts` — 23 test.
- `package.json` — script `test`: `node --import tsx --test "tests/**/*.test.ts"`.
  Tidak ada dependensi baru (`tsx` dan `@types/node` sudah ada).

## Verifikasi

- `npm test`: 23 lolos. `npx tsc --noEmit` bersih.
- Integrasi FE–BE (2026-11-14, BE lokal `next dev`, DB `db_quiz_pkm`, akun guru
  dan siswa 20251000, quiz uji `[TEST C1]` dengan `maxViolations: 0`):

| Skenario | Hasil |
|---|---|
| A. Keluar 0,6 dtk tercatat (count 1) | PASS |
| A. Respons membawa field `merged` (server memuat kode branch) | PASS |
| B. Keluar 60 dtk 2 dtk kemudian digabung (count tetap 1) | PASS |
| B. Durasi jangkar = 62.000 ms | PASS |
| C. Retry B tidak menambah count | PASS |
| D. Retry A tidak menambah count | PASS |
| C/D. Durasi tetap 62.000 ms setelah retry | PASS |
| E. Batch offline 2 keluar berjauhan → 2 tercatat (count 3) | PASS |
| F. 499 ms diabaikan | PASS |
| F. 500 ms dalam jendela digabung (count tetap 3) | PASS |
| G. COPY_ATTEMPT ganda dalam batch → 1 tercatat (aturan lama) | PASS |

Quiz uji dihapus dan sesi siswa/guru di-logout setelah pengujian.

## Insiden saat pengujian

Pada percobaan pertama, quiz uji id 53 sempat terkirim ke siswa lain (NIS
20251003) selama ±1 menit dengan status `invited`. Penyebab: skrip mengisi
`targets[].studentId` dengan ID user, padahal field itu merujuk ID tabel
siswa. Quiz langsung dihapus (DELETE 204; peserta, target, dan soal ikut
terhapus). Skrip kemudian membuat quiz sebagai draft dan memverifikasi NIS
target sebelum publish. Bila siswa tersebut sempat membuka aplikasi pada menit
itu, satu pengingat lokal bisa terjadwal di perangkatnya; pengingat itu
dibatalkan saat daftar ujiannya dimuat ulang (perbaikan H2 di mobile).

## Sisa pekerjaan

- Dashboard guru hanya menerima event realtime `violation.recorded`; durasi
  yang digabung baru terlihat setelah refresh. Event `violation.updated`
  bisa ditambahkan terpisah bila diperlukan.
- Cek env produksi: `APP_EXIT_TOLERANCE_MS=500` dan
  `VIOLATION_DEDUP_WINDOW_MS=10000` (harus sama dengan konstanta mobile
  `APP_EXIT_TOLERANCE_MS` dan `RECORD_DEDUP_WINDOW_MS`).
- PRD (`docs/mobile/…`, OQ-02) masih menyebut toleransi 2 detik.
