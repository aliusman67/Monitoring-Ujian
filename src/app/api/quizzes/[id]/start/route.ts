import { ParticipantStatus, QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { writeAudit } from '@/lib/audit';
import { publish } from '@/lib/services/event-bus';
import { materializeParticipants } from '@/lib/services/participant';
import { shuffle } from '@/lib/services/scoring';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/quizzes/{id}/start - tombol "Start" di Waiting Room.
 *
 * Semua peserta yang sudah join dipindahkan ke IN_PROGRESS sekaligus dan
 * masing-masing mendapat `deadlineAt` sendiri. Deadline dihitung per peserta,
 * bukan satu waktu global, supaya siswa yang join terlambat tetap memperoleh
 * durasi penuh selama masih dalam rentang jadwal.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  // Tombol start mengubah nasib seluruh sesi ujian - wajib bertanda tangan
  // (pada mode jwt/all) agar tidak bisa dipicu/direplay dari luar aplikasi guru.
  await assertSignedRequest(request, auth);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  await rateLimit(`quiz-start:${id}`, 10, 60);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      createdById: true,
      status: true,
      durationMinutes: true,
      shuffleQuestions: true,
      scheduledEndAt: true,
      _count: { select: { questions: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  if (quiz.status === QuizStatus.ONGOING) {
    throw ApiError.conflict('Quiz sudah berjalan');
  }
  if (quiz.status !== QuizStatus.SCHEDULED) {
    throw ApiError.conflict(`Quiz berstatus ${quiz.status} tidak dapat dimulai`);
  }
  if (quiz._count.questions === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki soal');
  }

  const now = new Date();
  const deadlineAt = new Date(now.getTime() + quiz.durationMinutes * 60 * 1000);

  const questionIds = (
    await prisma.quizQuestion.findMany({
      where: { quizId: id },
      orderBy: { orderIndex: 'asc' },
      select: { questionId: true },
    })
  ).map((q) => q.questionId);

  const started = await prisma.$transaction(async (tx) => {
    await tx.quiz.update({
      where: { id },
      data: { status: QuizStatus.ONGOING, startedAt: now },
    });

    await materializeParticipants(id, tx);

    // Satu updateMany, bukan loop per peserta: satu angkatan bisa ratusan siswa
    // dan N query di dalam transaksi akan menembus batas waktu transaksi.
    //
    // Saat acak soal aktif, `questionOrder` sengaja dibiarkan kosong di sini dan
    // diisi per peserta saat pertama kali memuat soal - lihat
    // src/app/api/student/participants/[participantId]/questions/route.ts.
    const result = await tx.quizParticipant.updateMany({
      where: { quizId: id, status: ParticipantStatus.JOINED },
      data: {
        status: ParticipantStatus.IN_PROGRESS,
        startedAt: now,
        deadlineAt,
        ...(quiz.shuffleQuestions ? {} : { questionOrder: questionIds }),
      },
    });

    return result.count;
  });

  publish(id, 'quiz.started', { startedAt: now, deadlineAt, participantCount: started });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.start',
    entityType: 'quiz',
    entityId: id,
    metadata: { title: quiz.title, startedParticipants: started },
    request,
  });

  return ok({
    message: 'Quiz dimulai',
    status: QuizStatus.ONGOING,
    startedAt: now,
    deadlineAt,
    startedParticipants: started,
  });
});
