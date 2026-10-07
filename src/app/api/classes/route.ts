import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { createClassSchema, listClassesSchema } from '@/lib/validators/master';
import { writeAudit } from '@/lib/audit';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** GET /api/classes - daftar kelas (admin & guru; guru butuh untuk target quiz). */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listClassesSchema);

  const where: Prisma.ClassWhereInput = {
    ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [total, classes] = await prisma.$transaction([
    prisma.class.count({ where }),
    prisma.class.findMany({
      where,
      select: {
        id: true,
        name: true,
        status: true,
        academicYear: { select: { id: true, name: true } },
        _count: { select: { studentClasses: true } },
      },
      orderBy: [{ academicYear: { name: 'desc' } }, { name: 'asc' }],
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
    }),
  ]);

  return paginated(
    classes.map(({ _count, ...rest }) => ({ ...rest, studentCount: _count.studentClasses })),
    buildPageMeta(query.page, query.perPage, total),
  );
});

/** POST /api/classes - buat satu kelas atau batch (admin). */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const body = await parseBody(request, createClassSchema);

  const items = 'classes' in body ? body.classes : [body];

  const createdRows = await prisma.$transaction(
    items.map((item) =>
      prisma.class.create({
        data: { name: item.name, academicYearId: item.academicYearId },
        select: { id: true, name: true, academicYear: { select: { id: true, name: true } } },
      }),
    ),
  );

  writeAudit({
    actorId: auth.user.id,
    action: 'class.create',
    entityType: 'class',
    entityId: createdRows.map((row) => row.id).join(','),
    metadata: { count: createdRows.length },
    request,
  });

  return created('classes' in body ? createdRows : createdRows[0]);
});
