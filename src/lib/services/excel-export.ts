import ExcelJS from 'exceljs';
import type { ExportDoc } from './quiz-export-doc';

/**
 * Workbook XLSX BERHIAS untuk laporan hasil quiz, dibangun dari `ExportDoc`
 * yang sama dengan pratinjau & format lain — jadi isi sel tidak bisa berbeda
 * dari yang dilihat guru di halaman pratinjau.
 *
 * Mengapa exceljs dan bukan `xlsx` (SheetJS): edisi komunitas SheetJS tidak
 * dapat menulis warna, font, atau tinggi baris, sehingga berkas keluar "polos".
 * exceljs dipakai HANYA untuk jalur unduh laporan ini; impor berkas dan
 * template tetap memakai SheetJS di src/lib/services/spreadsheet.ts.
 */

/** Palet mengikuti tema hijau aplikasi. */
const THEME = {
  brandDark: 'FF0B5D46',
  brand: 'FF0E6B4F',
  brandSoft: 'FFE7F4EE',
  ink: 'FF1C2422',
  muted: 'FF6B7573',
  white: 'FFFFFFFF',
  rule: 'FFD8E2DD',
  zebra: 'FFF4FAF7',
  danger: 'FFB4232A',
};

const FONT = 'Calibri';

export interface ExportAnswerRow {
  peserta: string;
  nomor: number;
  tipe: string;
  soal: string;
  jawaban: string;
  benar: string;
  poin: number | string;
}

function paint(
  cell: ExcelJS.Cell,
  opts: {
    fill?: string;
    color?: string;
    bold?: boolean;
    size?: number;
    /** Subset literal yang diterima exceljs 3.x; tipe `HorizontalAlignment`
     *  tidak diekspor di versi ini, jadi union ditulis tangan. */
    align?: 'left' | 'right' | 'center';
    italic?: boolean;
  } = {},
): void {
  cell.font = {
    name: FONT,
    bold: opts.bold ?? false,
    italic: opts.italic ?? false,
    size: opts.size ?? 11,
    color: { argb: opts.color ?? THEME.ink },
  };
  if (opts.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
  cell.alignment = { vertical: 'middle', horizontal: opts.align ?? 'left', wrapText: false };
}

function borderRow(row: ExcelJS.Row, color: string = THEME.rule): void {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = { bottom: { style: 'thin', color: { argb: color } } };
  });
}

/** Baris kepala tabel: hijau tua, teks putih tebal. */
function styleTableHeader(row: ExcelJS.Row): void {
  row.height = 22;
  row.eachCell({ includeEmpty: false }, (cell) => {
    paint(cell, { fill: THEME.brand, color: THEME.white, bold: true, size: 10 });
    cell.border = { bottom: { style: 'thin', color: { argb: THEME.brandDark } } };
  });
}

export async function buildStyledWorkbook(
  doc: ExportDoc,
  options: { answers?: ExportAnswerRow[] } = {},
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Quizkan';
  workbook.created = new Date();

  const colCount = doc.table.header.length;

  // --- Sheet 1: Hasil siswa -------------------------------------------------
  const ws = workbook.addWorksheet('Hasil siswa', {
    views: [{ state: 'frozen', ySplit: 9, showGridLines: false }],
  });
  ws.columns = doc.xlsxCols.map((width) => ({ width }));

  // Baris 1: pita judul.
  ws.mergeCells(1, 1, 1, colCount);
  const title = ws.getCell(1, 1);
  title.value = doc.titleLine;
  paint(title, { fill: THEME.brandDark, color: THEME.white, bold: true, size: 14 });
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  // Baris 2-3: identitas + jadwal.
  ws.mergeCells(2, 1, 2, colCount);
  paint(ws.getCell(2, 1), { bold: true, size: 11 });
  ws.getCell(2, 1).value = doc.identityLine;
  ws.getRow(2).height = 20;

  ws.mergeCells(3, 1, 3, colCount);
  paint(ws.getCell(3, 1), { color: THEME.muted, size: 10 });
  ws.getCell(3, 1).value = doc.scheduleLine;
  ws.getRow(3).height = 18;

  // Baris 5-6: blok agregat empat metrik (rentang merge dari model dokumen).
  const aggregateMerges = doc.xlsxMerges.filter((merge) => merge.r === 4 || merge.r === 5);
  for (const merge of aggregateMerges) {
    ws.mergeCells(merge.r + 1, merge.c + 1, merge.r2 + 1, merge.c2 + 1);
  }
  doc.aggregates.forEach((aggregate, index) => {
    const labelCell = ws.getCell(5, [1, 4, 6, 8][index] ?? 1);
    labelCell.value = aggregate.label;
    paint(labelCell, { fill: THEME.brandSoft, color: THEME.muted, bold: true, size: 9 });
    const valueCell = ws.getCell(6, [1, 4, 6, 8][index] ?? 1);
    valueCell.value = aggregate.value;
    paint(valueCell, { fill: THEME.brandSoft, color: THEME.brandDark, bold: true, size: 16 });
  });
  ws.getRow(5).height = 18;
  ws.getRow(6).height = 26;

  // Baris 7: catatan agregat.
  ws.mergeCells(7, 1, 7, colCount);
  paint(ws.getCell(7, 1), { color: THEME.muted, size: 9, italic: true });
  ws.getCell(7, 1).value = doc.aggregateNote;

  // Baris 9: kepala tabel peserta.
  const headerRow = ws.getRow(9);
  headerRow.values = doc.table.header;
  styleTableHeader(headerRow);

  // Baris data + zebra.
  doc.table.rows.forEach((row, index) => {
    const excelRow = ws.getRow(10 + index);
    excelRow.values = row as ExcelJS.CellValue[];
    excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const isNumber = colNumber >= 5 && colNumber <= colCount - 2;
      paint(cell, {
        fill: index % 2 === 1 ? THEME.zebra : undefined,
        bold: colNumber === 5,
        align: isNumber || colNumber === 1 ? 'right' : 'left',
        size: 10,
        color: colNumber === colCount && String(cell.value).includes('Dihentikan') ? THEME.danger : THEME.ink,
      });
    });
    borderRow(excelRow);
  });

  // Blok aktivitas terpilih setelah tabel.
  if (doc.selectedActivity) {
    const base = 10 + doc.table.rows.length + 1;
    ws.mergeCells(base, 1, base, colCount);
    paint(ws.getCell(base, 1), { fill: THEME.brandSoft, color: THEME.brandDark, bold: true, size: 11 });
    ws.getCell(base, 1).value = `AKTIVITAS TERPILIH | ${doc.selectedActivity.heading}`;
    ws.mergeCells(base + 1, 1, base + 1, colCount);
    paint(ws.getCell(base + 1, 1), { color: THEME.ink, size: 10 });
    ws.getCell(base + 1, 1).value = doc.selectedActivity.summaryLine;
    doc.selectedActivity.events.forEach((event, index) => {
      const rowNumber = base + 2 + index;
      ws.mergeCells(rowNumber, 1, rowNumber, colCount);
      paint(ws.getCell(rowNumber, 1), { color: THEME.muted, size: 10 });
      ws.getCell(rowNumber, 1).value = event;
    });
  }

  // --- Sheet 2: Ringkasan ----------------------------------------------------
  const wsSummary = workbook.addWorksheet('Ringkasan', { views: [{ showGridLines: false }] });
  wsSummary.columns = [{ width: 24 }, { width: 90 }];
  const summaryHeader = wsSummary.getRow(1);
  summaryHeader.values = ['Bagian', 'Nilai'];
  styleTableHeader(summaryHeader);
  doc.ringkasan.forEach((pair, index) => {
    const row = wsSummary.getRow(2 + index);
    row.values = [pair.bagian, pair.nilai];
    paint(row.getCell(1), { bold: true, size: 10, fill: index % 2 === 1 ? THEME.zebra : undefined });
    paint(row.getCell(2), { size: 10, fill: index % 2 === 1 ? THEME.zebra : undefined });
    borderRow(row);
  });

  // --- Sheet 3: Aktivitas ----------------------------------------------------
  const wsActivity = workbook.addWorksheet('Aktivitas', { views: [{ showGridLines: false }] });
  wsActivity.columns = [
    { width: 22 },
    { width: 12 },
    { width: 24 },
    { width: 28 },
    { width: 14 },
    { width: 14 },
  ];
  const activityHeader = wsActivity.getRow(1);
  activityHeader.values = doc.activityTable.header;
  styleTableHeader(activityHeader);
  doc.activityTable.rows.forEach((row, index) => {
    const excelRow = wsActivity.getRow(2 + index);
    excelRow.values = row as ExcelJS.CellValue[];
    excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      paint(cell, { size: 10, fill: index % 2 === 1 ? THEME.zebra : undefined, align: colNumber > 1 ? 'right' : 'left' });
    });
    borderRow(excelRow);
  });

  // --- Sheet 4 (opsional): Jawaban ------------------------------------------
  if (options.answers && options.answers.length > 0) {
    const wsAnswers = workbook.addWorksheet('Jawaban', { views: [{ showGridLines: false }] });
    wsAnswers.columns = [
      { width: 24 },
      { width: 8 },
      { width: 16 },
      { width: 60 },
      { width: 40 },
      { width: 14 },
      { width: 8 },
    ];
    const answersHeader = wsAnswers.getRow(1);
    answersHeader.values = ['Peserta', 'Nomor', 'Tipe', 'Soal', 'Jawaban', 'Benar', 'Poin'];
    styleTableHeader(answersHeader);
    options.answers.forEach((answer, index) => {
      const row = wsAnswers.getRow(2 + index);
      row.values = [
        answer.peserta,
        answer.nomor,
        answer.tipe,
        answer.soal,
        answer.jawaban,
        answer.benar,
        answer.poin,
      ];
      row.eachCell({ includeEmpty: true }, (cell) => paint(cell, { size: 10 }));
      borderRow(row);
    });
  }

  // Typing exceljs 3.x mendeklarasikan hasil writeBuffer() sebagai `Buffer`
  // yang bukan Buffer Node (tidak punya `length`), sehingga tidak lolos ke
  // overload Uint8Array mana pun. Di runtime nilainya biner biasa, jadi
  // dinormalisasi lewat ArrayLike<number>; salinan barunya sekaligus memenuhi
  // tuntutan BodyInit undici akan ArrayBuffer pasti.
  const written = (await workbook.xlsx.writeBuffer()) as unknown as ArrayLike<number>;
  const bytes = new Uint8Array(written);
  return bytes.buffer;
}
