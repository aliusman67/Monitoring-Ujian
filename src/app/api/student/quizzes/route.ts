import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { studentCanSeeResult } from '@/lib/services/participant';
import { subjectsByQuiz } from '@/lib/services/subjects';

export const dynamic = 'force-dynamic';

function actionFor(status: string, quizStatus: string): string {
  switch (status) {
    case 'invited':
      return 'join';
    case 'joined':
      return quizStatus === 'ongoing' ? 'continue' : 'wait';
    case 'in_progress':
      return 'continue';
    case 'submitted':
    case 'timed_out':
      return 'view_result';
    default:
      return 'locked';
  }
}

/**
 * GET /api/student/quizzes - daftar ujian milik siswa (peserta sudah
 * dimaterialisasi saat publish; tidak ada join code).
 */
export const GET = handle(async (request: Request) => {
  const auth = await requireStudent(request);

  const participants = await prisma.quizParticipant.findMany({
    where: { userId: auth.user.id },
    select: {
      id: true,
      status: true,
      score: true,
      joinedAt: true,
      startedAt: true,
      submittedAt: true,
      kickReason: true,
      violationCount: true,
      quiz: {
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          scheduledStartAt: true,
          scheduledEndAt: true,
          endedAt: true,
          maxViolations: true,
          showResultToStudent: true,
          passingScore: true,
          // Periode riwayat (tahun ajaran saat quiz dibuat)
          academicYear: { select: { id: true, name: true } },
          creator: { select: { name: true } },
          _count: { select: { questions: true } },
        },
      },
    },
    orderBy: { id: 'desc' },
  });
  const quizIds = participants.map((participant) => participant.quiz.id);
  const [subjects, pointSums] = await Promise.all([
    subjectsByQuiz(quizIds),
    prisma.quizQuestion.groupBy({ by: ['quizId'], where: { quizId: { in: quizIds } }, _sum: { points: true } }),
  ]);
  const totalPointsBy = new Map(pointSums.map((row) => [row.quizId, Number(row._sum.points ?? 0)]));

  return ok(
    participants.map(({ quiz: { _count, creator, ...quiz }, ...participant }) => ({
      participantId: participant.id,
      status: participant.status,
      // Skor hanya dibuka bila quiz selesai & guru mengizinkan.
      score: studentCanSeeResult(quiz) && participant.score !== null ? Number(participant.score) : null,
      joinedAt: participant.joinedAt,
      startedAt: participant.startedAt,
      submittedAt: participant.submittedAt,
      kickReason: participant.kickReason,
      violationCount: participant.violationCount,
      action: actionFor(participant.status, quiz.status),
      quiz: {
        ...quiz,
        questionCount: _count.questions,
        totalPoints: totalPointsBy.get(quiz.id) ?? 0,
        teacherName: creator.name,
        subjects: subjects.get(quiz.id) ?? [],
      },
    })),
  );
});
