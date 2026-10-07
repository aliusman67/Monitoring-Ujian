import { redirect } from 'next/navigation';
import { resolveSession } from '@/lib/session';
import { homeForRole } from '@/lib/role-home';
import SwaggerClient from './swagger-client';

export const dynamic = 'force-dynamic';

/**
 * Halaman dokumentasi interaktif (Swagger UI) — KHUSUS ADMIN.
 *
 * Guard terjadi di server component ini: tanpa session valid diarahkan ke
 * /login, session non-admin diarahkan ke beranda role-nya. Spesifikasi
 * mentahnya (/api/docs/openapi.json) juga dilindungi requireAdmin sehingga
 * membuka URL itu langsung pun tidak memberi apa-apa ke anonim.
 */
export default async function DocsPage() {
  const session = await resolveSession();
  if (!session) redirect('/login');
  if (session.user.role !== 'admin') redirect(homeForRole(session.user.role));

  return <SwaggerClient />;
}
