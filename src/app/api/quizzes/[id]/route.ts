import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, noContent, ok, parseBody } from '@/lib/http';
import { assertOwnerOrAdmin, isAdmin, requireStaff } from '@/lib/auth';
import { updateQuizSchema } from '@/lib/validators/quiz';
import { findScheduleConflicts } from '@/lib/services/quiz-schedule';
import { writeAudit } from '@/lib/audit';
import { subjectsByQuiz } from '@/lib/services/subjects';

export const dynamic = 'force-dynamic';

const LOCKED_STATUSES = ['ongoing', 'completed'] as const;

/** GET /api/quizzes/{id} - detail quiz (draft editor & ringkasan). */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      startedAt: true,
      endedAt: true,
      maxViolations: true,
      randomizeQuestions: true,
      randomizeAnswers: true,
      passingScore: true,
      showResultToStudent: true,
      agama: true,
      createdAt: true,
      creator: { select: { id: true, name: true } },
      targets: {
        select: {
          id: true,
          classId: true,
          studentId: true,
          class: { select: { id: true, name: true } },
          student: { select: { id: true, nis: true, user: { select: { id: true, name: true } } } },
        },
      },
      questions: {
        select: {
          id: true,
          sourceQuestionId: true,
          questionOrder: true,
          type: true,
          content: true,
          points: true,
        },
        orderBy: { questionOrder: 'asc' },
      },
    },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.creator.id);
  const subjects = await subjectsByQuiz([quiz.id]);

  return ok({
    ...quiz,
    questionCount: quiz.questions.length,
    subjects: subjects.get(quiz.id) ?? [],
    questions: quiz.questions.map((question) => ({ ...question, points: Number(question.points) })),
  });
});

/** PATCH /api/quizzes/{id} - simpan wizard (draft/scheduled saja). */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);
  const body = await parseBody(request, updateQuizSchema);

  const existing = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, status: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, existing.createdBy);
  if ((LOCKED_STATUSES as readonly string[]).includes(existing.status)) {
    throw ApiError.conflict('Quiz yang berlangsung atau selesai tidak dapat diubah');
  }

  const conflicts = await findScheduleConflicts({
    scheduledStartAt: body.scheduledStartAt,
    scheduledEndAt: body.scheduledEndAt,
    classIds: body.targets.map((target) => target.classId).filter((v): v is number => v !== undefined),
    studentIds: body.targets.map((target) => target.studentId).filter((v): v is number => v !== undefined),
    agama: body.agama ?? null,
    excludeQuizId: quizId,
  });
  if (conflicts.length > 0) {
    throw ApiError.conflict('Jadwal bentrok dengan quiz lain', { conflicts });
  }

  const questions = await prisma.question.findMany({
    where: { id: { in: body.questions.map((pick) => pick.sourceQuestionId) } },
    select: { id: true, type: true, content: true, points: true, explanation: true, imageUrl: true },
  });
  const questionById = new Map(questions.map((question) => [question.id, question]));

  await prisma.$transaction(async (tx) => {
    await tx.quiz.update({
      where: { id: quizId },
      data: {
        title: body.title,
        description: body.description,
        scheduledStartAt: body.scheduledStartAt,
        scheduledEndAt: body.scheduledEndAt,
        maxViolations: body.maxViolations,
        randomizeQuestions: body.randomizeQuestions,
        randomizeAnswers: body.randomizeAnswers,
        passingScore: body.passingScore,
        showResultToStudent: body.showResultToStudent,
        agama: body.agama ?? null,
      },
    });
    await tx.quizTarget.deleteMany({ where: { quizId } });
    await tx.quizTarget.createMany({
      data: body.targets.map((target) => ({
        quizId,
        classId: target.classId,
        studentId: target.studentId,
      })),
    });
    await tx.quizQuestion.deleteMany({ where: { quizId } });
    let order = 1;
    for (const pick of body.questions) {
      const source = questionById.get(pick.sourceQuestionId);
      if (!source) throw ApiError.unprocessable(`Soal id ${pick.sourceQuestionId} tidak ditemukan`);
      await tx.quizQuestion.create({
        data: {
          quizId,
          sourceQuestionId: source.id,
          type: source.type,
          content: source.content,
          explanation: source.explanation,
          imageUrl: source.imageUrl,
          points: pick.points ?? Number(source.points),
          questionOrder: order,
        },
      });
      order += 1;
    }
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.update',
    entityType: 'quiz',
    entityId: quizId,
    request,
  });

  return ok({ message: 'Quiz disimpan' });
});

/**
 * DELETE /api/quizzes/{id} - hapus permanen quiz beserta seluruh data turunannya
 * (peserta, jawaban, pelanggaran). Quiz `completed` hanya boleh dihapus admin
 * (arsip penilaian); quiz `ongoing` selalu ditolak — akhiri dulu dari halaman
 * Pantau agar siswa tidak kehilangan ujian aktif.
 */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const existing = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: { id: true, status: true, createdBy: true },
  });
  assertOwnerOrAdmin(auth, existing.createdBy);

  if (existing.status === 'ongoing') {
    throw ApiError.conflict('Quiz yang sedang berlangsung tidak dapat dihapus. Akhiri quiz terlebih dahulu.');
  }
  if (existing.status === 'completed' && !isAdmin(auth)) {
    throw ApiError.forbidden('Quiz yang sudah selesai hanya dapat dihapus oleh admin.');
  }

  // Urutan wajib: FK Restrict (answers/violations -> participant, quiz).
  // QuizTarget & QuizQuestion ikut terhapus via cascade DB.
  await prisma.$transaction(async (tx) => {
    await tx.violation.deleteMany({ where: { quizId } });
    await tx.quizAnswer.deleteMany({ where: { participant: { quizId } } });
    await tx.quizParticipant.deleteMany({ where: { quizId } });
    await tx.quiz.delete({ where: { id: quizId } });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.delete',
    entityType: 'quiz',
    entityId: quizId,
    request,
  });
  return noContent();
});
