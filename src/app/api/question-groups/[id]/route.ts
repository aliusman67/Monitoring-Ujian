import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, noContent, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { updateQuestionGroupSchema } from '@/lib/validators/question';
import { writeAudit } from '@/lib/audit';
import { assertSubjectExists } from '@/lib/services/subjects';

export const dynamic = 'force-dynamic';

/** GET /api/question-groups/{id} - detail kelompok soal. */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  await requireStaff(request);
  const { id } = await context.params;
  const groupId = assertId(id);

  const group = await prisma.questionGroup.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      subjectId: true,
      createdAt: true,
      creator: { select: { id: true, name: true } },
      subject: { select: { id: true, name: true } },
      _count: { select: { questions: true } },
    },
  });
  if (!group) throw ApiError.notFound();

  const { _count, ...rest } = group;
  return ok({ ...rest, questionCount: _count.questions });
});

/** PATCH /api/question-groups/{id} - ubah judul/deskripsi/status. */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const groupId = assertId(id);
  const body = await parseBody(request, updateQuestionGroupSchema);
  await assertSubjectExists(body.subjectId);

  const existing = await prisma.questionGroup.findUniqueOrThrow({
    where: { id: groupId },
    select: { id: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, existing.createdBy);

  const group = await prisma.questionGroup.update({
    where: { id: groupId },
    data: body,
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      subjectId: true,
      subject: { select: { id: true, name: true } },
    },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'question_group.update',
    entityType: 'question_group',
    entityId: groupId,
    request,
  });

  return ok(group);
});

/**
 * DELETE /api/question-groups/{id} - hanya kelompok kosong yang boleh dihapus;
 * yang masih berisi soal dilindungi FK RESTRICT (di sini diberi pesan jelas).
 */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const groupId = assertId(id);

  const existing = await prisma.questionGroup.findUniqueOrThrow({
    where: { id: groupId },
    select: { id: true, createdBy: true, _count: { select: { questions: true } } },
  });
  assertOwnerOrAdmin(auth, existing.createdBy);

  if (existing._count.questions > 0) {
    throw ApiError.conflict(
      'Judul ujian masih berisi soal; pindahkan atau hapus soalnya terlebih dahulu, atau arsipkan judul ujian ini',
    );
  }

  await prisma.questionGroup.delete({ where: { id: groupId } });

  writeAudit({
    actorId: auth.user.id,
    action: 'question_group.delete',
    entityType: 'question_group',
    entityId: groupId,
    request,
  });

  return noContent();
});
