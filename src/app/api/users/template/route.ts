import { handle, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { userTemplateQuerySchema } from '@/lib/validators/user';
import { sheetResponse } from '@/lib/services/spreadsheet';
import { RoleName } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/**
 * GET /api/users/template - unduh template impor pengguna.
 * Header ditulis Title Case agar enak dibaca (parser impor menormalisasi
 * trim/lowercase/spasi-underscore, jadi 'Jenis Kelamin' = 'jenis_kelamin').
 * Sheet data SELALU di depan — parser hanya membaca sheet pertama.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  const query = parseQuery(request, userTemplateQuerySchema);
  const isStudent = query.role === RoleName.STUDENT;

  const rows = isStudent
    ? [
        { NIS: '20251001', Nama: 'Contoh Siswa', Email: 'siswa@sekolah.sch.id', Kelas: '7A', 'Jenis Kelamin': 'L', Agama: 'Islam' },
        { NIS: '20251002', Nama: 'Contoh Siswa Dua', Email: '', Kelas: '7A', 'Jenis Kelamin': 'P', Agama: 'Kristen' },
      ]
    : [
        { NIP: '198501012005011001', Nama: 'Contoh Guru', Email: 'guru@sekolah.sch.id', 'Jenis Kelamin': 'P' },
        { NIP: '198602022006022002', Nama: 'Contoh Guru Dua', Email: '', 'Jenis Kelamin': 'L' },
      ];

  const cols = isStudent
    ? [{ width: 14 }, { width: 26 }, { width: 30 }, { width: 10 }, { width: 14 }, { width: 12 }]
    : [{ width: 24 }, { width: 26 }, { width: 30 }, { width: 14 }];

  const petunjuk: string[][] = isStudent
    ? [
        ['PETUNJUK IMPOR PENGGUNA — SISWA'],
        ['1. Jangan mengubah atau menghapus baris header (baris 1).'],
        ['2. Kolom wajib: NIS dan Nama.'],
        ['3. Kolom opsional: Email, Kelas, Jenis Kelamin (L/P), Agama.'],
        ['4. Username dibuat otomatis mengikuti NIS; password awal diisi dari nilai default di dialog impor.'],
        ['5. Kelas diisi nama kelas persis pada tahun ajaran aktif, contoh: "7A".'],
        ['6. Hapus baris contoh sebelum berkas diunggah.'],
      ]
    : [
        ['PETUNJUK IMPOR PENGGUNA — GURU'],
        ['1. Jangan mengubah atau menghapus baris header (baris 1).'],
        ['2. Kolom wajib: NIP dan Nama.'],
        ['3. Kolom opsional: Email dan Jenis Kelamin (L/P).'],
        ['4. Username dibuat otomatis mengikuti NIP; password awal diisi dari nilai default di dialog impor.'],
        ['5. Hapus baris contoh sebelum berkas diunggah.'],
      ];

  return sheetResponse(
    [
      { name: 'Template Pengguna', rows, cols },
      { name: 'Petunjuk', aoa: petunjuk, cols: [{ width: 100 }] },
    ],
    `template-import-${query.role}`,
    query.format,
  );
});
