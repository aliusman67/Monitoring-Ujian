import { QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { writeAudit } from '@/lib/audit';
import { invalidateQuizPayload } from '@/lib/services/quiz-payload';
import { updateQuizSchema } from '@/lib/validators/quiz';
import { assertNoScheduleConflict, effectiveStatus } from '@/lib/services/quiz-schedule';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Status yang tidak boleh lagi diubah isinya. */
const LOCKED_STATUSES: QuizStatus[] = [QuizStatus.ONGOING, QuizStatus.COMPLETED];

async function loadQuiz(rawId: string) {
  const id = assertUuid(rawId, 'Quiz tidak ditemukan');
  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, createdById: true, status: true, title: true },
  });
  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  return quiz;
}

/** GET /api/quizzes/{id} - detail quiz untuk form edit dan halaman informasi. */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id: rawId } = await params;
  const id = assertUuid(rawId, 'Quiz tidak ditemukan');

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      joinCode: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      maxViolations: true,
      autoKickOnMax: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      showResult: true,
      passingScore: true,
      startedAt: true,
      endedAt: true,
      createdAt: true,
      updatedAt: true,
      subject: { select: { id: true, code: true, name: true } },
      createdBy: { select: { id: true, fullName: true, email: true } },
      targets: {
        select: {
          classroom: {
            select: { id: true, name: true, gradeLevel: true, _count: { select: { enrollments: true } } },
          },
        },
      },
      questions: {
        orderBy: { orderIndex: 'asc' },
        select: {
          id: true,
          orderIndex: true,
          points: true,
          question: {
            select: {
              id: true,
              text: true,
              type: true,
              difficulty: true,
              imageUrl: true,
              subject: { select: { id: true, code: true } },
              options: {
                orderBy: { orderIndex: 'asc' },
                select: { id: true, label: true, text: true, imageUrl: true, isCorrect: true },
              },
            },
          },
        },
      },
      _count: { select: { participants: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdBy.id);

  const { targets, _count, questions, ...rest } = quiz;

  return ok({
    ...rest,
    effectiveStatus: effectiveStatus(quiz),
    classrooms: targets.map((t) => ({
      id: t.classroom.id,
      name: t.classroom.name,
      gradeLevel: t.classroom.gradeLevel,
      studentCount: t.classroom._count.enrollments,
    })),
    questions,
    questionCount: questions.length,
    totalPoints: questions.reduce((sum, q) => sum + q.points, 0),
    participantCount: _count.participants,
  });
});

/**
 * PATCH /api/quizzes/{id} - Form Edit.
 *
 * Quiz yang sedang berjalan atau sudah selesai tidak boleh diubah: mengubah
 * soal atau durasi di tengah ujian membuat hasil antar peserta tidak sebanding.
 */
export const PATCH = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  const body = await parseBody(request, updateQuizSchema);

  const existing = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      createdById: true,
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      targets: { select: { classroomId: true } },
    },
  });
  if (!existing) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, existing.createdById);

  if (LOCKED_STATUSES.includes(existing.status)) {
    throw ApiError.conflict(
      `Quiz berstatus ${existing.status} tidak dapat diubah. Buat duplikat jika perlu versi baru`,
    );
  }

  const scheduledStartAt = body.scheduledStartAt ?? existing.scheduledStartAt;
  const scheduledEndAt = body.scheduledEndAt ?? existing.scheduledEndAt;
  const durationMinutes = body.durationMinutes ?? existing.durationMinutes;
  const classroomIds = body.classroomIds ?? existing.targets.map((t) => t.classroomId);

  const scheduleTouched =
    body.scheduledStartAt !== undefined ||
    body.scheduledEndAt !== undefined ||
    body.durationMinutes !== undefined ||
    body.classroomIds !== undefined;

  // Validasi bentrok hanya relevan untuk quiz yang sudah mengunci slot waktu.
  if (scheduleTouched && existing.status === QuizStatus.SCHEDULED) {
    await assertNoScheduleConflict({
      scheduledStartAt,
      scheduledEndAt,
      durationMinutes,
      classroomIds,
      excludeQuizId: id,
    });
  }

  // Kelas target divalidasi SEBELUM tulis, sama seperti jalur create: tanpa ini
  // classroomId yang tidak ada/aktif menghasilkan 500 atau quiz yang menarget
  // kelas nonaktif.
  if (body.classroomIds) {
    const found = await prisma.classroom.findMany({
      where: { id: { in: body.classroomIds }, isActive: true },
      select: { id: true },
    });
    if (found.length !== body.classroomIds.length) {
      throw ApiError.unprocessable('Terdapat kelas yang tidak ditemukan atau sudah nonaktif', {
        classroomIds: 'Kelas tidak valid',
      });
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (body.classroomIds) {
      await tx.quizTarget.deleteMany({ where: { quizId: id } });
      await tx.quizTarget.createMany({
        data: body.classroomIds.map((classroomId) => ({ quizId: id, classroomId })),
        skipDuplicates: true,
      });
    }

    if (body.questions) {
      const questionIds = body.questions.map((q) => q.questionId);
      const questions = await tx.question.findMany({
        where: { id: { in: questionIds }, isActive: true },
        select: { id: true, points: true },
      });
      if (questions.length !== questionIds.length) {
        throw ApiError.unprocessable('Terdapat soal yang tidak ditemukan atau sudah nonaktif');
      }
      const pointsById = new Map(questions.map((q) => [q.id, q.points]));

      await tx.quizQuestion.deleteMany({ where: { quizId: id } });
      await tx.quizQuestion.createMany({
        data: body.questions.map((q, index) => ({
          quizId: id,
          questionId: q.questionId,
          orderIndex: index,
          points: q.points ?? pointsById.get(q.questionId) ?? 1,
        })),
      });
    }

    return tx.quiz.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.subjectId !== undefined ? { subjectId: body.subjectId } : {}),
        ...(body.scheduledStartAt !== undefined ? { scheduledStartAt } : {}),
        ...(body.scheduledEndAt !== undefined ? { scheduledEndAt } : {}),
        ...(body.durationMinutes !== undefined ? { durationMinutes } : {}),
        ...(body.maxViolations !== undefined ? { maxViolations: body.maxViolations } : {}),
        ...(body.autoKickOnMax !== undefined ? { autoKickOnMax: body.autoKickOnMax } : {}),
        ...(body.shuffleQuestions !== undefined ? { shuffleQuestions: body.shuffleQuestions } : {}),
        ...(body.shuffleOptions !== undefined ? { shuffleOptions: body.shuffleOptions } : {}),
        ...(body.showResult !== undefined ? { showResult: body.showResult } : {}),
        ...(body.passingScore !== undefined ? { passingScore: body.passingScore } : {}),
      },
      select: {
        id: true,
        title: true,
        status: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        durationMinutes: true,
        maxViolations: true,
        shuffleQuestions: true,
        updatedAt: true,
      },
    });
  });

  if (body.questions) invalidateQuizPayload(id);

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.update',
    entityType: 'quiz',
    entityId: id,
    metadata: { fields: Object.keys(body) },
    request,
  });

  return ok(updated);
});

/**
 * DELETE /api/quizzes/{id}
 *
 * Quiz yang sudah punya peserta tidak dihapus melainkan dibatalkan - hasil
 * ujian dan jejak pelanggaran harus tetap tersimpan untuk kebutuhan audit.
 */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;

  const quiz = await loadQuiz(id);
  assertOwnerOrAdmin(auth, quiz.createdById);

  if (quiz.status === QuizStatus.ONGOING) {
    throw ApiError.conflict('Hentikan quiz terlebih dahulu sebelum menghapusnya');
  }

  const participantCount = await prisma.quizParticipant.count({
    where: { quizId: id, status: { not: 'INVITED' } },
  });

  if (participantCount > 0 || quiz.status === QuizStatus.COMPLETED) {
    await prisma.quiz.update({ where: { id }, data: { status: QuizStatus.CANCELLED } });
    writeAudit({
      actorId: auth.user.id,
      action: 'quiz.cancel',
      entityType: 'quiz',
      entityId: id,
      metadata: { reason: 'sudah memiliki data peserta' },
      request,
    });
    return ok({ message: 'Quiz dibatalkan karena sudah memiliki data peserta', cancelled: true });
  }

  await prisma.quiz.delete({ where: { id } });
  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.delete',
    entityType: 'quiz',
    entityId: id,
    metadata: { title: quiz.title },
    request,
  });

  return ok({ message: 'Quiz berhasil dihapus', cancelled: false });
});
