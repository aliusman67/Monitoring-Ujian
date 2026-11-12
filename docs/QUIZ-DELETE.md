# Hapus Quiz — Portal Guru

Catatan perubahan fitur penghapusan quiz di web portal (menu **Ujian** `/quizzes`
dan **Riwayat** `/riwayat`). Berlaku sejak 3 November 2026.

## Perilaku final

### API — `DELETE /api/quizzes/{id}`

- **Hard delete permanen** untuk semua status quiz: baris `quiz` beserta SELURUH
  data turunannya dihapus dalam satu transaksi — pelanggaran (`violations`),
  jawaban (`quiz_answers`), peserta (`quiz_participants`); `quiz_targets` dan
  `quiz_questions` (+ opsinya) ikut terhapus via cascade DB. Urutan penghapusan
  wajib mengikuti FK `Restrict` (lihat `docs/ERD.md`).
- **Pengecualian status `ongoing`** → `409 CONFLICT`
  ("Akhiri quiz terlebih dahulu"). Siswa tidak boleh kehilangan ujian yang sedang
  dikerjakan; guru mengakhiri quiz dari halaman **Pantau** dulu, baru bisa hapus.
- **Otorisasi**: `requireStaff` + `assertOwnerOrAdmin` — guru hanya bisa menghapus
  quiz buatannya sendiri; admin bebas. Pelanggaran → `403 FORBIDDEN`.
- Setiap penghapusan dicatat ke `audit_logs` dengan action `quiz.delete`.
- Respons sukses: `204 No Content`.

### UI — Menu Ujian (`/quizzes`)

Tombol **Hapus** (merah) tampil di kolom Aksi untuk SEMUA status kecuali `ongoing`:

| Status    | Aksi                              |
|-----------|-----------------------------------|
| draft     | Lanjutkan · Hapus                 |
| scheduled | Detail · Edit · Hapus             |
| ongoing   | Pantau (tanpa Hapus — API 409)    |
| completed | Lihat Hasil · Hapus               |
| cancelled | Detail · Hapus                    |

Modal konfirmasi dengan peringatan permanen:
*"Quiz beserta seluruh data peserta, jawaban, dan hasil akan dihapus permanen
dan tidak dapat dikembalikan."*

### UI — Menu Riwayat (`/riwayat`)

Tombol **Hapus** di akhir kolom Aksi (Lihat Hasil · Laporan · Excel · CSV · Hapus),
disertai saran mengekspor Excel/CSV sebelum menghapus arsip. Modal dan perilaku
sama dengan halaman Ujian.

## Yang berubah dari desain lama

Sebelumnya `DELETE /api/quizzes/{id}` **tidak pernah menghapus** quiz yang sudah
terpublish — statusnya hanya diubah ke `cancelled` (prinsip "data ujian permanen"),
sehingga barisnya tetap muncul di daftar dan terasa "tidak bisa dihapus".
Sekarang penghapusan bersifat permanen dan menyeluruh; status `cancelled` masih
ada sebagai state (badge "Dibatalkan") tetapi bukan lagi efek dari DELETE.

Konsekuensi yang perlu dipahami pengguna: hasil penilaian yang sudah selesai
ikut hilang permanen. Ekspor Excel/CSV adalah satu-satunya cara mengarsipkan
sebelum menghapus.

## Riwayat iterasi (commit)

1. `dc2b295a` — feat: Add remove button in quizz menu.
   Tombol hapus/batalkan untuk scheduled (Ujian) dan Hapus di Riwayat; modal
   adaptif. Saat itu API lama masih hanya membatalkan (bukan menghapus).
2. `12d7f3d4` — feat: hard delete in admin only when exam has completed.
   API diubah jadi hard delete ber-cascade (kecuali `ongoing` → 409); sempat
   dibatasi quiz `completed` hanya boleh dihapus admin, menu Ujian/Riwayat
   sementara ditampilkan ke admin.
3. `f7619ddc` — feat: Teacher can be delete exam has completed.
   Keputusan final: akses hapus dikembalikan ke **guru pemilik** untuk semua
   status; pembatasan admin-only dicabut dan menu sidebar admin dikembalikan
   seperti semula (Dashboard · Pengguna · Kelas & Tahun Ajaran). Gating role
   `isAdminUser` di UI dihapus.

## File tersentuh

- `src/app/api/quizzes/[id]/route.ts` — handler DELETE (transaksi hard delete,
  blokir `ongoing`, audit `quiz.delete`)
- `src/app/(portal)/quizzes/page.tsx` — tombol Hapus per status + modal
- `src/app/(portal)/riwayat/page.tsx` — tombol Hapus + modal, state deleteTarget
- `src/lib/openapi.ts` + `docs/API.md` — dokumentasi endpoint mengikuti perilaku
- `src/components/portal/Sidebar.tsx` — tidak berubah (eksperimen menu admin
  sudah dikembalikan penuh)
