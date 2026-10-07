import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Proxy (Next 16, pengganti konvensi middleware): membersihkan header
 * protokol router Next.js dari request yang masuk ke /api/**.
 *
 * `next-router-state-tree` (dan kerabatnya: `next-url`, prefetch flags)
 * adalah header REQUEST yang dikirim client router App Router milik browser
 * saat soft-navigation/prefetch — bukan header yang server "pasang" sehingga
 * bisa dimatikan lewat config; tidak ada knob resmi untuk menghapusnya dari
 * kawat. Nilainya hanya berisi bentuk tree rute halaman yang sedang dibuka
 * browser itu. Untuk request halaman/RSC header ini DIPERLUKAN navigasi
 * parsial, jadi tidak disentuh. Route Handler /api tidak pernah membacanya —
 * di sini dibuang agar tidak ikut terekam di log akses / tool audit dan tidak
 * menumpuk noise di permukaan API.
 */
export default function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete('next-router-state-tree');
  headers.delete('next-url');
  headers.delete('next-router-prefetch');
  headers.delete('next-router-segment-prefetch');
  return NextResponse.next({ request: { headers } });
}

/** HANYA /api/** — halaman (RSC) dibiarkan utuh agar navigasi tidak rusak. */
export const config = {
  matcher: ['/api/:path*'],
};
