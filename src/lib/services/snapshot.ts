import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = Prisma.TransactionClient | PrismaClient;

/**
 * Pipeline snapshot quiz.
 *
 * Saat draft dibuat/disimpan, `quiz_questions` menampung PICK dari bank soal
 * (source_question_id + salinan konten saat itu). Saat publish, salinan
 * disegarkan ulang dari bank soal, urutan dikunci, opsi disalin ke
 * `quiz_question_options`, dan peserta dimaterialisasi dari target. Setelah
 * publish snapshot tidak berubah lagi - edit bank soal tidak memengaruhi ujian.
 */

/** Segarkan salinan konten + opsi snapshot dari bank soal (dipakai saat publish). */
export async function refreshSnapshots(tx: Tx, quizId: number): Promise<void> {
  const picks = await tx.quizQuestion.findMany({
    where: { quizId },
    select: { id: true, sourceQuestionId: true, points: true },
    orderBy: { id: 'asc' },
  });

  const sourceIds = picks
    .map((pick) => pick.sourceQuestionId)
    .filter((v): v is number => v !== null);
  const sources = await tx.question.findMany({
    where: { id: { in: sourceIds } },
    include: { options: { orderBy: { optionLabel: 'asc' } } },
  });
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  let order = 1;
  for (const pick of picks) {
    const source = pick.sourceQuestionId ? sourceById.get(pick.sourceQuestionId) : undefined;
    if (!source) {
      // Sumber sudah dihapus dari bank: snapshot lama dipertahankan, urutan jalan terus.
      await tx.quizQuestion.update({ where: { id: pick.id }, data: { questionOrder: order } });
      order += 1;
      continue;
    }

    // `points` sengaja tidak disegarkan: nilai tersimpan adalah bobot yang
    // dipilih guru saat wizard (default = bobot bank soal ketika draft dibuat).
    await tx.quizQuestion.update({
      where: { id: pick.id },
      data: {
        type: source.type,
        content: source.content,
        explanation: source.explanation,
        imageUrl: source.imageUrl,
        questionOrder: order,
      },
    });
    await tx.quizQuestionOption.deleteMany({ where: { quizQuestionId: pick.id } });
    await tx.quizQuestionOption.createMany({
      data: source.options.map((option) => ({
        quizQuestionId: pick.id,
        optionLabel: option.optionLabel,
        optionText: option.optionText,
        isCorrect: option.isCorrect,
        imageUrl: option.imageUrl,
      })),
    });
    order += 1;
  }
}

/**
 * Materialisasi peserta dari target quiz (snapshot kelas disertakan).
 * Idempoten: unique (quiz_id, user_id) + skipDuplicates.
 */
export async function materializeParticipants(tx: Tx, quizId: number): Promise<number> {
  const targets = await tx.quizTarget.findMany({ where: { quizId } });
  const classIds = targets.map((t) => t.classId).filter((v): v is number => v !== null);
  const siswaTargetIds = targets.map((t) => t.studentId).filter((v): v is number => v !== null);

  // siswa id -> snapshot kelas (kelas target tempat ia terdaftar)
  const roster = await tx.studentClass.findMany({
    where: { classId: { in: classIds } },
    select: { studentId: true, classId: true },
  });
  const entries = new Map<number, number | null>();
  for (const row of roster) entries.set(row.studentId, row.classId);

  // Target siswa langsung: snapshot kelas = kelas tahun ajaran aktif (bila ada).
  if (siswaTargetIds.length > 0) {
    const activeYear = await tx.academicYear.findFirst({ where: { isActive: true }, select: { id: true } });
    const direct = await tx.studentClass.findMany({
      where: {
        studentId: { in: siswaTargetIds },
        ...(activeYear ? { class: { academicYearId: activeYear.id } } : {}),
      },
      select: { studentId: true, classId: true },
    });
    for (const row of direct) if (!entries.has(row.studentId)) entries.set(row.studentId, row.classId);
    for (const id of siswaTargetIds) if (!entries.has(id)) entries.set(id, null);
  }

  const siswaIds = [...entries.keys()];
  if (siswaIds.length === 0) return 0;

  const quiz = await tx.quiz.findUnique({ where: { id: quizId }, select: { agama: true } });

  // Quiz ber-agama: hanya siswa dengan agama yang cocok menjadi peserta —
  // roster kelas maupun target siswa langsung sama-sama lewat `siswaIds`.
  // Siswa tanpa agama TIDAK diikutkan (match ketat): profil agama diisi
  // admin/guru, dan ujian agama tidak boleh diam-diam menjaring profil kosong.
  const siswa = await tx.siswa.findMany({
    where: {
      id: { in: siswaIds },
      ...(quiz?.agama ? { agama: quiz.agama } : {}),
    },
    select: { id: true, userId: true },
  });

  const rows = siswa.map((row) => ({
    quizId,
    userId: row.userId,
    classId: entries.get(row.id) ?? null,
  }));
  if (rows.length === 0) return 0;

  const result = await tx.quizParticipant.createMany({ data: rows, skipDuplicates: true });
  return result.count;
}

/** Kembalikan daftar user id peserta sebuah quiz (untuk payload guru). */
export const participantSelect = {
  id: true,
  status: true,
  classId: true,
  joinedAt: true,
  startedAt: true,
  submittedAt: true,
  lastSeenAt: true,
  violationCount: true,
  lastViolationAt: true,
  score: true,
  kickedAt: true,
  kickReason: true,
  user: { select: { id: true, name: true, username: true, avatarUrl: true } },
} satisfies Prisma.QuizParticipantSelect;
