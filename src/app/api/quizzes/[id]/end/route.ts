import { ParticipantStatus, QuizStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { assertSignedRequest } from '@/lib/signature';
import { writeAudit } from '@/lib/audit';
import { publish } from '@/lib/services/event-bus';
import { finalizeParticipant } from '@/lib/services/participant';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/quizzes/{id}/end - hentikan quiz dan kunci seluruh nilai.
 *
 * Peserta yang masih mengerjakan ditutup sebagai ABANDONED dengan nilai
 * dihitung dari jawaban yang sempat tersimpan, bukan dibuang - jawaban yang
 * sudah masuk tetap hak siswa.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  await assertSignedRequest(request, auth);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, title: true, createdById: true, status: true },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  if (quiz.status !== QuizStatus.ONGOING) {
    throw ApiError.conflict(`Quiz berstatus ${quiz.status} tidak sedang berjalan`);
  }

  const stillWorking = await prisma.quizParticipant.findMany({
    where: { quizId: id, status: { in: [ParticipantStatus.IN_PROGRESS, ParticipantStatus.JOINED] } },
    select: { id: true, status: true },
  });

  for (const participant of stillWorking) {
    await finalizeParticipant({
      participantId: participant.id,
      // Peserta yang belum sempat mulai tidak punya jawaban sama sekali.
      status: ParticipantStatus.ABANDONED,
    });
  }

  const now = new Date();
  await prisma.quiz.update({
    where: { id },
    data: { status: QuizStatus.COMPLETED, endedAt: now },
  });

  publish(id, 'quiz.ended', { endedAt: now, autoClosed: stillWorking.length });

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.end',
    entityType: 'quiz',
    entityId: id,
    metadata: { title: quiz.title, autoClosed: stillWorking.length },
    request,
  });

  return ok({
    message: 'Quiz telah diakhiri',
    status: QuizStatus.COMPLETED,
    endedAt: now,
    autoClosedParticipants: stillWorking.length,
  });
});
