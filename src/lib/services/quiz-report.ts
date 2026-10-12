import { prisma } from '../prisma';
import {
  ACTIVITY_COLUMNS,
  activityCount,
  reportStatusLabel,
  type ActivityColumn,
} from '../violation-activity';

// Diekspor ulang supaya konsumen lama (route ekspor) tetap mengimpor dari sini.
export { ACTIVITY_COLUMNS, activityCount, reportStatusLabel };
export type { ActivityColumn };

/**
 * Sumber kebenaran bersama untuk layar "Detail Riwayat Quiz" dan ketiga format
 * ekspor (xlsx/csv/pdf). Sebelumnya rute report & export menghitung sendiri-
 * sendiri, sehingga kolom ekspor bisa menyimpang dari yang tampil di UI.
 * Pemetaan kode pelanggaran → kolom aktivitas hidup di
 * `src/lib/violation-activity.ts` agar klien bisa memakainya tanpa Prisma.
 */

export interface QuizReportRow {
  participantId: number;
  /** Peringkat 1-based mengikuti urutan nilai desc (null terakhir). */
  rank: number;
  name: string;
  nis: string;
  className: string | null;
  status: string;
  score: number | null;
  /** Total peringatan peserta (violation_count). */
  total: number;
  /** Matriks per kode pelanggaran. */
  counts: Record<string, number>;
  /** Enam kolom aktivitas sesuai format ekspor. */
  activity: Record<string, number>;
  submittedAt: Date | null;
}

export interface QuizReport {
  quiz: {
    id: number;
    /** Dipakai route untuk cek kepemilikan (assertOwnerOrAdmin). */
    createdBy: number;
    title: string;
    status: string;
    scheduledStartAt: Date;
    scheduledEndAt: Date;
    endedAt: Date | null;
    teacherName: string | null;
    classNames: string[];
    participantCount: number;
    questionCount: number;
    /** Kelompok soal penyusun terbanyak — label "Kelompok soal" pada desain. */
    packetName: string | null;
    maxViolations: number;
    randomizeQuestions: boolean;
    randomizeAnswers: boolean;
    passingScore: number;
  };
  stats: {
    average: number | null;
    highest: number | null;
    completed: number;
    stopped: number;
    totalWarnings: number;
    gradedCount: number;
  };
  rows: QuizReportRow[];
}

/**
 * Susun laporan lengkap satu quiz, sekali jalan untuk semua konsumen:
 * GET /api/quizzes/{id}/report dan GET /api/quizzes/{id}/export.
 */
export async function buildQuizReport(quizId: number): Promise<QuizReport> {
  const quiz = await prisma.quiz.findUniqueOrThrow({
    where: { id: quizId },
    select: {
      id: true,
      title: true,
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      endedAt: true,
      createdBy: true,
      maxViolations: true,
      randomizeQuestions: true,
      randomizeAnswers: true,
      passingScore: true,
      creator: { select: { name: true } },
      targets: { select: { class: { select: { name: true } } } },
      _count: { select: { questions: true, participants: true } },
    },
  });

  // Quiz bisa mencampur beberapa kelompok soal; diambil penyumbang soal
  // terbanyak sebagai label "Kelompok soal".
  const picks = await prisma.quizQuestion.findMany({
    where: { quizId },
    select: { sourceQuestion: { select: { group: { select: { id: true, title: true } } } } },
  });
  const byGroup = new Map<number, { title: string; count: number }>();
  for (const pick of picks) {
    const group = pick.sourceQuestion?.group;
    if (!group) continue;
    const current = byGroup.get(group.id);
    byGroup.set(group.id, { title: group.title, count: (current?.count ?? 0) + 1 });
  }
  const packet = [...byGroup.values()].sort((a, b) => b.count - a.count)[0] ?? null;

  const [participants, byParticipantType] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId },
      select: {
        id: true,
        status: true,
        score: true,
        submittedAt: true,
        violationCount: true,
        user: { select: { name: true, username: true, siswa: { select: { nis: true } } } },
        class: { select: { name: true } },
      },
      orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
    }),
    prisma.violation.groupBy({
      by: ['quizParticipantId', 'typeCode'],
      where: { quizId },
      _count: { _all: true },
    }),
  ]);

  const countsByParticipant = new Map<number, Record<string, number>>();
  for (const row of byParticipantType) {
    const perType = countsByParticipant.get(row.quizParticipantId) ?? {};
    perType[row.typeCode] = row._count._all;
    countsByParticipant.set(row.quizParticipantId, perType);
  }

  const graded = participants.filter((participant) => participant.score !== null);
  const average =
    graded.length > 0
      ? Math.round((graded.reduce((sum, p) => sum + Number(p.score), 0) / graded.length) * 10) / 10
      : null;
  const highest = graded.length > 0 ? Math.max(...graded.map((p) => Number(p.score))) : null;

  const rows: QuizReportRow[] = participants.map((participant, index) => {
    const counts = countsByParticipant.get(participant.id) ?? {};
    const activity: Record<string, number> = {};
    for (const column of ACTIVITY_COLUMNS) activity[column.key] = activityCount(counts, column);
    return {
      participantId: participant.id,
      rank: index + 1,
      name: participant.user.name,
      nis: participant.user.siswa?.nis ?? participant.user.username,
      className: participant.class?.name ?? null,
      status: participant.status,
      score: participant.score === null ? null : Number(participant.score),
      total: participant.violationCount,
      counts,
      activity,
      submittedAt: participant.submittedAt,
    };
  });

  return {
    quiz: {
      id: quiz.id,
      createdBy: quiz.createdBy,
      title: quiz.title,
      status: quiz.status,
      scheduledStartAt: quiz.scheduledStartAt,
      scheduledEndAt: quiz.scheduledEndAt,
      endedAt: quiz.endedAt,
      teacherName: quiz.creator?.name ?? null,
      classNames: Array.from(
        new Set(
          quiz.targets.map((target) => target.class?.name).filter((v): v is string => Boolean(v)),
        ),
      ),
      participantCount: quiz._count.participants,
      questionCount: quiz._count.questions,
      packetName: packet?.title ?? null,
      maxViolations: quiz.maxViolations,
      randomizeQuestions: quiz.randomizeQuestions,
      randomizeAnswers: quiz.randomizeAnswers,
      passingScore: quiz.passingScore,
    },
    stats: {
      average,
      highest,
      completed: rows.filter((row) => row.status === 'submitted' || row.status === 'timed_out').length,
      stopped: rows.filter((row) => row.status === 'kicked' || row.status === 'terminated').length,
      totalWarnings: rows.reduce((sum, row) => sum + row.total, 0),
      gradedCount: graded.length,
    },
    rows,
  };
}
