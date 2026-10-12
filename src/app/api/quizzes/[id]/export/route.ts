import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { assertId, handle, parseQuery } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';
import { pdfResponse, type PdfSection } from '@/lib/services/pdf';
import { buildStyledWorkbook, type ExportAnswerRow } from '@/lib/services/excel-export';
import { buildQuizReport } from '@/lib/services/quiz-report';
import { buildExportDoc, withSelectedActivity } from '@/lib/services/quiz-export-doc';

export const dynamic = 'force-dynamic';

const exportQuerySchema = z.object({
  format: z.enum(['xlsx', 'csv', 'pdf']).default('xlsx'),
  /** Sheet "Aktivitas" (log pelanggaran) — default ikut, sesuai format laporan. */
  includeViolations: z.enum(['true', 'false']).default('true'),
  /** Sheet tambahan "Jawaban" per peserta; tidak bagian dari format baku. */
  includeAnswers: z.enum(['true', 'false']).default('false'),
});

/**
 * GET /api/quizzes/{id}/export - unduh laporan hasil (xlsx/csv/pdf).
 *
 * Seluruh isi berkas berasal dari `buildExportDoc` — model dokumen yang sama
 * dengan halaman pratinjau (/export/preview), jadi apa yang guru lihat di
 * pratinjau persis apa yang ia unduh. Per format:
 *   - xlsx: sheet "Hasil siswa" (kepala laporan + agregat + tabel 13 kolom),
 *     "Ringkasan", "Aktivitas"; `includeAnswers` menambah sheet "Jawaban".
 *   - csv : satu tabel 13 kolom ber-pemisah TITIK KOMA (locale id-ID memakai
 *     koma sebagai desimal) + BOM UTF-8.
 *   - pdf : A4 portrait, section 01 ringkasan / 02 peringkat / 03 aktivitas /
 *     pengesahan, lewat generator minimal src/lib/services/pdf.ts.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);
  const query = parseQuery(request, exportQuerySchema);

  // Ekspor membangun buku lengkap x peserta di memori - batasi laju per staf
  // agar satu token bocor tidak bisa memeras heap server saat ujian berjalan.
  await rateLimit(`export:${auth.user.id}`, 20, 300);

  const report = await buildQuizReport(quizId);
  assertOwnerOrAdmin(auth, report.quiz.createdBy);
  const doc = await withSelectedActivity(buildExportDoc(report), report);

  // Jejak eksfiltrasi: rekap hasil lengkap adalah primitif bocornya data nilai -
  // catat siapa mengekspor quiz apa, format apa.
  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.export',
    entityType: 'quiz',
    entityId: quizId,
    metadata: {
      format: query.format,
      includeAnswers: query.includeAnswers,
      includeViolations: query.includeViolations,
    },
    request,
  });

  if (query.format === 'csv') {
    return new Response(`﻿${doc.csvRaw}`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${doc.fileNameBase}.csv"`,
      },
    });
  }

  if (query.format === 'pdf') {
    const sections: PdfSection[] = [
      {
        heading: `01 Ringkasan hasil - ${report.quiz.participantCount} peserta`,
        meta: doc.meta,
        columns: doc.aggregates.map((aggregate) => aggregate.label),
        rows: [doc.aggregates.map((aggregate) => aggregate.value)],
        notes: [doc.aggregateNote],
      },
      {
        heading: '02 Peringkat & nilai peserta',
        columns: doc.rankTable.header,
        rows: doc.rankTable.rows.map((row) => row.map(String)),
        notes: [doc.tableNote],
      },
    ];
    if (query.includeViolations === 'true') {
      sections.push({
        heading: '03 Rincian aktivitas peserta',
        columns: doc.activityTable.header,
        rows: doc.activityTable.rows.map((row) => row.map(String)),
        notes: [
          doc.activityNote,
          ...(doc.selectedActivity
            ? [
                doc.selectedActivity.heading,
                doc.selectedActivity.summaryLine,
                ...doc.selectedActivity.events,
              ]
            : []),
        ],
      });
    }
    sections.push({
      heading: 'Pengesahan',
      columns: ['Peran', 'Keterangan'],
      rows: doc.signature.map((pair) => [pair.label, pair.value]),
      notes: [doc.footerLeft],
    });
    return pdfResponse(report.quiz.title, doc.identityLine, sections, doc.fileNameBase, {
      brand: 'Quizkan',
      reportId: `ID quiz: ${doc.reportId}`,
      footerLeft: doc.footerLeft,
    });
  }

  // XLSX berhias dibangun exceljs dari model dokumen yang sama dengan
  // pratinjau — isi sel, merge, dan lebar kolom tidak bisa berbeda.
  let answerRows: ExportAnswerRow[] = [];
  if (query.includeAnswers === 'true') {
    const answers = await prisma.quizAnswer.findMany({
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
    });
    answerRows = answers.map((answer) => ({
      peserta: answer.participant.user.name,
      nomor: answer.position,
      tipe: answer.quizQuestion.type,
      soal: answer.quizQuestion.content.slice(0, 300),
      jawaban: answer.selectedOption
        ? `${answer.selectedOption.optionLabel}. ${answer.selectedOption.optionText}`
        : (answer.answerText ?? ''),
      benar: answer.isCorrect === null ? 'Belum dinilai' : answer.isCorrect ? 'Ya' : 'Tidak',
      poin: answer.pointsAwarded === null ? '' : Number(answer.pointsAwarded),
    }));
  }

  const buffer = await buildStyledWorkbook(doc, { answers: answerRows });
  return new Response(buffer, {
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${doc.fileNameBase}.xlsx"`,
    },
  });
});
