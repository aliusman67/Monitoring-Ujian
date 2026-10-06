import { prisma } from '@/lib/prisma';
import { created, handle, ok, parseBody } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { createAcademicYearSchema } from '@/lib/validators/master';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** GET /api/academic-years - daftar tahun ajaran + jumlah kelas. */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);

  const years = await prisma.academicYear.findMany({
    select: {
      id: true,
      name: true,
      isActive: true,
      _count: { select: { classes: true } },
    },
    orderBy: { name: 'desc' },
  });

  return ok(years.map(({ _count, ...rest }) => ({ ...rest, classCount: _count.classes })));
});

/** POST /api/academic-years - buat tahun ajaran baru (nonaktif). */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const body = await parseBody(request, createAcademicYearSchema);

  const year = await prisma.academicYear.create({
    data: { name: body.name, isActive: false },
    select: { id: true, name: true, isActive: true },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'academic_year.create',
    entityType: 'academic_year',
    entityId: year.id,
    request,
  });

  return created(year);
});
