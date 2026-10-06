import { Difficulty, ImportStatus, ImportType, Prisma, QuestionType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { importQuestionsQuerySchema } from '@/lib/validators/question';
import {
  assertColumns,
  readUploadedSheet,
  type ImportOutcome,
  type RowError,
} from '@/lib/services/spreadsheet';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const REQUIRED_COLUMNS = ['pertanyaan', 'tipe', 'opsi_a', 'opsi_b', 'jawaban_benar'];

// Terima istilah Indonesia maupun nilai enum Inggris langsung.
const TYPE_MAP: Record<string, QuestionType> = {
  PILIHAN_GANDA: QuestionType.MULTIPLE_CHOICE,
  JAWABAN_GANDA: QuestionType.MULTIPLE_ANSWER,
  BENAR_SALAH: QuestionType.TRUE_FALSE,
  ISIAN: QuestionType.SHORT_ANSWER,
  MULTIPLE_CHOICE: QuestionType.MULTIPLE_CHOICE,
  MULTIPLE_ANSWER: QuestionType.MULTIPLE_ANSWER,
  TRUE_FALSE: QuestionType.TRUE_FALSE,
  SHORT_ANSWER: QuestionType.SHORT_ANSWER,
};

const DIFFICULTY_MAP: Record<string, Difficulty> = {
  MUDAH: Difficulty.EASY,
  SEDANG: Difficulty.MEDIUM,
  SULIT: Difficulty.HARD,
  EASY: Difficulty.EASY,
  MEDIUM: Difficulty.MEDIUM,
  HARD: Difficulty.HARD,
};

const OPTION_COLUMNS: Array<{ col: string; label: string }> = [
  { col: 'opsi_a', label: 'A' },
  { col: 'opsi_b', label: 'B' },
  { col: 'opsi_c', label: 'C' },
  { col: 'opsi_d', label: 'D' },
  { col: 'opsi_e', label: 'E' },
];

/**
 * POST /api/questions/import - import massal soal dari CSV/Excel.
 *
 * Baris yang gagal divalidasi dikumpulkan sebagai RowError tetapi TIDAK
 * menghentikan import - baris lain yang valid tetap tersimpan. Seluruh hasil
 * dicatat ke ImportJob untuk jejak audit dan dapat ditinjau ulang.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const query = parseQuery(request, importQuestionsQuerySchema);
  const { fileName, rows } = await readUploadedSheet(request);
  assertColumns(rows, REQUIRED_COLUMNS);

  // Subject fallback dari query divalidasi sekali agar pesan error-nya jelas.
  if (query.subjectId) {
    const exists = await prisma.subject.findUnique({
      where: { id: query.subjectId },
      select: { id: true },
    });
    if (!exists) throw ApiError.unprocessable('Mata pelajaran pada query tidak ditemukan');
  }

  // Peta kode -> id supaya tidak query berulang untuk setiap baris.
  const subjects = await prisma.subject.findMany({ select: { id: true, code: true } });
  const subjectByCode = new Map(subjects.map((s) => [s.code.toUpperCase(), s.id]));

  const errors: RowError[] = [];
  let successRows = 0;

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    const rowNumber = index + 2; // +2: baris 1 adalah header, data mulai baris 2
    const cell = (key: string) => (row[key] ?? '').trim();

    try {
      const text = cell('pertanyaan');
      if (!text) throw new Error('Kolom pertanyaan wajib diisi');

      const typeKey = cell('tipe').toUpperCase().replace(/\s+/g, '_');
      const type = TYPE_MAP[typeKey];
      if (!type) throw new Error(`Tipe "${cell('tipe')}" tidak dikenali`);

      let difficulty: Difficulty = Difficulty.MEDIUM;
      const diffRaw = cell('tingkat_kesulitan').toUpperCase();
      if (diffRaw) {
        const mapped = DIFFICULTY_MAP[diffRaw];
        if (!mapped) {
          throw new Error(`Tingkat kesulitan "${cell('tingkat_kesulitan')}" tidak dikenali (MUDAH/SEDANG/SULIT)`);
        }
        difficulty = mapped;
      }

      let subjectId: string | null = query.subjectId ?? null;
      const codeRaw = cell('mata_pelajaran');
      if (codeRaw) {
        const mapped = subjectByCode.get(codeRaw.toUpperCase());
        if (!mapped) throw new Error(`Mata pelajaran kode "${codeRaw}" tidak ditemukan`);
        subjectId = mapped;
      }

      let gradeLevel: number | null = null;
      const kelasRaw = cell('kelas');
      if (kelasRaw) {
        const n = Number(kelasRaw);
        if (!Number.isInteger(n) || n < 1 || n > 12) {
          throw new Error(`Kelas "${kelasRaw}" tidak valid (gunakan angka 1-12)`);
        }
        gradeLevel = n;
      }

      let points = 1;
      const poinRaw = cell('poin');
      if (poinRaw) {
        const n = Number(poinRaw);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw new Error(`Poin "${poinRaw}" tidak valid (gunakan angka 1-100)`);
        }
        points = n;
      }

      const explanation = cell('pembahasan') || null;
      const tags = cell('tag')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);

      const answerRaw = cell('jawaban_benar');
      if (!answerRaw) throw new Error('Kolom jawaban_benar wajib diisi');

      if (type === QuestionType.SHORT_ANSWER) {
        // ISIAN: jawaban_benar menjadi kunci jawaban (answerKey), tanpa opsi.
        await prisma.question.create({
          data: {
            subjectId,
            createdById: auth.user.id,
            type,
            difficulty,
            gradeLevel,
            text,
            points,
            explanation,
            answerKey: answerRaw,
            tags,
          },
        });
      } else {
        const options = OPTION_COLUMNS.map(({ col, label }) => ({ label, text: cell(col) })).filter(
          (o) => o.text.length > 0,
        );
        if (options.length < 2) throw new Error('Minimal 2 opsi untuk tipe pilihan');

        const optionLabels = new Set(options.map((o) => o.label));
        const correctLabels = [
          ...new Set(
            answerRaw
              .split(',')
              .map((l) => l.trim().toUpperCase())
              .filter(Boolean),
          ),
        ];
        for (const label of correctLabels) {
          if (!optionLabels.has(label)) {
            throw new Error(`Label jawaban "${label}" tidak ada di antara opsi`);
          }
        }

        if (type === QuestionType.MULTIPLE_ANSWER) {
          if (correctLabels.length < 2) {
            throw new Error('Tipe jawaban ganda harus memiliki minimal 2 jawaban benar');
          }
        } else if (correctLabels.length !== 1) {
          throw new Error('Harus ada tepat satu jawaban benar');
        }

        await prisma.question.create({
          data: {
            subjectId,
            createdById: auth.user.id,
            type,
            difficulty,
            gradeLevel,
            text,
            points,
            explanation,
            tags,
            options: {
              create: options.map((o, i) => ({
                label: o.label,
                text: o.text,
                orderIndex: i,
                isCorrect: correctLabels.includes(o.label),
              })),
            },
          },
        });
      }

      successRows++;
    } catch (error) {
      errors.push({
        row: rowNumber,
        message: error instanceof Error ? error.message : 'Baris gagal diproses',
        data: row,
      });
    }
  }

  const totalRows = rows.length;
  const failedRows = errors.length;
  // Dianggap gagal total hanya bila tidak ada satu pun baris berhasil.
  const status = successRows === 0 ? ImportStatus.FAILED : ImportStatus.COMPLETED;

  const job = await prisma.importJob.create({
    data: {
      type: ImportType.QUESTIONS,
      status,
      fileName,
      totalRows,
      successRows,
      failedRows,
      errors: errors.length > 0 ? (errors as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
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
    metadata: { totalRows, successRows, failedRows },
    request,
  });

  const outcome: ImportOutcome = { totalRows, successRows, failedRows, errors };
  return ok({ ...outcome, importJobId: job.id });
});
