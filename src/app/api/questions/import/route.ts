import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { idSchema } from '@/lib/validators/common';
import { importQuestionsQuerySchema } from '@/lib/validators/question';
import {
  assertColumns,
  readNumberedSheetFromForm,
  redactRowData,
  type RowError,
} from '@/lib/services/spreadsheet';
import {
  fetchExistingGroupContents,
  validateQuestionRows,
} from '@/lib/services/question-import';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/questions/import - impor bank soal dari CSV/Excel.
 * Kolom: tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan.
 * `groupId` kanonik dikirim sebagai field form-data (docs/WEB_CONTRACT.md);
 * query string dipertahankan sebagai fallback klien lama.
 * Baris tidak valid DILEWATI, baris valid diimpor dalam satu transaksi.
 * Bila tidak ada satupun baris valid → 422 (klien tak bisa lagi menampilkan
 * banner sukses untuk impor yang sebenarnya gagal total).
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const query = parseQuery(request, importQuestionsQuerySchema);

  const formData = await request.formData().catch(() => {
    throw ApiError.unprocessable('Request harus berupa multipart/form-data');
  });

  const groupId = resolveGroupId(formData, query.groupId);
  const group = await prisma.questionGroup.findUnique({
    where: { id: groupId },
    select: { id: true },
  });
  if (!group) throw ApiError.notFound('Kelompok soal tidak ditemukan');

  const { fileName, rows } = await readNumberedSheetFromForm(formData);
  assertColumns(
    rows.map((row) => row.data),
    ['tipe', 'soal'],
  );

  // Seluruh parsing/validasi/cek duplikat terjadi SEBELUM transaksi agar
  // transaksi hanya berisi loop create yang rapat.
  const existingContents = await fetchExistingGroupContents(group.id);
  const validation = validateQuestionRows(rows, { existingContents });

  const dataByRow = new Map(rows.map((row) => [row.rowNumber, row.data]));
  const errors: RowError[] = validation.results
    .filter((result) => !result.valid)
    .slice(0, 200)
    .map((result) => ({
      row: result.rowNumber,
      message: result.message,
      data: redactRowData(dataByRow.get(result.rowNumber) ?? {}),
    }));

  const outcome = {
    totalRows: validation.totalRows,
    successRows: validation.validCount,
    failedRows: validation.invalidCount,
    errors,
  };

  if (validation.validCount === 0) {
    const job = await prisma.importJob.create({
      data: {
        type: 'questions',
        status: 'failed',
        fileName,
        totalRows: outcome.totalRows,
        successRows: 0,
        failedRows: outcome.failedRows,
        errors: errors as never,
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
      metadata: { groupId: group.id, totalRows: outcome.totalRows, successRows: 0 },
      request,
    });
    throw ApiError.unprocessable('Tidak ada soal valid yang diimpor', {
      jobId: job.id,
      ...outcome,
    });
  }

  const prepared = validation.results.filter((result) => result.valid && result.prepared);
  await prisma.$transaction(async (tx) => {
    for (const result of prepared) {
      const data = result.prepared!;
      await tx.question.create({
        data: {
          questionGroupId: group.id,
          type: data.type,
          content: data.content,
          points: data.points,
          explanation: data.explanation,
          options:
            data.options.length > 0
              ? {
                  create: data.options.map((option) => ({
                    optionLabel: option.optionLabel,
                    optionText: option.optionText,
                    isCorrect: option.isCorrect,
                  })),
                }
              : undefined,
        },
      });
    }
  });

  const job = await prisma.importJob.create({
    data: {
      type: 'questions',
      status: 'completed',
      fileName,
      totalRows: outcome.totalRows,
      successRows: outcome.successRows,
      failedRows: outcome.failedRows,
      errors: errors as never,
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
    metadata: {
      groupId: group.id,
      totalRows: outcome.totalRows,
      successRows: outcome.successRows,
      skippedRows: outcome.failedRows,
    },
    request,
  });

  return ok({ jobId: job.id, ...outcome });
});

/** groupId kanonik dari form-data; query hanya fallback kompatibel-kembali. */
function resolveGroupId(formData: FormData, queryGroupId?: number): number {
  const fromForm = formData.get('groupId');
  if (typeof fromForm === 'string' && fromForm.trim() !== '') {
    const parsed = idSchema.safeParse(fromForm);
    if (parsed.success) return parsed.data;
    throw ApiError.unprocessable('groupId tidak valid');
  }
  if (queryGroupId !== undefined) return queryGroupId;
  throw ApiError.unprocessable('groupId wajib dikirim (form-data atau query)');
}
