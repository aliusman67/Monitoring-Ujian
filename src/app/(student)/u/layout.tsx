import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { resolveSession } from '@/lib/session';
import { BrandMark } from '@/components/BrandMark';
import { StudentTopbarLogout } from './logout-button';

/** Guard jalur siswa: hanya role siswa dengan session aktif. */
export default async function StudentLayout({ children }: { children: ReactNode }) {
  const session = await resolveSession();
  if (!session) redirect('/login');
  if (session.user.role !== 'siswa') redirect('/dashboard');

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <BrandMark size={32} />
            <span className="text-lg font-semibold text-brand">Quizkan</span>
            <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-strong">
              Portal Siswa
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-[13px] text-muted sm:block">{session.user.name}</span>
            <StudentTopbarLogout />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
