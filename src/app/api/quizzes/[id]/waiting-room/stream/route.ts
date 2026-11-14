import { ApiError, assertId, handle } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { attachTeacher, detachTeacher, sseResponse, teacherStreamCount } from '@/lib/services/waiting-room-hub';

export const dynamic = 'force-dynamic';

const MAX_TEACHER_STREAMS_PER_QUIZ = 12;

/**
 * GET /api/quizzes/{id}/waiting-room/stream - SSE ruang tunggu guru.
 *
 * Event:
 *   snapshot - bentuk sama dengan GET /api/quizzes/{id}/waiting-room
 *              (connect/reconnect + saat quiz start/end); MENGGANTI state klien.
 *   delta    - {counts, upserts[]} peserta yang berubah; upsert per `id`.
 *   reconnect- umur stream habis; klien reconnect.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true, createdBy: true } });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  if (teacherStreamCount(quizId) >= MAX_TEACHER_STREAMS_PER_QUIZ) {
    throw ApiError.conflict('Terlalu banyak stream ruang tunggu untuk quiz ini; gunakan polling');
  }

  return sseResponse(
    request,
    (sink) => attachTeacher(quizId, sink),
    (sink) => detachTeacher(quizId, sink),
  );
});
