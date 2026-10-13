import { prisma } from '../prisma';

/**
 * Validasi bentrok jadwal: dua quiz dianggap bentrok bila jendela waktunya
 * tumpang tindih DAN keduanya menyentuh peserta yang sama - lewat target kelas
 * yang sama, siswa langsung yang sama, atau siswa langsung yang berada di
 * kelas target quiz lain.
 *
 * Seluruh perbandingan memakai id tabel `siswa` (FK quiz_targets.student_id dan
 * student_classes.student_id), sehingga tidak perlu konversi ke user id.
 */

export interface ScheduleConflict {
  id: number;
  title: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && aEnd > bStart;
}

function intersect<T>(a: Set<T>, b: Set<T>): boolean {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (large.has(item)) return true;
  return false;
}

/** Kelas-kelas tempat siswa (id siswa) terdaftar, lintas tahun ajaran. */
async function classesOfStudents(studentIds: number[]): Promise<Set<number>> {
  if (studentIds.length === 0) return new Set();
  const rows = await prisma.studentClass.findMany({
    where: { studentId: { in: studentIds } },
    select: { classId: true },
  });
  return new Set(rows.map((row) => row.classId));
}

/** Siswa (id siswa) yang terdaftar di kelas-kelas tertentu. */
async function studentsOfClasses(classIds: number[]): Promise<Set<number>> {
  if (classIds.length === 0) return new Set();
  const rows = await prisma.studentClass.findMany({
    where: { classId: { in: classIds } },
    select: { studentId: true },
  });
  return new Set(rows.map((row) => row.studentId));
}

export async function findScheduleConflicts(params: {
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  /** id tabel classes */
  classIds: number[];
  /** id tabel siswa */
  studentIds: number[];
  /** Agama quiz yang sedang dicek; NULL = semua agama. */
  agama?: string | null;
  excludeQuizId?: number;
}): Promise<ScheduleConflict[]> {
  const candidates = await prisma.quiz.findMany({
    where: {
      status: { in: ['scheduled', 'ongoing'] },
      ...(params.excludeQuizId ? { id: { not: params.excludeQuizId } } : {}),
      scheduledStartAt: { lt: params.scheduledEndAt },
      scheduledEndAt: { gt: params.scheduledStartAt },
    },
    select: {
      id: true,
      title: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      agama: true,
      targets: { select: { classId: true, studentId: true } },
    },
  });
  if (candidates.length === 0) return [];

  const ourClassIds = new Set(params.classIds);
  const ourStudentFromClass = await studentsOfClasses(params.classIds);
  const ourStudentIds = new Set([...params.studentIds, ...ourStudentFromClass]);
  const ourStudentClassIds = await classesOfStudents(params.studentIds);

  const conflicts: ScheduleConflict[] = [];
  for (const candidate of candidates) {
    if (
      !overlaps(
        params.scheduledStartAt,
        params.scheduledEndAt,
        candidate.scheduledStartAt,
        candidate.scheduledEndAt,
      )
    ) {
      continue;
    }

    // Dua quiz ber-agama berbeda menyentuh kohort siswa yang saling lepas
    // (peserta difilter saat publish) sehingga boleh berjalan paralel.
    // Bila salah satu tanpa agama, aturan lama tetap berlaku.
    if (params.agama && candidate.agama && params.agama !== candidate.agama) {
      continue;
    }

    const candClassIds = new Set(
      candidate.targets.map((t) => t.classId).filter((v): v is number => v !== null),
    );
    const candStudentIds = new Set(
      candidate.targets.map((t) => t.studentId).filter((v): v is number => v !== null),
    );
    const candStudentFromClass = await studentsOfClasses([...candClassIds]);
    const allCandStudents = new Set([...candStudentIds, ...candStudentFromClass]);
    const candStudentClassIds = await classesOfStudents([...candStudentIds]);

    const shared =
      intersect(ourClassIds, candClassIds) ||
      intersect(ourStudentIds, allCandStudents) ||
      intersect(ourStudentClassIds, candClassIds) ||
      intersect(ourClassIds, candStudentClassIds);

    if (shared) {
      conflicts.push({
        id: candidate.id,
        title: candidate.title,
        scheduledStartAt: candidate.scheduledStartAt,
        scheduledEndAt: candidate.scheduledEndAt,
      });
    }
  }
  return conflicts;
}
