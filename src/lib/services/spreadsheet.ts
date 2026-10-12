import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { ApiError } from '../http';

/**
 * Baca/tulis CSV dan Excel untuk fitur import pengguna, import soal, template,
 * dan export hasil quiz.
 */

export type SheetRow = Record<string, string>;

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ROWS = 5_000;

/** Samakan header: trim, lowercase, spasi -> underscore. */
function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, '_');
}

function normalizeRow(row: Record<string, unknown>): SheetRow {
  const result: SheetRow = {};
  for (const [key, value] of Object.entries(row)) {
    result[normalizeHeader(key)] = value === null || value === undefined ? '' : String(value).trim();
  }
  return result;
}

/**
 * CSV injection guard: Excel/Sheets mengeksekusi sel yang diawali `=`, `+`,
 * `-`, `@` sebagai formula. Isi sel berasal dari data yang dikendalikan siswa
 * (jawaban teks, nama) dan dibuka guru - jadi setiap sel string dengan pemicu
 * tersebut diberi prefix `'` agar diperlakukan sebagai teks.
 */
const FORMULA_TRIGGER = /^[=+\-@]/;

function guardFormulaCells(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return rows.map((row) => {
    const guarded: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      guarded[key] = typeof value === 'string' && FORMULA_TRIGGER.test(value) ? `'${value}` : value;
    }
    return guarded;
  });
}

/** Ambil file dari multipart form-data yang sudah ter-parse. */
export async function readSheetFromForm(
  formData: FormData,
  fieldName = 'file',
): Promise<{ fileName: string; rows: SheetRow[] }> {
  const file = formData.get(fieldName);
  if (!(file instanceof File)) {
    throw ApiError.unprocessable(`Field "${fieldName}" wajib diisi dengan berkas CSV atau Excel`);
  }
  if (file.size === 0) {
    throw ApiError.unprocessable('Berkas kosong');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw ApiError.unprocessable('Ukuran berkas melebihi 5 MB');
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  // Format diputuskan dari ISI berkas, bukan dari nama/MIME yang dikontrol
  // pengunggah. XLSX adalah arsip zip (magic PK\x03\x04); selain itu diperlakukan
  // sebagai CSV teks. Berkas .csv bernama tapi berisi zip ikut terdeteksi aman.
  const isZip =
    buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;

  const rows = isZip ? parseExcel(buffer) : parseCsv(buffer);

  if (rows.length === 0) {
    throw ApiError.unprocessable('Berkas tidak memiliki baris data');
  }
  if (rows.length > MAX_ROWS) {
    throw ApiError.unprocessable(`Maksimal ${MAX_ROWS} baris per import`);
  }

  return { fileName: file.name.slice(0, 255), rows };
}

/** Ambil file dari request multipart dan ubah menjadi array baris. */
export async function readUploadedSheet(
  request: Request,
  fieldName = 'file',
): Promise<{ fileName: string; rows: SheetRow[] }> {
  const formData = await request.formData().catch(() => {
    throw ApiError.unprocessable('Request harus berupa multipart/form-data');
  });
  return readSheetFromForm(formData, fieldName);
}

function parseCsv(buffer: Buffer): SheetRow[] {
  const parsed = Papa.parse<Record<string, unknown>>(buffer.toString('utf8'), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });

  if (parsed.errors.length > 0) {
    const first = parsed.errors[0]!;
    throw ApiError.unprocessable(`CSV tidak valid pada baris ${(first.row ?? 0) + 2}: ${first.message}`);
  }

  return parsed.data.map(normalizeRow);
}

function parseExcel(buffer: Buffer): SheetRow[] {
  // `sheetRows` membatasi ekspansi saat parsing - tanpa ini, workbook zip
  // 5 MB yang dikustom (rasio deflate bisa >1000:1) bisa mengembang menjadi
  // jutaan baris di memori (zip bomb). Batasi satu baris di atas MAX_ROWS
  // agar pemeriksaan batas di pemanggil tetap memberi pesan yang benar.
  const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: MAX_ROWS + 1 });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw ApiError.unprocessable('Workbook tidak memiliki sheet');

  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName]!, {
    defval: '',
    raw: false,
  });

  return raw.map(normalizeRow);
}

export function assertColumns(rows: SheetRow[], requiredColumns: string[]): void {
  const present = new Set(Object.keys(rows[0] ?? {}));
  const missing = requiredColumns.filter((column) => !present.has(column));
  if (missing.length > 0) {
    throw ApiError.unprocessable(`Kolom wajib tidak ditemukan: ${missing.join(', ')}`, {
      missingColumns: missing,
      expectedColumns: requiredColumns,
    });
  }
}

// ---------------------------------------------------------------------------
// Penulisan berkas
// ---------------------------------------------------------------------------

export type ExportFormat = 'xlsx' | 'csv';

export interface SheetDefinition {
  name: string;
  rows?: Array<Record<string, unknown>>;
  /**
   * Baris mentah (array-of-arrays) untuk tata letak yang bukan tabel seragam —
   * laporan dengan baris judul, blok agregat, lalu tabel di bawahnya. Bila
   * diisi, `rows` diabaikan untuk sheet ini.
   */
  aoa?: Array<Array<string | number | null>>;
  /**
   * Rentang sel yang digabung (0-based) — dipakai agar baris kepala laporan
   * terbentang penuh seperti template, bukan terpecah per kolom.
   */
  merges?: XLSX.Range[];
  /** Lebar kolom dalam satuan karakter; tanpa ini lebar mengikuti isi. */
  cols?: XLSX.ColInfo[];
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '_').slice(0, 120);
}

/** Bangun respons unduhan berisi satu atau beberapa sheet. */
export function sheetResponse(
  sheets: SheetDefinition[],
  fileName: string,
  format: ExportFormat = 'xlsx',
  options: { csvDelimiter?: string } = {},
): Response {
  const safeName = sanitizeFileName(fileName);
  // Default koma; laporan hasil memakai titik koma karena locale id-ID menulis
  // desimal dengan koma (nilai "76,9" akan pecah jadi dua kolom bila dipisah koma).
  const delimiter = options.csvDelimiter ?? ',';

  if (format === 'csv') {
    // CSV hanya mendukung satu tabel, jadi ambil sheet pertama.
    const first = sheets[0];
    const csv = first?.aoa
      ? Papa.unparse(first.aoa as unknown[][], { delimiter })
      : Papa.unparse(guardFormulaCells(first?.rows ?? []), { delimiter });
    // BOM agar Excel di Windows membaca UTF-8 dengan benar.
    return new Response('﻿' + csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeName}.csv"`,
      },
    });
  }

  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    // XLSX menyimpan string sebagai inline string (sel bertipe text, bukan
    // formula) sehingga tidak dieksekusi saat dibuka - guard prefix hanya
    // diperlukan untuk jalur CSV yang diinterpretasi ulang oleh Excel.
    const worksheet = sheet.aoa
      ? XLSX.utils.aoa_to_sheet(sheet.aoa)
      : XLSX.utils.json_to_sheet(guardFormulaCells(sheet.rows ?? []));
    // Hiasan template yang didukung SheetJS edisi komunitas: penggabungan sel
    // dan lebar kolom. (Warna/font butuh varian berbayar, jadi tidak dipakai.)
    if (sheet.merges && sheet.merges.length > 0) worksheet['!merges'] = sheet.merges;
    if (sheet.cols && sheet.cols.length > 0) worksheet['!cols'] = sheet.cols;
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31));
  }

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safeName}.xlsx"`,
    },
  });
}

export interface RowError {
  row: number;
  message: string;
  data?: Record<string, string>;
}

export interface ImportOutcome {
  totalRows: number;
  successRows: number;
  failedRows: number;
  errors: RowError[];
}

/**
 * Buang kolom kredensial dari baris mentah sebelum ikut disimpan ke
 * ImportJob/errors - baris gagal tidak boleh meninggalkan password plaintext
 * di database maupun di respons API.
 */
const SENSITIVE_ROW_KEYS = new Set(['password', 'defaultpassword', 'sandbox', 'token']);

export function redactRowData(row: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    clean[key] = SENSITIVE_ROW_KEYS.has(key.toLowerCase()) ? '[diraedaksi]' : value;
  }
  return clean;
}
