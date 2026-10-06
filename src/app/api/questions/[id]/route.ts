import { QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { updateQuestionSchema } from '@/lib/validators/question';
import { uuidSchema } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/questions/:id - detail lengkap termasuk opsi (dengan isCorrect) dan
 * daftar quiz yang memakai soal ini. Hanya untuk staf, bukan peserta.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  await requireStaff(request);
  const { id } = await params;
  const questionId = uuidSchema.parse(id);

  const question = await prisma.question.findUnique({
    where: { id: questionId },
    include: {
      options: { orderBy: { orderIndex: 'asc' } },
      subject: { select: { id: true, code: true, name: true } },
      createdBy: { select: { id: true, fullName: true } },
      quizQuestions: {
        select: { quiz: { select: { id: true, title: true, status: true } } },
      },
    },
  });
  if (!question) throw ApiError.notFound('Soal tidak ditemukan');

  const { quizQuestions, ...rest } = question;
  return ok({ ...rest, quizzes: quizQuestions.map((qq) => qq.quiz) });
});

/**
 * PUT /api/questions/:id - ganti seluruh isi soal + opsi (deleteMany lalu
 * createMany) dalam satu transaksi. Guru hanya boleh mengubah soal miliknya,
 * admin bebas (assertOwnerOrAdmin).
 *
 * Ditolak bila soal sedang dipakai quiz ONGOING: mengubah kunci jawaban di
 * tengah ujian merusak integritas penilaian peserta yang sudah menjawab.
 */
export const PUT = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  const questionId = uuidSchema.parse(id);

  const existing = await prisma.question.findUnique({
    where: { id: questionId },
    select: { id: true, createdById: true },
  });
  if (!existing) throw ApiError.notFound('Soal tidak ditemukan');
  assertOwnerOrAdmin(auth, existing.createdById);

  const body = await parseBody(request, updateQuestionSchema);

  const ongoing = await prisma.quizQuestion.findFirst({
    where: { questionId, quiz: { status: QuizStatus.ONGOING } },
    select: { id: true },
  });
  if (ongoing) {
    throw ApiError.conflict(
      'Soal sedang dipakai pada quiz yang berlangsung; perubahan akan merusak integritas penilaian',
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.question.update({
      where: { id: questionId },
      data: {
        subjectId: body.subjectId ?? null,
        type: body.type,
        difficulty: body.difficulty,
        gradeLevel: body.gradeLevel ?? null,
        text: body.text,
        imageUrl: body.imageUrl ?? null,
        points: body.points,
        explanation: body.explanation ?? null,
        answerKey: body.answerKey ?? null,
        tags: body.tags,
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    // Opsi di-replace total agar urutan & kunci jawaban selalu konsisten.
    await tx.questionOption.deleteMany({ where: { questionId } });
    if (body.options.length > 0) {
      await tx.questionOption.createMany({
        data: body.options.map((opt, index) => ({
          questionId,
          label: opt.label.toUpperCase(),
          text: opt.text,
          imageUrl: opt.imageUrl ?? null,
          isCorrect: opt.isCorrect,
          orderIndex: index,
        })),
      });
    }
  });

  const full = await prisma.question.findUnique({
    where: { id: questionId },
    include: { options: { orderBy: { orderIndex: 'asc' } } },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'question.update',
    entityType: 'question',
    entityId: questionId,
    request,
  });

  return ok(full);
});

/**
 * DELETE /api/questions/:id - hapus soal. Guru hanya soal miliknya, admin bebas.
 *
 * Perilaku: bila soal belum pernah dipakai quiz mana pun, aman dihapus permanen
 * (hard delete). Begitu sudah pernah masuk suatu quiz, soal hanya dinonaktifkan
 * (soft delete, isActive:false) supaya relasi QuizQuestion/Answer dan riwayat
 * penilaian tetap utuh.
 */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  const questionId = uuidSchema.parse(id);

  const existing = await prisma.question.findUnique({
    where: { id: questionId },
    select: { id: true, createdById: true, _count: { select: { quizQuestions: true } } },
  });
  if (!existing) throw ApiError.notFound('Soal tidak ditemukan');
  assertOwnerOrAdmin(auth, existing.createdById);

  if (existing._count.quizQuestions === 0) {
    await prisma.question.delete({ where: { id: questionId } });
    writeAudit({
      actorId: auth.user.id,
      action: 'question.delete',
      entityType: 'question',
      entityId: questionId,
      metadata: { hardDeleted: true },
      request,
    });
    return ok({ message: 'Soal dihapus permanen', hardDeleted: true });
  }

  await prisma.question.update({ where: { id: questionId }, data: { isActive: false } });
  writeAudit({
    actorId: auth.user.id,
    action: 'question.deactivate',
    entityType: 'question',
    entityId: questionId,
    metadata: { hardDeleted: false },
    request,
  });
  return ok({ message: 'Soal dinonaktifkan karena sudah pernah dipakai quiz', hardDeleted: false });
});
