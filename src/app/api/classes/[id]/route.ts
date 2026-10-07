import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { updateClassSchema } from '@/lib/validators/master';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** GET /api/classes/{id} - detail kelas beserta jumlah siswa. */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  await requireStaff(request);
  const { id } = await context.params;
  const classId = assertId(id);

  const kelas = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      status: true,
      academicYear: { select: { id: true, name: true, isActive: true } },
      _count: { select: { studentClasses: true } },
    },
  });
  if (!kelas) throw ApiError.notFound();

  const { _count, ...rest } = kelas;
  return ok({ ...rest, studentCount: _count.studentClasses });
});

/** PATCH /api/classes/{id} - ubah nama / status (admin). */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const classId = assertId(id);
  const body = await parseBody(request, updateClassSchema);

  const kelas = await prisma.class.update({
    where: { id: classId },
    data: body,
    select: { id: true, name: true, status: true },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'class.update',
    entityType: 'class',
    entityId: classId,
    request,
  });

  return ok(kelas);
});
