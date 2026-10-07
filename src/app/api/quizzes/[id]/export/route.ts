import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, parseQuery } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { pdfResponse, type PdfSection } from '@/lib/services/pdf';
import { sheetResponse, type ExportFormat } from '@/lib/services/spreadsheet';
import { loadViolationTypes } from '@/lib/violations';

export const dynamic = 'force-dynamic';

const exportQuerySchema = z.object({
  format: z.enum(['xlsx', 'csv', 'pdf']).default('xlsx'),
  includeViolations: z.enum(['true', 'false']).default('true'),
  includeAnswers: z.enum(['true', 'false']).default('false'),
});

const STATUS_LABEL: Record<string, string> = {
  invited: 'Diundang',
  joined: 'Bergabung',
  in_progress: 'Mengerjakan',
  submitted: 'Terkumpul',
  timed_out: 'Waktu habis',
  kicked: 'Dikeluarkan',
  terminated: 'Dihentikan',
  absent: 'Tidak hadir',
};

/** GET /api/quizzes/{id}/export - unduh rekap hasil (xlsx/csv/pdf). */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);
  const query = parseQuery(request, exportQuerySchema);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: { id: true, title: true, createdBy: true, passingScore: true },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId },
    select: {
      id: true,
      status: true,
      score: true,
      violationCount: true,
      submittedAt: true,
      kickReason: true,
      user: { select: { name: true, username: true } },
      class: { select: { name: true } },
    },
    orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
  });

  const [violations, answers, catalog] = await Promise.all([
    query.includeViolations === 'true'
      ? prisma.violation.findMany({
          where: { quizId },
          select: {
            typeCode: true,
            action: true,
            occurredAt: true,
            participant: { select: { user: { select: { name: true } } } },
          },
          orderBy: { occurredAt: 'asc' },
        })
      : Promise.resolve([]),
    query.includeAnswers === 'true'
      ? prisma.quizAnswer.findMany({
          where: { quizQuestion: { quizId } },
          select: {
            position: true,
            answerText: true,
            isCorrect: true,
            pointsAwarded: true,
            participant: { select: { user: { select: { name: true } } } },
            quizQuestion: { select: { content: true, type: true, points: true } },
            selectedOption: { select: { optionLabel: true, optionText: true } },
          },
          orderBy: [{ quizParticipantId: 'asc' }, { position: 'asc' }],
        })
      : Promise.resolve([]),
    loadViolationTypes(),
  ]);

  const summaryRows = participants.map((participant, index) => ({
    Peringkat: participant.score === null ? '' : index + 1,
    Nama: participant.user.name,
    Username: participant.user.username,
    Kelas: participant.class?.name ?? '',
    Status: STATUS_LABEL[participant.status] ?? participant.status,
    Skor: participant.score === null ? '' : Number(participant.score),
    Lulus:
      participant.score === null ? '' : Number(participant.score) >= quiz.passingScore ? 'Ya' : 'Tidak',
    'Total Pelanggaran': participant.violationCount,
    'Waktu Submit': participant.submittedAt?.toISOString() ?? '',
    'Alasan Kick': participant.kickReason ?? '',
  }));

  const sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }> = [
    { name: 'Ringkasan', rows: summaryRows },
  ];

  if (query.includeViolations === 'true' && violations.length > 0) {
    sheets.push({
      name: 'Pelanggaran',
      rows: violations.map((violation) => ({
        Peserta: violation.participant.user.name,
        Jenis: catalog.get(violation.typeCode)?.label ?? violation.typeCode,
        Kategori: catalog.get(violation.typeCode)?.category ?? 'OTHER',
        Tindakan: violation.action,
        Waktu: violation.occurredAt.toISOString(),
      })),
    });
  }

  if (query.includeAnswers === 'true' && answers.length > 0) {
    sheets.push({
      name: 'Jawaban',
      rows: answers.map((answer) => ({
        Peserta: answer.participant.user.name,
        Nomor: answer.position,
        Tipe: answer.quizQuestion.type,
        Soal: answer.quizQuestion.content.slice(0, 300),
        Jawaban: answer.selectedOption
          ? `${answer.selectedOption.optionLabel}. ${answer.selectedOption.optionText}`
          : (answer.answerText ?? ''),
        Benar: answer.isCorrect === null ? 'Belum dinilai' : answer.isCorrect ? 'Ya' : 'Tidak',
        Poin: answer.pointsAwarded === null ? '' : Number(answer.pointsAwarded),
      })),
    });
  }

  if (query.format === 'pdf') {
    // PDF memakai generator minimal tanpa dependensi (src/lib/services/pdf.ts):
    // satu section per sheet, header kolom diambil dari kunci baris pertama.
    const sections: PdfSection[] = sheets.map((sheet) => {
      const columns = Object.keys(sheet.rows[0] ?? {});
      return {
        heading: sheet.name,
        columns,
        rows: sheet.rows.map((row) => columns.map((column) => String(row[column] ?? ''))),
      };
    });
    return pdfResponse(
      `Hasil Quiz - ${quiz.title}`,
      `Diekspor ${new Date().toLocaleString('id-ID')} - termasuk skor, status, alasan penghentian, dan waktu aktivitas.`,
      sections,
      `hasil-${quiz.title}`,
    );
  }

  return sheetResponse(sheets, `hasil-${quiz.title}`, query.format as ExportFormat);
});
