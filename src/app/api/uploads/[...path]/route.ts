import { NextResponse } from 'next/server';
import { handle } from '@/lib/http';
import { readUploadedImage } from '@/lib/uploads';

export const dynamic = 'force-dynamic';

/**
 * GET /api/uploads/<subdir>/<file> - sajikan gambar hasil upload.
 *
 * Akses publik-READ: gambar soal harus bisa dimuat oleh pelari ujian
 * (siswa) dan portal. Keamanannya bertumpu pada nama file token acak 32 hex
 * (tidak dapat di-enumerasi) + whitelist subdir + pola nama ketat di
 * src/lib/uploads.ts — bukan pada sembunyi-sembunyi path.
 *
 * Cache: `immutable` aman karena satu nama file tidak pernah berubah isi
 * (upload baru selalu membuat nama baru) — gambar soal dibuka berulang
 * kali oleh seluruh peserta, jadi ini meringankan server saat ujian.
 */
export const GET = handle(async (
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) => {
  const { path } = await params;
  const found = await readUploadedImage(path);
  if (!found) {
    return NextResponse.json(
      { success: false, error: { code: 'NOT_FOUND', message: 'Berkas tidak ditemukan' } },
      { status: 404 },
    );
  }

  // Buffer -> Uint8Array agar kompatibel dengan tipe BodyInit di TS.
  return new NextResponse(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': found.mime,
      'Content-Length': String(found.bytes.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
      // Konten upload tidak boleh diframe/di-sniff jadi sesuatu yang lain.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
    },
  });
});
