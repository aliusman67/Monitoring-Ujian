import { prisma } from '../prisma';
import { ApiError } from '../http';

export interface SubjectRef {
  id: number;
  name: string;
}

/** Tolak subjectId yang tidak ada dengan 422 (bukan pesan FK generik). */
export async function assertSubjectExists(subjectId: number | null | undefined): Promise<void> {
  if (subjectId === null || subjectId === undefined) return;
  const found = await prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true } });
  if (!found) throw ApiError.unprocessable('Mata pelajaran tidak ditemukan', { subjectId: 'Tidak ditemukan' });
}

/**
 * Mata pelajaran per quiz, diturunkan dari snapshot soal → soal bank →
 * kelompok soal → mapel. Quiz tidak menyimpan mapel sendiri; satu quiz bisa
 * berisi soal lintas kelompok sehingga hasilnya daftar unik (urut nama).
 * Soal bank yang sudah dihapus (source_question_id NULL) tidak berkontribusi.
 */
export async function subjectsByQuiz(quizIds: number[]): Promise<Map<number, SubjectRef[]>> {
  const result = new Map<number, SubjectRef[]>(quizIds.map((id) => [id, []]));
  if (quizIds.length === 0) return result;

  const rows = await prisma.quizQuestion.findMany({
    where: { quizId: { in: quizIds }, sourceQuestion: { group: { subjectId: { not: null } } } },
    select: {
      quizId: true,
      sourceQuestion: { select: { group: { select: { subject: { select: { id: true, name: true } } } } } },
    },
  });

  for (const row of rows) {
    const subject = row.sourceQuestion?.group.subject;
    if (!subject) continue;
    const list = result.get(row.quizId)!;
    if (!list.some((item) => item.id === subject.id)) list.push(subject);
  }
  for (const list of result.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  return result;
}
