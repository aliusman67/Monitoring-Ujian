import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Penyimpanan berkas upload gambar (soal, dsb.) di DISK — bukan base64 di
 * dalam JSON/DB.
 *
 * Kenapa: kolom `imageUrl` hanya VarChar(500) dan body JSON dibatasi 1 MB,
 * jadi mengirim gambar sebagai data URL sudah pasti gagal. Solusi lama
 * (base64 masuk payload) juga membuat setiap request read soal ikut memuat
 * gambar puluhan ribu karakter ke memori & connection pool — membebani
 * server, persis yang ingin dihindari.
 *
 * Desain:
 *   - Direktori root: `UPLOAD_DIR` (default `./uploads`; di container menjadi
 *     volume named `uploads` -> /app/uploads).
 *   - Nama file: token acak + ekstensi hasil SNIFF magic bytes (bukan dari
 *     nama/type klien). Tidak dapat ditebak/di-enumerasi, tabrakan nol.
 *   - Baca: hanya lewat whitelist subdir + sanitize path (anti traversal);
 *     response dibekali cache header panjang karena nama file unik-per-konten.
 */

/** Subdirektori yang diizinkan — menambah di sini = menambah permukaan. */
export const UPLOAD_SUBDIRS = ['questions'] as const;
export type UploadSubdir = (typeof UPLOAD_SUBDIRS)[number];

export function uploadsRoot(): string {
  const raw = process.env.UPLOAD_DIR?.trim();
  return path.resolve(raw && raw.length > 0 ? raw : 'uploads');
}

const IMAGE_SIGNATURES: { ext: string; mime: string; match: (b: Uint8Array) => boolean }[] = [
  {
    ext: 'png',
    mime: 'image/png',
    match: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    ext: 'jpg',
    mime: 'image/jpeg',
    match: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    ext: 'webp',
    mime: 'image/webp',
    match: (b) =>
      b.length > 12 &&
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
  {
    ext: 'gif',
    mime: 'image/gif',
    match: (b) =>
      b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38,
  },
];

/**
 * Kenali gambar dari ISI byte (magic bytes) — `file.type` dari klien tidak
 * bisa dipercaya. Mengembalikan { ext, mime } atau null bila bukan gambar
 * yang didukung (GIF diizinkan untuk animasi sederhana; SVG DITOLAK karena
 * dapat berisi script XSS dan akan dirender <img> siswa/guru).
 */
export function sniffImage(bytes: Uint8Array): { ext: string; mime: string } | null {
  for (const sig of IMAGE_SIGNATURES) {
    try {
      if (sig.match(bytes)) return { ext: sig.ext, mime: sig.mime };
    } catch {
      // signature matcher selalu pure — tapi jaga-jaga, lanjut ke berikutnya
    }
  }
  return null;
}

/** Path absolut aman di dalam uploadsRoot; null bila keluar dari root. */
function resolveWithinRoot(relPath: string): string | null {
  const root = uploadsRoot();
  const abs = path.resolve(root, relPath);
  const normalizedRoot = root.endsWith(path.sep) ? root : root + path.sep;
  if (!abs.startsWith(normalizedRoot)) return null;
  return abs;
}

/** Simpan buffer gambar; nama file acak. Melempar Error bila tipe tidak dikenal. */
export async function saveUploadedImage(
  subdir: UploadSubdir,
  bytes: Uint8Array,
): Promise<{ filename: string; mime: string }> {
  const sniffed = sniffImage(bytes);
  if (!sniffed) throw new Error('Format gambar tidak didukung (PNG/JPG/WEBP/GIF saja)');

  const dir = path.join(uploadsRoot(), subdir);
  await mkdir(dir, { recursive: true });
  const filename = `${randomBytes(16).toString('hex')}.${sniffed.ext}`;
  // turbopackIgnore: UPLOAD_DIR adalah volume RUNTIME (named volume
  // `uploads` di container) — bukan input build. Tanpa opt-out ini tracer
  // statis menganggap seluruh project ikut "dibaca" dan menyalinnya ke
  // .next/standalone (warning "Dynamic filesystem access" saat build prod).
  await writeFileAtomic(path.join(/*turbopackIgnore: true*/ dir, filename), bytes);
  return { filename, mime: sniffed.mime };
}

async function writeFileAtomic(absPath: string, bytes: Uint8Array): Promise<void> {
  // Tulis .tmp lalu rename: pembaca tidak pernah melihat file setengah jadi.
  const tmp = `${absPath}.tmp-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(/*turbopackIgnore: true*/ tmp, bytes);
    await rename(/*turbopackIgnore: true*/ tmp, absPath);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

/**
 * Baca berkas upload lewat path relatif TERFILTER. Hanya menerima
 * `<subdir>/<nama-asing>` (satu tingkat, karakter ketat) dan tetap
 * memverifikasi hasil resolve berada di dalam uploadsRoot.
 */
export async function readUploadedImage(
  segments: string[],
): Promise<{ bytes: Buffer; mime: string } | null> {
  if (segments.length !== 2) return null;
  const [subdir, filename] = segments;
  if (!(UPLOAD_SUBDIRS as readonly string[]).includes(subdir)) return null;
  if (!/^[0-9a-f]{32}\.(png|jpg|webp|gif)$/.test(filename)) return null;

  const abs = resolveWithinRoot(path.posix.join(subdir, filename));
  if (!abs) return null;

  try {
    // Volume runtime (lihat catatan turbopackIgnore di saveUploadedImage).
    const info = await stat(/*turbopackIgnore: true*/ abs);
    if (!info.isFile()) return null;
    const bytes = await readFile(/*turbopackIgnore: true*/ abs);
    const ext = filename.slice(filename.lastIndexOf('.') + 1);
    const mime = IMAGE_SIGNATURES.find((s) => s.ext === ext)?.mime ?? 'application/octet-stream';
    return { bytes, mime };
  } catch {
    return null;
  }
}
