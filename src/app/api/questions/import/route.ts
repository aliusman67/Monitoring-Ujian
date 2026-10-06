import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { importQuestionsQuerySchema } from '@/lib/validators/question';
import {
  assertColumns,
  readUploadedSheet,
  redactRowData,
  type RowError,
} from '@/lib/services/spreadsheet';
import { writeAudit } from '@/lib/audit';
import type { QuestionType } from '@prisma/client';

export const dynamic = 'force-dynamic';

/** Pemetaan label tipe Bahasa Indonesia/Inggris ke enum skema baru. */
const TYPE_ALIASES: Record<string, QuestionType> = {
  'pilihan ganda': 'multiple_choice',
  pilgan: 'multiple_choice',
  pg: 'multiple_choice',
  'multiple choice': 'multiple_choice',
  mc: 'multiple_choice',
  essay: 'essay',
  esai: 'essay',
  uraian: 'essay',
};

const OPTION_COLUMNS = ['opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e'];
const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E'];

/**
 * POST /api/questions/import?groupId= - impor bank soal dari CSV/Excel.
 * Kolom: tipe, soal, opsi_a..opsi_e, kunci, pembahasan.
 * Baris bertipe lama (jawaban ganda/benar-salah/isian) ditolak per baris.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const query = parseQuery(request, importQuestionsQuerySchema);

  const { fileName, rows } = await readUploadedSheet(request, 'file');
  assertColumns(rows, ['tipe', 'soal']);

  const group = await prisma.questionGroup.findUnique({
    where: { id: query.groupId },
    select: { id: true },
  });
  if (!group) throw ApiError.notFound('Kelompok soal tidak ditemukan');

  const errors: RowError[] = [];
  let successRows = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const rowNumber = index + 2;
    const type = TYPE_ALIASES[(row.tipe ?? '').trim().toLowerCase()];
    const content = row.soal?.trim();

    if (!type) {
      errors.push({
        row: rowNumber,
        message: `Tipe "${row.tipe}" tidak dikenal; gunakan pilihan ganda atau essay`,
        data: redactRowData(row),
      });
      continue;
    }
    if (!content) {
      errors.push({ row: rowNumber, message: 'Kolom soal wajib diisi', data: redactRowData(row) });
      continue;
    }

    try {
      if (type === 'multiple_choice') {
        const options = OPTION_COLUMNS.map((column, i) => ({
          optionLabel: OPTION_LABELS[i]!,
          optionText: (row[column] ?? '').trim(),
        })).filter((option) => option.optionText.length > 0);

        if (options.length < 2) {
          errors.push({ row: rowNumber, message: 'Pilihan ganda minimal 2 opsi terisi', data: redactRowData(row) });
          continue;
        }
        const key = (row.kunci ?? '').trim().toUpperCase();
        if (!options.some((option) => option.optionLabel === key)) {
          errors.push({ row: rowNumber, message: `Kunci "${row.kunci}" tidak cocok dengan label opsi`, data: redactRowData(row) });
          continue;
        }

        await prisma.question.create({
          data: {
            questionGroupId: group.id,
            type,
            content,
            explanation: row.pembahasan?.trim() || null,
            options: {
              create: options.map((option) => ({
                optionLabel: option.optionLabel,
                optionText: option.optionText,
                isCorrect: option.optionLabel === key,
              })),
            },
          },
        });
      } else {
        await prisma.question.create({
          data: {
            questionGroupId: group.id,
            type,
            content,
            explanation: row.pembahasan?.trim() || null,
          },
        });
      }
      successRows += 1;
    } catch {
      errors.push({ row: rowNumber, message: 'Gagal memproses baris', data: redactRowData(row) });
    }
  }

  const job = await prisma.importJob.create({
    data: {
      type: 'questions',
      status: successRows === 0 && rows.length > 0 ? 'failed' : 'completed',
      fileName,
      totalRows: rows.length,
      successRows,
      failedRows: rows.length - successRows,
      errors: errors.slice(0, 200) as never,
      createdById: auth.user.id,
      finishedAt: new Date(),
    },
    select: { id: true },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'question.import',
    entityType: 'import_job',
    entityId: job.id,
    metadata: { groupId: group.id, totalRows: rows.length, successRows },
    request,
  });

  return ok({
    jobId: job.id,
    totalRows: rows.length,
    successRows,
    failedRows: rows.length - successRows,
    errors: errors.slice(0, 200),
  });
});
