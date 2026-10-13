import { handle, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { userTemplateQuerySchema } from '@/lib/validators/user';
import { sheetResponse } from '@/lib/services/spreadsheet';
import { RoleName } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** GET /api/users/template - unduh template impor pengguna. */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  const query = parseQuery(request, userTemplateQuerySchema);

  const columns =
    query.role === RoleName.STUDENT
      ? [
          { nis: '20251001', nama: 'Contoh Siswa', email: 'siswa@sekolah.sch.id', kelas: '7A', jenis_kelamin: 'L', agama: 'Islam' },
        ]
      : [
          {
            nip: '198501012005011001',
            nama: 'Contoh Guru',
            email: 'guru@sekolah.sch.id',
            jenis_kelamin: 'P',
          },
        ];

  return sheetResponse(
    [{ name: 'pengguna', rows: columns }],
    `template-import-${query.role}`,
    query.format,
  );
});
