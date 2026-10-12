import { prisma } from '@/lib/prisma';
import { assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { loadViolationTypes } from '@/lib/violations';
import { VIOLATION_TYPES } from '@/lib/violation-catalog';
import { buildQuizReport } from '@/lib/services/quiz-report';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/report - laporan aktivitas ujian ("Detail Riwayat Quiz").
 *
 * Inti laporan (meta quiz, agregat nilai, baris peserta beserta matriks
 * pelanggaran dan enam kolom aktivitas) disusun `buildQuizReport` — sumber yang
 * sama dengan endpoint ekspor, supaya angka di layar dan di berkas tidak bisa
 * berbeda. Di atas itu endpoint ini menambah `columns` (jenis pelanggaran yang
 * benar-benar terjadi, untuk matriks lama) dan `summary` (alert vs diblokir).
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const report = await buildQuizReport(quizId);
  assertOwnerOrAdmin(auth, report.quiz.createdBy);

  const [byType, byAction, catalog] = await Promise.all([
    prisma.violation.groupBy({ by: ['typeCode'], where: { quizId }, _count: { _all: true } }),
    prisma.violation.groupBy({ by: ['action'], where: { quizId }, _count: { _all: true } }),
    loadViolationTypes(),
  ]);

  // Kolom = jenis pelanggaran yang terjadi, diurutkan mengikuti katalog agar
  // stabil (FOCUS -> NAVIGATION -> INPUT -> ...).
  const totalByType = new Map(byType.map((row) => [row.typeCode, row._count._all]));
  const columns = VIOLATION_TYPES.filter((type) => (totalByType.get(type.code) ?? 0) > 0).map(
    (type) => ({
      code: type.code,
      label: catalog.get(type.code)?.label ?? type.label,
      category: type.category,
      count: totalByType.get(type.code) ?? 0,
    }),
  );
  // Jenis tak dikenal katalog (data lama) tetap ditampilkan apa adanya.
  for (const [code, count] of totalByType) {
    if (!columns.some((column) => column.code === code)) {
      columns.push({ code, label: catalog.get(code)?.label ?? code, category: 'OTHER', count });
    }
  }

  const actionCount = new Map(byAction.map((row) => [row.action, row._count._all]));
  const warningCount = actionCount.get('warning') ?? 0;
  const blockedCount = actionCount.get('terminated') ?? 0;

  return ok({
    ...report,
    columns,
    summary: {
      alerts: warningCount,
      blocked: blockedCount,
      total: warningCount + blockedCount,
      participantsWithAlerts: report.rows.filter((row) => row.total > 0).length,
      stoppedParticipants: report.stats.stopped,
      completedParticipants: report.stats.completed,
    },
  });
});
