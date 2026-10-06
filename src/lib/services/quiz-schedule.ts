import { QuizStatus } from '@prisma/client';
import { prisma } from '../prisma';
import { ApiError } from '../http';

/**
 * "Validasi waktu quiz yang sama": mencegah dua quiz berjadwal tumpang tindih
 * untuk kelas peserta yang sama. Tanpa ini, satu siswa bisa terdaftar pada dua
 * ujian di jam yang sama dan datanya jadi tidak dapat dipertanggungjawabkan.
 */

const ACTIVE_STATUSES: QuizStatus[] = [QuizStatus.SCHEDULED, QuizStatus.ONGOING];

export interface ScheduleCheckInput {
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  durationMinutes: number;
  classroomIds: string[];
  /** Diisi saat edit agar quiz itu sendiri tidak dihitung bentrok. */
  excludeQuizId?: string;
}

export interface ScheduleConflict {
  quizId: string;
  title: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  classroomNames: string[];
}

export function assertValidWindow(input: {
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  durationMinutes: number;
}): void {
  if (input.scheduledEndAt <= input.scheduledStartAt) {
    throw ApiError.unprocessable('Waktu selesai harus setelah waktu mulai', {
      scheduledEndAt: 'Waktu selesai harus setelah waktu mulai',
    });
  }

  const windowMinutes = (input.scheduledEndAt.getTime() - input.scheduledStartAt.getTime()) / 60000;
  if (input.durationMinutes > windowMinutes) {
    throw ApiError.unprocessable(
      `Durasi pengerjaan (${input.durationMinutes} menit) melebihi rentang jadwal (${Math.floor(windowMinutes)} menit)`,
      { durationMinutes: 'Durasi melebihi rentang jadwal quiz' },
    );
  }
}

/** Cari quiz lain yang jadwalnya beririsan untuk kelas target yang sama. */
export async function findScheduleConflicts(
  input: ScheduleCheckInput,
): Promise<ScheduleConflict[]> {
  if (input.classroomIds.length === 0) return [];

  const overlapping = await prisma.quiz.findMany({
    where: {
      id: input.excludeQuizId ? { not: input.excludeQuizId } : undefined,
      status: { in: ACTIVE_STATUSES },
      targets: { some: { classroomId: { in: input.classroomIds } } },
      // Dua rentang beririsan bila start_A < end_B DAN end_A > start_B
      scheduledStartAt: { lt: input.scheduledEndAt },
      scheduledEndAt: { gt: input.scheduledStartAt },
    },
    select: {
      id: true,
      title: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      targets: {
        where: { classroomId: { in: input.classroomIds } },
        select: { classroom: { select: { name: true } } },
      },
    },
  });

  return overlapping.map((quiz) => ({
    quizId: quiz.id,
    title: quiz.title,
    scheduledStartAt: quiz.scheduledStartAt,
    scheduledEndAt: quiz.scheduledEndAt,
    classroomNames: quiz.targets.map((t) => t.classroom.name),
  }));
}

export async function assertNoScheduleConflict(input: ScheduleCheckInput): Promise<void> {
  assertValidWindow(input);

  const conflicts = await findScheduleConflicts(input);
  if (conflicts.length === 0) return;

  throw ApiError.conflict(
    `Jadwal bentrok dengan ${conflicts.length} quiz lain pada kelas yang sama`,
    { conflicts },
  );
}

/**
 * Status efektif quiz berdasarkan waktu. Status di database hanya berubah lewat
 * aksi eksplisit (start/end), tapi daftar quiz perlu menampilkan kondisi nyata.
 */
export function effectiveStatus(quiz: {
  status: QuizStatus;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}): QuizStatus {
  if (quiz.status !== QuizStatus.SCHEDULED) return quiz.status;
  const now = new Date();
  if (now >= quiz.scheduledEndAt) return QuizStatus.COMPLETED;
  return QuizStatus.SCHEDULED;
}
