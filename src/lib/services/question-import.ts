import type { QuestionType } from '@prisma/client';

import { prisma } from '@/lib/prisma';

/**
 * Validasi baris impor bank soal — SATU sumber aturan dipakai endpoint
 * pratinjau (dry-run) maupun impor sungguhan supaya pesan dan keputusan
 * "baris valid/tidak" tidak pernah berbeda antara tabel pratinjau dan hasil.
 */

/** Pemetaan label tipe Bahasa Indonesia/Inggris ke enum skema. */
export const TYPE_ALIASES: Record<string, QuestionType> = {
  'pilihan ganda': 'multiple_choice',
  pilgan: 'multiple_choice',
  pg: 'multiple_choice',
  'multiple choice': 'multiple_choice',
  mc: 'multiple_choice',
  essay: 'essay',
  esai: 'essay',
  uraian: 'essay',
};

export const OPTION_COLUMNS = ['opsi_a', 'opsi_b', 'opsi_c', 'opsi_d', 'opsi_e'];
export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E'];

/** Alias kolom bobot poin; header sudah dinormalisasi lowercase/underscore. */
const POINT_COLUMNS = ['poin', 'bobot', 'points', 'skor'];

const POINT_MIN = 0.25;
const POINT_MAX = 1000;
const TITLE_MAX = 80;

export interface QuestionRowInput {
  rowNumber: number;
  data: Record<string, string>;
}

export interface PreparedQuestionOption {
  optionLabel: string;
  optionText: string;
  isCorrect: boolean;
}

export interface PreparedQuestion {
  type: QuestionType;
  content: string;
  points: number;
  explanation: string | null;
  options: PreparedQuestionOption[];
}

export interface QuestionRowResult {
  /** Nomor baris asli di berkas (header = 1). */
  rowNumber: number;
  /** Isi soal dipotong untuk kolom "Judul soal" pada pratinjau. */
  title: string;
  valid: boolean;
  /** Alasan ketidakvalidan; kosong bila valid. */
  message: string;
  points: number;
  type: QuestionType | null;
  /** Hanya ada pada baris valid — siap ditulis ke Prisma. */
  prepared?: PreparedQuestion;
}

export interface QuestionRowValidation {
  results: QuestionRowResult[];
  validCount: number;
  invalidCount: number;
  totalRows: number;
}

function truncateTitle(content: string): string {
  return content.length > TITLE_MAX ? `${content.slice(0, TITLE_MAX - 1)}…` : content;
}

/**
 * Parse kolom poin: kosong → default skema (1), desimal koma Indonesia
 * ("20,5") diterima, rentang mengikuti validator soal (0,25–1000).
 * Mengembalikan null bila tertulis tapi tidak bisa dipakai.
 */
function parsePoints(data: Record<string, string>): { points: number; error: string | null } {
  const raw = POINT_COLUMNS.map((column) => data[column]).find((value) => value !== undefined && value.trim() !== '');
  if (raw === undefined) return { points: 1, error: null };

  const value = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value < POINT_MIN || value > POINT_MAX) {
    return { points: 1, error: `Poin tidak valid (0,25–1000)` };
  }
  return { points: Math.round(value * 100) / 100, error: null };
}

/**
 * Validasi seluruh baris tanpa menyentuh database (kecuali `existingContents`
 * yang dipasok pemanggil). Satu pesan per baris — alasan pertama yang gagal
 * yang ditampilkan, sama seperti tabel pratinjau di mockup.
 */
export function validateQuestionRows(
  rows: QuestionRowInput[],
  opts?: { existingContents?: Set<string> },
): QuestionRowValidation {
  const results: QuestionRowResult[] = [];
  const seenInFile = new Map<string, number>();

  for (const { rowNumber, data } of rows) {
    const content = (data.soal ?? '').trim();
    const base = { rowNumber, title: truncateTitle(content) };

    const fail = (message: string, points = 1, type: QuestionType | null = null): void => {
      results.push({ ...base, valid: false, message, points, type });
    };

    const typeRaw = (data.tipe ?? '').trim();
    if (!typeRaw) {
      fail('Tipe soal wajib diisi (pilihan ganda)');
      continue;
    }
    const type = TYPE_ALIASES[typeRaw.toLowerCase()];
    if (!type) {
      fail(`Tipe "${typeRaw}" tidak dikenal; gunakan pilihan ganda`);
      continue;
    }
    if (type === 'essay') {
      fail('Tipe esai dinonaktifkan; ubah baris ini menjadi pilihan ganda');
      continue;
    }

    if (!content) {
      fail('Isi soal wajib diisi', 1, type);
      continue;
    }
    if (content.length < 3) {
      fail('Isi soal minimal 3 karakter', 1, type);
      continue;
    }

    const parsedPoints = parsePoints(data);
    if (parsedPoints.error) {
      fail(parsedPoints.error, 1, type);
      continue;
    }
    const { points } = parsedPoints;

    let prepared: PreparedQuestion;
    if (type === 'multiple_choice') {
      const options = OPTION_COLUMNS.map((column, i) => ({
        optionLabel: OPTION_LABELS[i]!,
        optionText: (data[column] ?? '').trim(),
      })).filter((option) => option.optionText.length > 0);

      if (options.length < 2) {
        fail('Pilihan ganda minimal 2 opsi terisi', points, type);
        continue;
      }
      const key = (data.kunci ?? '').trim();
      if (!key) {
        fail('Kunci jawaban belum diisi', points, type);
        continue;
      }
      const keyLabel = key.toUpperCase();
      if (!options.some((option) => option.optionLabel === keyLabel)) {
        fail('Kunci jawaban wajib sesuai dengan salah satu opsi', points, type);
        continue;
      }
      prepared = {
        type,
        content,
        points,
        explanation: data.pembahasan?.trim() || null,
        options: options.map((option) => ({
          optionLabel: option.optionLabel,
          optionText: option.optionText,
          isCorrect: option.optionLabel === keyLabel,
        })),
      };
    } else {
      prepared = { type, content, points, explanation: data.pembahasan?.trim() || null, options: [] };
    }

    const duplicateKey = content.toLowerCase();
    const sameFileRow = seenInFile.get(duplicateKey);
    if (sameFileRow !== undefined) {
      fail(`Soal duplikat dengan baris ${sameFileRow}`, points, type);
      continue;
    }
    if (opts?.existingContents?.has(duplicateKey)) {
      fail('Soal sudah ada di kelompok ini', points, type);
      continue;
    }
    seenInFile.set(duplicateKey, rowNumber);

    results.push({ ...base, valid: true, message: '', points, type, prepared });
  }

  const validCount = results.filter((result) => result.valid).length;
  return { results, validCount, invalidCount: results.length - validCount, totalRows: results.length };
}

/** Isi soal (lowercase) yang sudah ada di satu kelompok — untuk cek duplikat. */
export async function fetchExistingGroupContents(groupId: number): Promise<Set<string>> {
  const rows = await prisma.question.findMany({
    where: { questionGroupId: groupId },
    select: { content: true },
  });
  return new Set(rows.map((row) => row.content.trim().toLowerCase()));
}
