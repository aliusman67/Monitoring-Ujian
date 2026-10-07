import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { loadViolationTypes } from '@/lib/violations';
import { VIOLATION_TYPES } from '@/lib/violation-catalog';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/report - laporan aktivitas ujian ("Detail Riwayat Quiz",
 * Figma hasil-quiz-peringkat-peserta-next layar 2).
 *
 * Mengembalikan matriks pelanggaran per peserta per jenis (hanya jenis yang
 * benar-benar terjadi pada quiz ini), ringkasan alert vs aktivitas diblokir
 * (violation.action = warning | terminated), dan meta quiz untuk header laporan.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      id: true,
      title: true,
      status: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      endedAt: true,
      createdBy: true,
      creator: { select: { name: true } },
      targets: { select: { class: { select: { name: true } } } },
    },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const [participants, byParticipantType, byType, byAction, catalog] = await Promise.all([
    prisma.quizParticipant.findMany({
      where: { quizId },
      select: {
        id: true,
        status: true,
        score: true,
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
    prisma.violation.groupBy({
      by: ['typeCode'],
      where: { quizId },
      _count: { _all: true },
    }),
    prisma.violation.groupBy({
      by: ['action'],
      where: { quizId },
      _count: { _all: true },
    }),
    loadViolationTypes(),
  ]);

  // Kolom = jenis pelanggaran yang terjadi, diurutkan mengikuti katalog agar
  // stabil (FOCUS -> NAVIGATION -> INPUT -> ...).
  const totalByType = new Map(byType.map((row) => [row.typeCode, row._count._all]));
  const columns = VIOLATION_TYPES.filter((type) => (totalByType.get(type.code) ?? 0) > 0).map((type) => ({
    code: type.code,
    label: catalog.get(type.code)?.label ?? type.label,
    category: type.category,
    count: totalByType.get(type.code) ?? 0,
  }));
  // Jenis tak dikenal katalog (data lama) tetap ditampilkan apa adanya.
  for (const [code, count] of totalByType) {
    if (!columns.some((column) => column.code === code)) {
      columns.push({ code, label: catalog.get(code)?.label ?? code, category: 'OTHER', count });
    }
  }

  const countsByParticipant = new Map<number, Map<string, number>>();
  for (const row of byParticipantType) {
    const perType = countsByParticipant.get(row.quizParticipantId) ?? new Map<string, number>();
    perType.set(row.typeCode, row._count._all);
    countsByParticipant.set(row.quizParticipantId, perType);
  }

  const actionCount = new Map(byAction.map((row) => [row.action, row._count._all]));
  const warningCount = actionCount.get('warning') ?? 0;
  const blockedCount = actionCount.get('terminated') ?? 0;

  const rows = participants.map((participant) => {
    const perType = countsByParticipant.get(participant.id);
    const counts: Record<string, number> = {};
    for (const column of columns) counts[column.code] = perType?.get(column.code) ?? 0;
    return {
      participantId: participant.id,
      name: participant.user.name,
      nis: participant.user.siswa?.nis ?? participant.user.username,
      className: participant.class?.name ?? null,
      status: participant.status,
      score: participant.score === null ? null : Number(participant.score),
      total: participant.violationCount,
      counts,
    };
  });

  const classNames = Array.from(
    new Set(quiz.targets.map((target) => target.class?.name).filter((v): v is string => Boolean(v))),
  );

  return ok({
    quiz: {
      id: quiz.id,
      title: quiz.title,
      status: quiz.status,
      scheduledStartAt: quiz.scheduledStartAt,
      scheduledEndAt: quiz.scheduledEndAt,
      endedAt: quiz.endedAt,
      teacherName: quiz.creator?.name ?? null,
      classNames,
    },
    columns,
    rows,
    summary: {
      alerts: warningCount,
      blocked: blockedCount,
      total: warningCount + blockedCount,
      participantsWithAlerts: rows.filter((row) => row.total > 0).length,
      stoppedParticipants: rows.filter((row) => row.status === 'kicked' || row.status === 'terminated').length,
      completedParticipants: rows.filter(
        (row) => row.status === 'submitted' || row.status === 'timed_out',
      ).length,
    },
  });
});
