import { prisma } from '@/lib/prisma';
import { assertId, handle, ok } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/academic-years/{id}/activate - jadwalkan tahun ajaran aktif.
 *
 * Hanya satu baris yang boleh aktif; invariant dijaga ganda: transaksi di sini
 * DAN partial unique index academic_years_single_active di database.
 */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const yearId = assertId(id);

  await prisma.$transaction([
    prisma.academicYear.updateMany({ where: { isActive: true }, data: { isActive: false } }),
    prisma.academicYear.update({ where: { id: yearId }, data: { isActive: true } }),
  ]);

  writeAudit({
    actorId: auth.user.id,
    action: 'academic_year.activate',
    entityType: 'academic_year',
    entityId: yearId,
    request,
  });

  return ok({ message: 'Tahun ajaran diaktifkan' });
});
