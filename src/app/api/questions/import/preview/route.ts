import { prisma } from '@/lib/prisma';
import { handle, ok, ApiError } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { idSchema } from '@/lib/validators/common';
import {
  assertColumns,
  readNumberedSheetFromForm,
} from '@/lib/services/spreadsheet';
import {
  fetchExistingGroupContents,
  validateQuestionRows,
} from '@/lib/services/question-import';

export const dynamic = 'force-dynamic';

/** Baris pratinjau dibatasi agar berkas 5000 baris tidak meledakkan payload. */
const PREVIEW_ROW_CAP = 500;

/**
 * POST /api/questions/import/preview - pratinjau (dry-run) impor bank soal.
 * Multipart `file` (+ opsional `groupId` untuk cek kelompok & duplikat DB).
 * Tidak menulis apa pun: tanpa ImportJob, tanpa audit. Validasi memakai modul
 * yang sama dengan impor sungguhan supaya pratinjau == keputusan impor.
 */
export const POST = handle(async (request: Request) => {
  await requireStaff(request);

  const formData = await request.formData().catch(() => {
    throw ApiError.unprocessable('Request harus berupa multipart/form-data');
  });

  let existingContents: Set<string> | undefined;
  const groupIdRaw = formData.get('groupId');
  if (typeof groupIdRaw === 'string' && groupIdRaw.trim() !== '') {
    const parsed = idSchema.safeParse(groupIdRaw);
    if (!parsed.success) throw ApiError.unprocessable('groupId tidak valid');
    const group = await prisma.questionGroup.findUnique({
      where: { id: parsed.data },
      select: { id: true },
    });
    if (!group) throw ApiError.notFound('Kelompok soal tidak ditemukan');
    existingContents = await fetchExistingGroupContents(parsed.data);
  }

  const { fileName, rows } = await readNumberedSheetFromForm(formData);
  assertColumns(
    rows.map((row) => row.data),
    ['tipe', 'soal'],
  );

  const validation = validateQuestionRows(rows, { existingContents });
  const firstInvalid = validation.results.find((result) => !result.valid);

  return ok({
    fileName,
    totalRows: validation.totalRows,
    validCount: validation.validCount,
    invalidCount: validation.invalidCount,
    firstInvalidRow: firstInvalid?.rowNumber ?? null,
    truncated: validation.results.length > PREVIEW_ROW_CAP,
    rows: validation.results.slice(0, PREVIEW_ROW_CAP).map((result) => ({
      rowNumber: result.rowNumber,
      title: result.title,
      valid: result.valid,
      message: result.message,
      points: result.points,
      type: result.type,
    })),
  });
});
