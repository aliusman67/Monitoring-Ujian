import { redirect } from 'next/navigation';
import { resolveSession } from '@/lib/session';
import { homeForRole } from '@/lib/role-home';

/**
 * Akar aplikasi: lempar ke beranda sesuai sesi.
 * siswa → /u, admin/guru → /dashboard, tanpa sesi → /login.
 */
export default async function RootPage() {
  const session = await resolveSession();
  if (!session) redirect('/login');
  redirect(homeForRole(session.user.role));
}
