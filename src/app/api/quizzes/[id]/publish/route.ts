import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { findScheduleConflicts } from '@/lib/services/quiz-schedule';
import { materializeParticipants, refreshSnapshots } from '@/lib/services/snapshot';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/quizzes/{id}/publish - draft -> scheduled.
 *
 * Dalam satu transaksi: segarkan snapshot soal+opsi dari bank soal, kunci
 * urutan, dan materialisasi peserta dari target (dengan snapshot kelas).
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: {
      id: true,
      status: true,
      createdBy: true,
      agama: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      targets: { select: { classId: true, studentId: true } },
      _count: { select: { questions: true } },
    },
  });
  assertOwnerOrAdmin(auth, quiz.createdBy);

  if (quiz.status !== 'draft') {
    throw ApiError.conflict('Hanya quiz berstatus draft yang dapat dipublish');
  }
  if (quiz._count.questions === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki soal');
  }
  if (quiz.targets.length === 0) {
    throw ApiError.unprocessable('Quiz belum memiliki target peserta');
  }
  if (quiz.scheduledEndAt <= new Date()) {
    throw ApiError.unprocessable('Jendela waktu quiz sudah lewat; perbarui jadwal terlebih dahulu');
  }

  const conflicts = await findScheduleConflicts({
    scheduledStartAt: quiz.scheduledStartAt,
    scheduledEndAt: quiz.scheduledEndAt,
    classIds: quiz.targets.map((t) => t.classId).filter((v): v is number => v !== null),
    studentIds: quiz.targets.map((t) => t.studentId).filter((v): v is number => v !== null),
    agama: quiz.agama,
    excludeQuizId: quizId,
  });
  if (conflicts.length > 0) {
    throw ApiError.conflict('Jadwal bentrok dengan quiz lain', { conflicts });
  }

  const participantCount = await prisma.$transaction(async (tx) => {
    await refreshSnapshots(tx, quizId);
    const count = await materializeParticipants(tx, quizId);
    // Quiz ber-agama tanpa satu pun peserta cocok = kesalahan konfigurasi
    // (profil agama belum diisi / target keliru). Lempar di dalam transaksi
    // agar status tidak berubah.
    if (quiz.agama && count === 0) {
      throw ApiError.unprocessable(
        `Tidak ada siswa beragama ${quiz.agama} pada target quiz ini; periksa profil siswa atau target peserta`,
      );
    }
    await tx.quiz.update({ where: { id: quizId }, data: { status: 'scheduled' } });
    return count;
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.publish',
    entityType: 'quiz',
    entityId: quizId,
    metadata: { participantCount },
    request,
  });

  return ok({ message: 'Quiz dipublish', participantCount });
});
