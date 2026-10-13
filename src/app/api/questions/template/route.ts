import { handle, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { questionTemplateQuerySchema } from '@/lib/validators/question';
import { sheetResponse } from '@/lib/services/spreadsheet';

export const dynamic = 'force-dynamic';

/** GET /api/questions/template - unduh template impor bank soal. */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, questionTemplateQuerySchema);

  return sheetResponse(
    [
      {
        name: 'soal',
        rows: [
          {
            tipe: 'pilihan ganda',
            soal: 'Hasil dari 6 x 7 adalah ...',
            opsi_a: '36',
            opsi_b: '42',
            opsi_c: '48',
            opsi_d: '54',
            opsi_e: '',
            kunci: 'B',
            poin: 20,
            pembahasan: '6 x 7 = 42',
          },
          {
            tipe: 'essay',
            soal: 'Jelaskan cara menghitung luas lingkaran!',
            opsi_a: '',
            opsi_b: '',
            opsi_c: '',
            opsi_d: '',
            opsi_e: '',
            kunci: '',
            poin: 10,
            pembahasan: 'Luas = phi x r x r',
          },
        ],
      },
    ],
    'template-import-soal',
    query.format,
  );
});
