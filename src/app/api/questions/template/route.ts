import { handle, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { questionTemplateQuerySchema } from '@/lib/validators/question';
import { sheetResponse, type SheetDefinition } from '@/lib/services/spreadsheet';

export const dynamic = 'force-dynamic';

/**
 * GET /api/questions/template - unduh template import soal.
 *
 * Baris contoh sengaja mencakup tiga tipe berbeda (pilihan ganda, benar/salah,
 * isian) agar guru langsung paham format tiap kolom. Pada format xlsx ditambahkan
 * sheet "Petunjuk" karena CSV tidak dapat memuat lebih dari satu tabel.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const { format } = parseQuery(request, questionTemplateQuerySchema);

  const contoh: Array<Record<string, string>> = [
    {
      pertanyaan: 'Berapakah hasil dari 2 + 3?',
      tipe: 'PILIHAN_GANDA',
      opsi_a: '4',
      opsi_b: '5',
      opsi_c: '6',
      opsi_d: '7',
      opsi_e: '',
      jawaban_benar: 'B',
      poin: '1',
      tingkat_kesulitan: 'MUDAH',
      mata_pelajaran: 'MTK',
      kelas: '7',
      pembahasan: '2 + 3 = 5',
      tag: 'aritmatika,penjumlahan',
    },
    {
      pertanyaan: 'Air mendidih pada suhu 100 derajat Celsius di permukaan laut.',
      tipe: 'BENAR_SALAH',
      opsi_a: 'Benar',
      opsi_b: 'Salah',
      opsi_c: '',
      opsi_d: '',
      opsi_e: '',
      jawaban_benar: 'A',
      poin: '1',
      tingkat_kesulitan: 'SEDANG',
      mata_pelajaran: 'IPA',
      kelas: '7',
      pembahasan: 'Pada tekanan 1 atm, air mendidih pada 100 derajat Celsius.',
      tag: 'fisika,suhu',
    },
    {
      pertanyaan: 'Ibu kota Indonesia adalah ___',
      tipe: 'ISIAN',
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      opsi_e: '',
      jawaban_benar: 'Jakarta',
      poin: '2',
      tingkat_kesulitan: 'MUDAH',
      mata_pelajaran: 'IPS',
      kelas: '8',
      pembahasan: 'Ibu kota Indonesia adalah Jakarta.',
      tag: 'geografi',
    },
  ];

  const sheets: SheetDefinition[] = [{ name: 'Soal', rows: contoh }];

  if (format === 'xlsx') {
    // Sheet penjelasan tiap kolom + nilai yang diterima.
    const petunjuk: Array<Record<string, string>> = [
      { kolom: 'pertanyaan', wajib: 'Ya', keterangan: 'Teks soal', nilai_yang_diterima: 'Teks bebas (minimal 5 karakter)' },
      { kolom: 'tipe', wajib: 'Ya', keterangan: 'Tipe soal', nilai_yang_diterima: 'PILIHAN_GANDA, JAWABAN_GANDA, BENAR_SALAH, ISIAN' },
      { kolom: 'opsi_a', wajib: 'Ya', keterangan: 'Teks opsi A', nilai_yang_diterima: 'Teks; kosongkan untuk tipe ISIAN' },
      { kolom: 'opsi_b', wajib: 'Ya', keterangan: 'Teks opsi B', nilai_yang_diterima: 'Teks; kosongkan untuk tipe ISIAN' },
      { kolom: 'opsi_c', wajib: 'Tidak', keterangan: 'Teks opsi C', nilai_yang_diterima: 'Teks' },
      { kolom: 'opsi_d', wajib: 'Tidak', keterangan: 'Teks opsi D', nilai_yang_diterima: 'Teks' },
      { kolom: 'opsi_e', wajib: 'Tidak', keterangan: 'Teks opsi E', nilai_yang_diterima: 'Teks' },
      {
        kolom: 'jawaban_benar',
        wajib: 'Ya',
        keterangan: 'Kunci jawaban',
        nilai_yang_diterima:
          'Label opsi (mis. A). JAWABAN_GANDA dipisah koma (mis. A,C). ISIAN berisi teks jawaban.',
      },
      { kolom: 'poin', wajib: 'Tidak', keterangan: 'Poin soal', nilai_yang_diterima: 'Angka 1-100 (default 1)' },
      { kolom: 'tingkat_kesulitan', wajib: 'Tidak', keterangan: 'Tingkat kesulitan', nilai_yang_diterima: 'MUDAH, SEDANG, SULIT (default SEDANG)' },
      { kolom: 'mata_pelajaran', wajib: 'Tidak', keterangan: 'Kode mata pelajaran', nilai_yang_diterima: 'Kode subject terdaftar, mis. MTK, IPA' },
      { kolom: 'kelas', wajib: 'Tidak', keterangan: 'Tingkat kelas', nilai_yang_diterima: 'Angka 1-12' },
      { kolom: 'pembahasan', wajib: 'Tidak', keterangan: 'Pembahasan jawaban', nilai_yang_diterima: 'Teks bebas' },
      { kolom: 'tag', wajib: 'Tidak', keterangan: 'Tag soal', nilai_yang_diterima: 'Beberapa tag dipisah koma, mis. aljabar,bilangan' },
    ];
    sheets.push({ name: 'Petunjuk', rows: petunjuk });
  }

  return sheetResponse(sheets, 'template-import-soal', format);
});
