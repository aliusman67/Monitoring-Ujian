import { ApiError, clientIp, handle, ok } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { env } from '@/lib/env';
import { rateLimitIp } from '@/lib/rate-limit';
import { saveUploadedImage } from '@/lib/uploads';

export const dynamic = 'force-dynamic';

/** Batas ukuran multipart request SEBELUM di-buffer (header content-length). */
const HARD_LIMIT_MULTIPLIER = 1.2;

/** Pesan batas ukuran yang benar untuk KB maupun MB (500 KB ≠ "0 MB"). */
function limitLabel(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${Math.round(bytes / 1024 / 1024)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

/**
 * POST /api/uploads/question-image - unggah gambar soal (multipart/form-data,
 * field `file`).
 *
 * Alur baru menggantikan praktik lama yang mengirim gambar sebagai base64 di
 * dalam JSON `imageUrl` — itu selalu gagal validasi (kolom VarChar(500)) dan
 * membebani server (payload 1 MB+ per soal bergambar).
 *
 * Optimasi yang dijalankan:
 *   1. Browser sudah resize+kompres (lihat QuestionEditor.tsx) — server hanya
 *      memvalidasi, tidak transcode (tanpa dependency sharp).
 *   2. Batas ukuran dua lapis: header content-length lalu byteLength nyata
 *      (`UPLOAD_MAX_BYTES`, default 500 KB — hasil kompresi browser; foto
 *      mentah guru boleh jauh lebih besar karena dikecilkan di klien).
 *   3. Tipe gambar dikenali dari magic bytes — bukan dari nama/MIME klien.
 *   4. Disimpan di disk (`UPLOAD_DIR`/questions/<acak>.<ext>) dengan nama
 *      token acak; DB hanya menyimpan URL-nya (<= 500 char).
 *
 * Respons: { url } untuk diisi ke `imageUrl` saat submit soal.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);

  // Upload = aksi berat; perketat per IP di samping rate limit global.
  await rateLimitIp('upload', clientIp(request) ?? undefined, 20, 1_500, 300);

  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  const limit = env.uploadMaxBytes;
  if (Number.isFinite(declared) && declared > limit * HARD_LIMIT_MULTIPLIER) {
    throw ApiError.payloadTooLarge(`Gambar maksimal ${limitLabel(limit)}`);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError('VALIDATION_ERROR', 'Body harus multipart/form-data dengan field "file"');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new ApiError('VALIDATION_ERROR', 'Field "file" (gambar) wajib dikirim');
  }
  if (file.size > limit) {
    throw ApiError.payloadTooLarge(`Gambar maksimal ${limitLabel(limit)}`);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let saved: { filename: string; mime: string };
  try {
    saved = await saveUploadedImage('questions', bytes);
  } catch (error) {
    throw new ApiError('UNPROCESSABLE', error instanceof Error ? error.message : 'Gambar tidak valid');
  }

  return ok({
    url: `/api/uploads/questions/${saved.filename}`,
    mime: saved.mime,
    bytes: file.size,
  });
});
