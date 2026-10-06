import { QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { writeAudit } from '@/lib/audit';
import { assertNoScheduleConflict } from '@/lib/services/quiz-schedule';
import { materializeParticipants } from '@/lib/services/participant';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/quizzes/{id}/publish - DRAFT -> SCHEDULED.
 *
 * Di titik inilah quiz benar-benar mengunci slot waktu kelas, jadi validasi
 * bentrok dan kelengkapan soal dijalankan ulang di sini - bukan hanya saat
 * create, karena isi quiz bisa berubah selama berstatus draft.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  await assertSignedRequest(request, auth);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      createdById: true,
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      durationMinutes: true,
      targets: { select: { classroomId: true } },
      _count: { select: { questions: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  if (quiz.status !== QuizStatus.DRAFT) {
    throw ApiError.conflict(`Quiz sudah berstatus ${quiz.status}, tidak perlu dipublikasikan lagi`);
  }
  if (quiz._count.questions === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki soal');
  }
  if (quiz.targets.length === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki kelas peserta');
  }
  if (quiz.scheduledEndAt <= new Date()) {
    throw ApiError.unprocessable('Jadwal quiz sudah terlewat. Perbarui jadwal terlebih dahulu');
  }

  await assertNoScheduleConflict({
    scheduledStartAt: quiz.scheduledStartAt,
    scheduledEndAt: quiz.scheduledEndAt,
    durationMinutes: quiz.durationMinutes,
    classroomIds: quiz.targets.map((t) => t.classroomId),
    excludeQuizId: id,
  });

  const participantCount = await prisma.$transaction(async (tx) => {
    await tx.quiz.update({ where: { id }, data: { status: QuizStatus.SCHEDULED } });
    // Daftar peserta dibuat sekarang agar waiting room langsung menampilkan
    // siapa saja yang diharapkan hadir, bukan hanya yang sudah join.
    return materializeParticipants(id, tx);
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.publish',
    entityType: 'quiz',
    entityId: id,
    metadata: { title: quiz.title, participantCount },
    request,
  });

  return ok({
    message: 'Quiz berhasil dijadwalkan',
    status: QuizStatus.SCHEDULED,
    invitedParticipants: participantCount,
  });
});
