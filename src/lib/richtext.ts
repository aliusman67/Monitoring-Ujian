/**
 * Parser "rich text" untuk isi soal — subset markup yang didukung toolbar
 * editor bank soal (B/I/U, daftar, rumus, tautan).
 *
 * Kenapa markup dan bukan HTML WYSIWYG:
 *   - Kolom `content` DB adalah teks polos; tidak perlu migrasi.
 *   - Teks tampil di banyak tempat (runner siswa, hasil, modal detail,
 *     laporan). Merender HTML = butuh sanitasi; parser ini menghasilkan
 *     STRUKTUR, dan renderer React yang membangun elemen — markup apa pun
 *     yang tidak dikenal otomatis jadi teks literal, sehingga mustahil
 *     menyisipkan script (XSS by construction, bukan by filter).
 *   - Tanpa dependency baru (kontrak proyek: hindari npm tambahan).
 *
 * Sintaks (marker harus PASANG; tidak berpasangan = literal apa adanya):
 *   **tebal**            -> bold
 *   *miring*             -> italic
 *   __garis bawah__      -> underline
 *   $E = mc^2$ / `x`     -> inline rumus/kode (mono)
 *   [label](https://..)  -> tautan http/https saja
 *   - item               -> daftar; baris "- " / "• " berturut = satu <ul>
 *
 * Baris kosong memisahkan paragraf; teks sisa dipisah newline yang sama
 * (renderer memakai whitespace-pre-wrap).
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b'; v: Inline[] }
  | { t: 'i'; v: Inline[] }
  | { t: 'u'; v: Inline[] }
  | { t: 'mono'; v: string }
  | { t: 'a'; href: string; v: Inline[] };

export type Block = { t: 'p'; v: Inline[] } | { t: 'ul'; items: Inline[][] };

const SAFE_HREF = /^https?:\/\/[^\s)]+$/i;
const LIST_PREFIX = /^([-•]\s)(.*)$/;

/** Cari penutup marker mulai dari index setelah opening; -1 bila tidak ada. */
function findClose(text: string, marker: string, from: number): number {
  const idx = text.indexOf(marker, from);
  return idx === -1 || idx === from ? -1 : idx; // isi kosong dianggap tidak valid
}

function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  let i = 0;

  const flush = () => {
    if (buf) {
      out.push({ t: 'text', v: buf });
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // **bold**
    if (ch === '*' && text[i + 1] === '*') {
      const close = findClose(text, '**', i + 2);
      if (close !== -1) {
        flush();
        out.push({ t: 'b', v: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }

    // __underline__
    if (ch === '_' && text[i + 1] === '_') {
      const close = findClose(text, '__', i + 2);
      if (close !== -1) {
        flush();
        out.push({ t: 'u', v: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }

    // *italic* — aturan "flanking": pembuka tidak boleh disusul spasi dan
    // penutup tidak boleh didahului spasi; mencegah `5 * 3 ... 2 * 3`
    // (perkalian biasa) terbaca sebagai miring.
    if (ch === '*') {
      const next = text[i + 1];
      if (next && next !== ' ' && next !== '\n') {
        let close = -1;
        for (let j = i + 2; j < text.length; j += 1) {
          if (text[j] === '*' && text[j - 1] !== ' ' && text[j - 1] !== '\n') {
            close = j;
            break;
          }
        }
        if (close !== -1) {
          flush();
          out.push({ t: 'i', v: parseInline(text.slice(i + 1, close)) });
          i = close + 1;
          continue;
        }
      }
    }

    // $rumus$ atau `kode`
    if (ch === '$' || ch === '`') {
      const close = findClose(text, ch, i + 1);
      if (close !== -1) {
        flush();
        out.push({ t: 'mono', v: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // [label](url)
    if (ch === '[') {
      const labelEnd = text.indexOf(']', i + 1);
      if (labelEnd !== -1 && text[labelEnd + 1] === '(') {
        const urlEnd = text.indexOf(')', labelEnd + 2);
        const href = urlEnd === -1 ? '' : text.slice(labelEnd + 2, urlEnd);
        if (urlEnd !== -1 && SAFE_HREF.test(href)) {
          flush();
          out.push({ t: 'a', href, v: parseInline(text.slice(i + 1, labelEnd)) });
          i = urlEnd + 1;
          continue;
        }
      }
    }

    buf += ch;
    i += 1;
  }

  flush();
  return out;
}

function inlineToPlain(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.t) {
        case 'text':
          return node.v;
        case 'mono':
          return node.v;
        default:
          return inlineToPlain(node.v);
      }
    })
    .join('');
}

/**
 * Versi TANPA markup untuk pratinjau satu baris (daftar wizard, dsb.) —
 * marker dibuang, isi tiap blok disambung; newline jadi spasi, item daftar
 * dipisah "; ".
 */
export function stripRichText(input: string): string {
  return parseRichText(input)
    .map((block) =>
      block.t === 'ul'
        ? block.items.map((item) => inlineToPlain(item)).join('; ')
        : inlineToPlain(block.v),
    )
    .join(' ')
    .trim();
}

export function parseRichText(input: string): Block[] {
  const blocks: Block[] = [];
  const lines = input.split(/\r?\n/);

  let paragraph: string[] = [];
  let listItems: Inline[][] | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ t: 'p', v: parseInline(paragraph.join('\n')) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listItems && listItems.length > 0) {
      blocks.push({ t: 'ul', items: listItems });
    }
    listItems = null;
  };

  for (const line of lines) {
    const match = LIST_PREFIX.exec(line);
    if (match) {
      flushParagraph();
      if (!listItems) listItems = [];
      listItems.push(parseInline(match[2]));
      continue;
    }
    if (line.trim() === '') {
      // baris kosong: pemisah blok
      flushList();
      flushParagraph();
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushList();
  flushParagraph();

  return blocks;
}
