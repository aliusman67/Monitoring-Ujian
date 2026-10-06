import { Role } from '@prisma/client';
import { handle, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { userTemplateQuerySchema } from '@/lib/validators/user';
import { sheetResponse } from '@/lib/services/spreadsheet';

export const dynamic = 'force-dynamic';

/**
 * GET /api/users/template - unduh template impor pengguna.
 *
 * Dua baris contoh disertakan agar admin langsung memahami format kolom yang
 * diharapkan endpoint impor (kolom "kelas" hanya untuk siswa).
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  const query = parseQuery(request, userTemplateQuerySchema);

  const rows =
    query.role === Role.STUDENT
      ? [
          {
            nama: 'Budi Santoso',
            email: 'budi.santoso@contoh.sch.id',
            nis: '2025001',
            password: '',
            telepon: '081234567890',
            jenis_kelamin: 'L',
            kelas: '7A',
          },
          {
            nama: 'Siti Aminah',
            email: 'siti.aminah@contoh.sch.id',
            nis: '2025002',
            password: '',
            telepon: '081298765432',
            jenis_kelamin: 'P',
            kelas: '7A',
          },
        ]
      : [
          {
            nama: 'Ahmad Hidayat',
            email: 'ahmad.hidayat@contoh.sch.id',
            nip: '198500012020',
            password: '',
            telepon: '081200000001',
            jenis_kelamin: 'L',
          },
          {
            nama: 'Dewi Lestari',
            email: 'dewi.lestari@contoh.sch.id',
            nip: '199000022021',
            password: '',
            telepon: '081200000002',
            jenis_kelamin: 'P',
          },
        ];

  return sheetResponse(
    [{ name: 'Template', rows }],
    `template-import-${query.role.toLowerCase()}`,
    query.format,
  );
});
