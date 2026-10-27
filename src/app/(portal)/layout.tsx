import { redirect } from 'next/navigation';
import { Sidebar } from '@/components/portal/Sidebar';
import { Topbar } from '@/components/portal/Topbar';
import { resolveSession } from '@/lib/session';

/**
 * Cagar portal web (halaman staff). Siswa tidak punya area portal ini dan
 * diarahkan ke runner /u; sesi habis diarahkan ke /login.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await resolveSession();
  if (!session) redirect('/login');
  if (session.user.role === 'siswa') redirect('/u');

  return (
    <div className="flex min-h-screen items-stretch bg-canvas">
      <Sidebar role={session.user.role} />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col overflow-clip">
        <Topbar role={session.user.role} />
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}
