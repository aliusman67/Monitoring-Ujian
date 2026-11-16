import { handle, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { exportUsersSchema } from '@/lib/validators/user';
import { RoleName } from '@/lib/roles';
import { sheetResponse } from '@/lib/services/spreadsheet';
import {
  MAX_EXPORT_ROWS,
  buildUsersWorkbook,
  fetchUsersForExport,
  toUserExportRows,
} from '@/lib/services/user-export';

export const dynamic = 'force-dynamic';

const ROLE_LABEL: Record<RoleName, string> = {
  [RoleName.ADMIN]: 'Admin',
  [RoleName.TEACHER]: 'Guru',
  [RoleName.STUDENT]: 'Siswa',
};

/**
 * GET /api/users/export - unduh daftar pengguna (admin).
 * xlsx (default) terhias mengikuti laporan hasil quiz; csv polos dengan kolom
 * yang sama. Menghormati filter daftar (role/status/classId/search) dan
 * mengekspor SEMUA baris yang cocok, bukan hanya halaman aktif — dibatasi
 * MAX_EXPORT_ROWS baris.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  const query = parseQuery(request, exportUsersSchema);

  const users = await fetchUsersForExport(query);
  const rows = toUserExportRows(users);

  const now = new Date();
  const dateStamp = now.toISOString().slice(0, 10);

  if (query.format === 'csv') {
    return sheetResponse([{ name: 'pengguna', rows }], `pengguna-${dateStamp}`, 'csv');
  }

  const filterParts = [
    `Role: ${query.role ? ROLE_LABEL[query.role] : 'Semua'}`,
    `Status: ${query.status === 'active' ? 'Aktif' : query.status === 'inactive' ? 'Nonaktif' : 'Semua'}`,
  ];
  if (query.search) filterParts.push(`Pencarian: "${query.search}"`);
  if (users.length >= MAX_EXPORT_ROWS) filterParts.push(`Dibatasi ${MAX_EXPORT_ROWS} baris pertama`);

  const buffer = await buildUsersWorkbook(rows, {
    filterLine: filterParts.join(' · '),
    generatedAt: now,
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="pengguna-${dateStamp}.xlsx"`,
    },
  });
});
