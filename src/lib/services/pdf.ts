/**
 * Generator PDF minimal TANPA dependensi eksternal (PDF 1.4, font Helvetica
 * bawaan) untuk ekspor laporan hasil quiz.
 *
 * A4 portrait dengan hiasan mengikuti tema aplikasi: pita kepala hijau tua
 * berisi merek + jenis laporan, judul hijau, kepala tabel hijau tua berteks
 * putih, baris zebra, dan kaki halaman berisi identitas laporan + nomor
 * halaman.
 *
 * CATATAN BUG LAMA YANG DIPERBAIKI DI SINI: operator `g`/`rg` di PDF mengatur
 * warna ISI yang dipakai bersama oleh rect DAN teks. Versi sebelumnya men-set
 * abu-abu terang untuk rect kepala tabel lalu tidak pernah mengembalikannya,
 * sehingga SELURUH teks ikut tergambar abu-abu terang di atas kertas putih —
 * laporan terbaca "polos". Kini setiap operasi gambar men-set warnanya sendiri.
 *
 * Catatan implementasi: seluruh dokumen dibangun sebagai string ASCII
 * (karakter di luar Latin-1 disanitasi) sehingga offset byte xref == panjang
 * string.
 */

const PAGE_W = 595; // A4 portrait
const PAGE_H = 842;
const MARGIN = 40;
const FONT_SIZE = 9;
const TITLE_SIZE = 16;
const SUB_SIZE = 10;
const ROW_H = 16;

/** Warna tema (RGB 0-1), diambil dari palet hijau aplikasi. */
const COLOR = {
  brand: [0.05, 0.42, 0.31] as const,
  brandDark: [0.04, 0.33, 0.25] as const,
  ink: [0.11, 0.13, 0.12] as const,
  muted: [0.45, 0.48, 0.47] as const,
  zebra: [0.95, 0.98, 0.96] as const,
  rule: [0.85, 0.88, 0.87] as const,
  white: [1, 1, 1] as const,
};

type Rgb = readonly [number, number, number];

export interface PdfSection {
  heading: string;
  columns: string[];
  rows: string[][];
  /** Pasangan label-nilai dua kolom sebelum tabel (blok meta laporan). */
  meta?: Array<{ label: string; value: string }>;
  /** Baris catatan setelah tabel, digambar tanpa bingkai. */
  notes?: string[];
}

export interface PdfOptions {
  /** Nama merek di pita kepala; default "Quizkan". */
  brand?: string;
  /** Identitas laporan di kanan pita kepala, mis. "ID quiz: QK-12". */
  reportId?: string;
  /** Teks kiri kaki halaman. */
  footerLeft?: string;
}

/** Sanitasi ke Latin-1 + escape karakter khusus PDF text object. */
function pdfText(value: unknown): string {
  const str = String(value ?? '');
  let out = '';
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 63;
    if (code === 40 || code === 41 || code === 92) out += `\\${ch}`; // ( ) \
    else if (code >= 32 && code <= 126) out += ch;
    else if (code >= 160 && code <= 255) out += ch; // Latin-1 supplement
    else if (code === 10 || code === 13 || code === 9) out += ' ';
    else out += '?';
  }
  return out;
}

/** Perkiraan lebar teks Helvetica (faktor rata-rata 0.52 em). */
function textWidth(text: string, size: number): number {
  return text.length * size * 0.52;
}

function truncate(text: string, maxWidth: number, size: number): string {
  if (textWidth(text, size) <= maxWidth) return text;
  const markerWidth = textWidth('~', size);
  let out = text;
  while (out.length > 1 && textWidth(out, size) > maxWidth - markerWidth) out = out.slice(0, -1);
  return `${out}~`;
}

interface PageContext {
  ops: string[];
  y: number;
}

function newPage(): PageContext {
  return { ops: [], y: PAGE_H - MARGIN };
}

function fill(page: PageContext, rgb: Rgb) {
  page.ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`);
}

function stroke(page: PageContext, rgb: Rgb, width = 0.8) {
  page.ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${width} w`);
}

function drawText(page: PageContext, text: string, x: number, y: number, size: number, bold: boolean, rgb: Rgb = COLOR.ink) {
  // Warna WAJIB diset tiap teks: operator warna bersifat menempel di graphics
  // state dan akan bocor ke operasi gambar berikutnya bila tidak.
  fill(page, rgb);
  page.ops.push(
    `BT /F${bold ? 2 : 1} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfText(text)}) Tj ET`,
  );
}

function drawRect(page: PageContext, x: number, y: number, w: number, h: number, rgb: Rgb) {
  fill(page, rgb);
  page.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
}

function drawLine(page: PageContext, x1: number, y: number, x2: number, rgb: Rgb = COLOR.rule) {
  stroke(page, rgb);
  page.ops.push(`${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`);
}

/** Lebar kolom: proporsional konten terpanjang, dibatasi ruang halaman. */
function columnWidths(columns: string[], rows: string[][]): number[] {
  const available = PAGE_W - MARGIN * 2;
  const natural = columns.map((column, index) => {
    let max = textWidth(column, FONT_SIZE) + 12;
    for (const row of rows) max = Math.max(max, textWidth(row[index] ?? '', FONT_SIZE) + 12);
    return max;
  });
  const total = natural.reduce((sum, width) => sum + width, 0);
  if (total <= available) return natural;
  const scale = available / total;
  return natural.map((width) => Math.max(28, width * scale));
}

/** Susun dokumen: pita kepala + judul + subtitle + beberapa section. */
export function buildPdf(
  title: string,
  subtitle: string | null,
  sections: PdfSection[],
  options: PdfOptions = {},
): Uint8Array {
  const brand = options.brand ?? 'Quizkan';
  const pages: PageContext[] = [];
  let page = newPage();
  pages.push(page);

  // --- Pita kepala halaman pertama (tema aplikasi) -------------------------
  const bandH = 46;
  drawRect(page, 0, page.y - bandH + 12, PAGE_W, bandH, COLOR.brandDark);
  drawText(page, brand, MARGIN, page.y - 18, 15, true, COLOR.white);
  drawText(page, 'LAPORAN HASIL QUIZ', PAGE_W - MARGIN - textWidth('LAPORAN HASIL QUIZ', 8), page.y - 14, 8, true, COLOR.white);
  if (options.reportId) {
    const idWidth = textWidth(options.reportId, 8);
    drawText(page, options.reportId, PAGE_W - MARGIN - idWidth, page.y - 26, 8, false, COLOR.white);
  }
  page.y -= bandH + 14;

  drawText(page, title, MARGIN, page.y - TITLE_SIZE, TITLE_SIZE, true, COLOR.brand);
  page.y -= TITLE_SIZE + 8;
  if (subtitle) {
    drawText(page, subtitle, MARGIN, page.y - SUB_SIZE, SUB_SIZE, false, COLOR.muted);
    page.y -= SUB_SIZE + 14;
  }

  const ensureSpace = (needed: number) => {
    if (page.y - needed < MARGIN + 24) {
      page = newPage();
      pages.push(page);
    }
  };

  for (const section of sections) {
    ensureSpace(ROW_H * 2 + 24);
    drawText(page, section.heading, MARGIN, page.y - 12, 12, true, COLOR.brand);
    page.y -= 20;

    // Blok meta: pasangan label-nilai dalam dua kolom.
    if (section.meta && section.meta.length > 0) {
      const half = Math.ceil(section.meta.length / 2);
      const colWidth = (PAGE_W - MARGIN * 2) / 2;
      ensureSpace(half * 14 + 12);
      section.meta.forEach((pair, i) => {
        const col = i < half ? 0 : 1;
        const rowIdx = col === 0 ? i : i - half;
        const x = MARGIN + col * colWidth;
        const y = page.y - 10 - rowIdx * 14;
        drawText(page, pair.label, x, y, FONT_SIZE, true, COLOR.muted);
        drawText(page, truncate(pair.value, colWidth - 74, FONT_SIZE), x + 70, y, FONT_SIZE, false, COLOR.ink);
      });
      page.y -= half * 14 + 12;
    }

    const widths = columnWidths(section.columns, section.rows);
    const tableWidth = widths.reduce((a, b) => a + b, 0);

    const drawHeader = () => {
      ensureSpace(ROW_H + 4);
      drawRect(page, MARGIN, page.y - ROW_H + 4, tableWidth, ROW_H, COLOR.brand);
      let x = MARGIN;
      section.columns.forEach((column, index) => {
        drawText(page, truncate(column, widths[index]! - 6, FONT_SIZE), x + 4, page.y - ROW_H + 9, FONT_SIZE, true, COLOR.white);
        x += widths[index]!;
      });
      page.y -= ROW_H;
    };

    drawHeader();

    section.rows.forEach((row, rowIndex) => {
      if (page.y - ROW_H < MARGIN + 24) drawHeader(); // ulang header di halaman baru
      if (rowIndex % 2 === 1) {
        drawRect(page, MARGIN, page.y - ROW_H + 2, tableWidth, ROW_H, COLOR.zebra);
      }
      let x = MARGIN;
      row.forEach((cell, index) => {
        drawText(
          page,
          truncate(cell ?? '', (widths[index] ?? 60) - 6, FONT_SIZE),
          x + 4,
          page.y - ROW_H + 5,
          FONT_SIZE,
          false,
          COLOR.ink,
        );
        x += widths[index] ?? 60;
      });
      drawLine(page, MARGIN, page.y - ROW_H + 1.5, MARGIN + tableWidth);
      page.y -= ROW_H;
    });

    for (const note of section.notes ?? []) {
      ensureSpace(14);
      drawText(page, truncate(note, PAGE_W - MARGIN * 2, FONT_SIZE - 1), MARGIN, page.y - 10, FONT_SIZE - 1, false, COLOR.muted);
      page.y -= 13;
    }
    page.y -= 12;
  }

  // --- Kaki halaman (semua halaman, setelah jumlah halaman diketahui) ------
  const footerLeft = options.footerLeft ?? 'Quizkan';
  pages.forEach((context, index) => {
    const footerY = MARGIN - 8;
    drawLine(context, MARGIN, footerY + 10, PAGE_W - MARGIN);
    drawText(context, footerLeft, MARGIN, footerY, 8, false, COLOR.muted);
    const pageLabel = `Halaman ${index + 1} dari ${pages.length}`;
    drawText(context, pageLabel, PAGE_W - MARGIN - textWidth(pageLabel, 8), footerY, 8, false, COLOR.muted);
  });

  // --- Rakit objek PDF -------------------------------------------------------
  const objects: string[] = [];
  const objectOffsets: number[] = [];
  let pdf = '%PDF-1.4\n';

  const pushObject = (body: string): number => {
    const id = objects.length + 1;
    objects.push(body);
    return id;
  };

  // Urutan objek: Catalog(1) Pages(2) Font(3) Font-Bold(4) lalu page/content.
  const catalogId = pushObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pagesId = pushObject(''); // placeholder, diisi setelah halaman dibuat
  pushObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pushObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  for (const pageContext of pages) {
    const content = pageContext.ops.join('\n');
    const contentId = pushObject(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
    const pageId = pushObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  for (let i = 0; i < objects.length; i += 1) {
    objectOffsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of objectOffsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  // ASCII/Latin-1 murni -> konversi 1:1 ke byte.
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '_').slice(0, 120);
}

/** Respons unduhan PDF dari judul + subtitle + section. */
export function pdfResponse(
  title: string,
  subtitle: string | null,
  sections: PdfSection[],
  fileName: string,
  options: PdfOptions = {},
): Response {
  // Buffer (subkelas Uint8Array) diterima BodyInit di runtime Node; konversi
  // ini menghindari masalah tipe Uint8Array<ArrayBufferLike> vs BodyInit.
  const bytes = Buffer.from(buildPdf(title, subtitle, sections, options));
  return new Response(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${sanitizeFileName(fileName)}.pdf"`,
    },
  });
}
