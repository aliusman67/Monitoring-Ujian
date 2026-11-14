import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireStudent } from '@/lib/auth';
import { getStudentSummary } from '@/lib/services/waiting-room-hub';
import { assertOwnParticipant } from '@/lib/services/participant';

export const dynamic = 'force-dynamic';

/**
 * GET /api/student/participants/{participantId}/waiting-room - ruang tunggu
 * sisi siswa (desain untuk polling).
 *
 * Hanya pemilik baris peserta yang boleh membaca (404 selain itu), dan hanya
 * peserta quiz yang sama yang ditampilkan. Data sengaja minimal: nama dan
 * apakah sudah bergabung — tanpa id, NIS, kelas, status detail, maupun data
 * pribadi lain. Deteksi guru menekan Start tetap lewat polling
 * GET /api/student/quizzes sampai action = "continue".
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ participantId: string }> }) => {
  const auth = await requireStudent(request);
  const { participantId: rawId } = await context.params;
  const participantId = assertId(rawId);

  await assertOwnParticipant(prisma, participantId, auth.user.id);

  // `?summary=1`: jalur polling fallback SSE - counts + preview peserta yang
  // sudah join, dari cache bersama (bukan seluruh daftar per request).
  if (new URL(request.url).searchParams.get('summary') === '1') {
    const owner = await prisma.quizParticipant.findUniqueOrThrow({
      where: { id: participantId },
      select: { quizId: true },
    });
    const summary = await getStudentSummary(owner.quizId);
    if (!summary) throw ApiError.notFound();
    return ok(summary);
  }

  const own = await prisma.quizParticipant.findUniqueOrThrow({
    where: { id: participantId },
    select: {
      quiz: {
        select: { id: true, title: true, status: true, scheduledStartAt: true, scheduledEndAt: true },
      },
    },
  });

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId: own.quiz.id },
    select: { joinedAt: true, user: { select: { name: true } } },
    orderBy: { user: { name: 'asc' } },
  });

  const rows = participants.map((participant) => ({
    name: participant.user.name,
    joined: participant.joinedAt !== null,
  }));

  return ok({
    quiz: own.quiz,
    counts: { joined: rows.filter((row) => row.joined).length, total: rows.length },
    participants: rows,
  });
});
