import { assertId, handle, ok } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { buildQuizReport } from '@/lib/services/quiz-report';
import { buildExportDoc, withSelectedActivity } from '@/lib/services/quiz-export-doc';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/{id}/export/preview - model dokumen ekspor sebagai JSON.
 *
 * Halaman pratinjau (/quizzes/{id}/export/preview?format=…) merender objek ini
 * apa adanya, dan GET /api/quizzes/{id}/export menserialisasi objek yang sama
 * ke xlsx/csv/pdf. Satu sumber = pratinjau tidak mungkin berbeda dari berkas.
 * Tidak ada parameter format: satu dokumen melayani ketiga pratinjau.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const report = await buildQuizReport(quizId);
  assertOwnerOrAdmin(auth, report.quiz.createdBy);

  const doc = await withSelectedActivity(buildExportDoc(report), report);
  return ok(doc);
});
