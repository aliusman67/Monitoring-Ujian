import ExcelJS from 'exceljs';

/**
 * Palet & helper gaya workbook ExcelJS yang dipakai bersama oleh seluruh
 * jalur unduh XLSX terhias (laporan hasil quiz, ekspor pengguna).
 *
 * Mengapa exceljs dan bukan `xlsx` (SheetJS): edisi komunitas SheetJS tidak
 * dapat menulis warna, font, atau tinggi baris, sehingga berkas keluar "polos".
 * SheetJS di src/lib/services/spreadsheet.ts tetap dipakai untuk berkas polos
 * (impor, template, CSV).
 */

/** Palet mengikuti tema hijau aplikasi. */
export const THEME = {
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

export function paint(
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

export function borderRow(row: ExcelJS.Row, color: string = THEME.rule): void {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = { bottom: { style: 'thin', color: { argb: color } } };
  });
}

/** Baris kepala tabel: hijau tua, teks putih tebal. */
export function styleTableHeader(row: ExcelJS.Row): void {
  row.height = 22;
  row.eachCell({ includeEmpty: false }, (cell) => {
    paint(cell, { fill: THEME.brand, color: THEME.white, bold: true, size: 10 });
    cell.border = { bottom: { style: 'thin', color: { argb: THEME.brandDark } } };
  });
}

/**
 * Typing exceljs 3.x mendeklarasikan hasil writeBuffer() sebagai `Buffer`
 * yang bukan Buffer Node (tidak punya `length`), sehingga tidak lolos ke
 * overload Uint8Array mana pun. Di runtime nilainya biner biasa, jadi
 * dinormalisasi lewat ArrayLike<number>; salinan barunya sekaligus memenuhi
 * tuntutan BodyInit undici akan ArrayBuffer pasti.
 */
export async function workbookBytes(workbook: ExcelJS.Workbook): Promise<ArrayBuffer> {
  const written = (await workbook.xlsx.writeBuffer()) as unknown as ArrayLike<number>;
  const bytes = new Uint8Array(written);
  return bytes.buffer;
}
