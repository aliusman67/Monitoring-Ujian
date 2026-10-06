import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { updateSubjectSchema } from '@/lib/validators/master';
import { uuidSchema } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/subjects/:id - detail mata pelajaran beserta jumlah soal & quiz
 * terkait, sebagai bahan pertimbangan sebelum mengubah/menonaktifkan.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  await requireStaff(request);
  const { id } = await params;
  const subjectId = uuidSchema.parse(id);

  const subject = await prisma.subject.findUnique({
    where: { id: subjectId },
    include: { _count: { select: { questions: true, quizzes: true } } },
  });
  if (!subject) throw ApiError.notFound('Mata pelajaran tidak ditemukan');

  return ok(subject);
});

/** PATCH /api/subjects/:id - ubah sebagian field. Hanya admin. */
export const PATCH = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const subjectId = uuidSchema.parse(id);
  const body = await parseBody(request, updateSubjectSchema);

  const data: Prisma.SubjectUpdateInput = {};
  if (body.code !== undefined) data.code = body.code;
  if (body.name !== undefined) data.name = body.name;
  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (Object.keys(data).length === 0) {
    throw ApiError.unprocessable('Tidak ada perubahan yang dikirim');
  }

  const subject = await prisma.subject.update({ where: { id: subjectId }, data });

  writeAudit({
    actorId: auth.user.id,
    action: 'subject.update',
    entityType: 'subject',
    entityId: subject.id,
    metadata: { fields: Object.keys(data) },
    request,
  });

  return ok(subject);
});

/**
 * DELETE /api/subjects/:id - soft delete (isActive:false).
 *
 * Mata pelajaran sengaja tidak pernah dihapus permanen: soal & quiz lama merujuk
 * ke mapel ini, menghapusnya memutus riwayat. Permintaan hard delete (?hard=true)
 * ditolak secara eksplisit dan diarahkan ke penonaktifan.
 */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const subjectId = uuidSchema.parse(id);

  if (new URL(request.url).searchParams.get('hard') === 'true') {
    throw ApiError.conflict('Mata pelajaran tidak dapat dihapus permanen, gunakan penonaktifan');
  }

  const subject = await prisma.subject.findUnique({
    where: { id: subjectId },
    select: { id: true },
  });
  if (!subject) throw ApiError.notFound('Mata pelajaran tidak ditemukan');

  await prisma.subject.update({ where: { id: subjectId }, data: { isActive: false } });

  writeAudit({
    actorId: auth.user.id,
    action: 'subject.deactivate',
    entityType: 'subject',
    entityId: subjectId,
    request,
  });

  return ok({ message: 'Mata pelajaran berhasil dinonaktifkan', id: subjectId });
});
