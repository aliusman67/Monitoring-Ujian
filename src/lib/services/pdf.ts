/**
 * Generator PDF minimal TANPA dependensi eksternal (PDF 1.4, font Helvetica
 * bawaan) untuk ekspor laporan hasil quiz.
 *
 * Sengaja sederhana: teks ASCII/Latin-1, tabel dengan lebar kolom proporsional,
 * paginasi otomatis, orientasi landscape A4. Bukan PDF engine serbaguna -
 * cukup untuk "Laporan tersedia dalam Excel, CSV, dan PDF" pada desain.
 *
 * Catatan implementasi: seluruh dokumen dibangun sebagai string ASCII (karakter
 * di luar Latin-1 disanitasi) sehingga offset byte xref == panjang string.
 */

const PAGE_W = 842; // A4 landscape
const PAGE_H = 595;
const MARGIN = 40;
const FONT_SIZE = 9;
const TITLE_SIZE = 16;
const SUB_SIZE = 10;
const ROW_H = 16;

export interface PdfSection {
  heading: string;
  columns: string[];
  rows: string[][];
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

interface PageContext {
  ops: string[];
  y: number;
}

function newPage(): PageContext {
  return { ops: [], y: PAGE_H - MARGIN };
}

function drawText(page: PageContext, text: string, x: number, y: number, size: number, bold: boolean) {
  page.ops.push(
    `BT /F${bold ? 2 : 1} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfText(text)}) Tj ET`,
  );
}

function drawRect(page: PageContext, x: number, y: number, w: number, h: number, gray: number) {
  page.ops.push(`${gray} g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
}

/** Susun dokumen: judul + subtitle + beberapa section tabel. */
export function buildPdf(title: string, subtitle: string | null, sections: PdfSection[]): Uint8Array {
  const pages: PageContext[] = [];
  let page = newPage();
  pages.push(page);

  drawText(page, title, MARGIN, page.y - TITLE_SIZE, TITLE_SIZE, true);
  page.y -= TITLE_SIZE + 8;
  if (subtitle) {
    drawText(page, subtitle, MARGIN, page.y - SUB_SIZE, SUB_SIZE, false);
    page.y -= SUB_SIZE + 14;
  }

  const ensureSpace = (needed: number) => {
    if (page.y - needed < MARGIN) {
      page = newPage();
      pages.push(page);
    }
  };

  for (const section of sections) {
    ensureSpace(ROW_H * 2 + 24);
    drawText(page, section.heading, MARGIN, page.y - 12, 12, true);
    page.y -= 20;

    const widths = columnWidths(section.columns, section.rows);

    const drawHeader = () => {
      ensureSpace(ROW_H + 4);
      drawRect(page, MARGIN, page.y - ROW_H + 4, widths.reduce((a, b) => a + b, 0), ROW_H, 0.93);
      let x = MARGIN;
      section.columns.forEach((column, index) => {
        drawText(page, truncate(column, widths[index]! - 6, FONT_SIZE), x + 4, page.y - ROW_H + 9, FONT_SIZE, true);
        x += widths[index]!;
      });
      page.y -= ROW_H;
    };

    drawHeader();

    for (const row of section.rows) {
      if (page.y - ROW_H < MARGIN) drawHeader(); // ulang header di halaman baru
      let x = MARGIN;
      row.forEach((cell, index) => {
        drawText(
          page,
          truncate(cell ?? '', (widths[index] ?? 60) - 6, FONT_SIZE),
          x + 4,
          page.y - ROW_H + 5,
          FONT_SIZE,
          false,
        );
        x += widths[index] ?? 60;
      });
      // Garis pemisah baris tipis.
      page.ops.push(`0.9 G ${MARGIN} ${page.y - ROW_H + 1.5} m ${MARGIN + widths.reduce((a, b) => a + b, 0)} ${page.y - ROW_H + 1.5} l S`);
      page.y -= ROW_H;
    }
    page.y -= 12;
  }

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

/** Respons unduhan PDF dari judul + section tabel. */
export function pdfResponse(title: string, subtitle: string | null, sections: PdfSection[], fileName: string): Response {
  // Buffer (subkelas Uint8Array) diterima BodyInit di runtime Node; konversi
  // ini menghindari masalah tipe Uint8Array<ArrayBufferLike> vs BodyInit.
  const bytes = Buffer.from(buildPdf(title, subtitle, sections));
  return new Response(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${sanitizeFileName(fileName)}.pdf"`,
    },
  });
}
