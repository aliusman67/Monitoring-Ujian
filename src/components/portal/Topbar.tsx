'use client';

/**
 * Header portal — slicing Figma 5:431. Menampilkan remah jalan, profil dari
 * GET /api/auth/me, dan menu keluar (POST /api/auth/logout).
 */

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';

interface MeResponse {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: string;
  avatarUrl: string | null;
}

const ROLE_LABEL: Record<string, string> = { admin: 'Administrator', guru: 'Guru' };

const CRUMB_LABEL: Record<string, string> = {
  dashboard: 'Dashboard',
  users: 'Manajemen Pengguna',
  classes: 'Manajemen Kelas',
  questions: 'Bank Soal',
  quizzes: 'Ujian',
  riwayat: 'Riwayat',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase() || '?';
}

export function Topbar() {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<MeResponse>('/api/auth/me', undefined, controller.signal)
      .then(({ data }) => setMe(data))
      .catch((error) => {
        if (error instanceof ApiRequestError && error.status === 401) router.replace('/login');
      });
    return () => controller.abort();
  }, [router]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const segment = pathname.split('/').filter(Boolean)[0] ?? 'dashboard';
  const portalName = me?.role === 'guru' ? 'Portal Guru' : 'Portal Admin';
  const crumb = CRUMB_LABEL[segment] ?? segment;

  async function logout() {
    setLoggingOut(true);
    try {
      await api.post('/api/auth/logout', {});
    } catch {
      // sesi dianggap habis walau request gagal
    }
    router.replace('/login');
    router.refresh();
  }

  return (
    <header className="flex h-[76px] w-full shrink-0 items-center justify-between overflow-clip border-b border-line bg-surface px-8">
      <p className="text-[13px] leading-[1.45] whitespace-pre text-muted">{`${portalName}   /   ${crumb}`}</p>

      <div className="relative flex items-center gap-3 overflow-clip" ref={menuRef}>
        <button type="button" aria-label="Notifikasi" className="relative flex size-5 shrink-0 items-center justify-center">
          <img src="/icons/bell.svg" alt="" width={20} height={20} />
        </button>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-3 overflow-clip rounded-full py-1 pr-1 pl-0 transition-colors hover:bg-surface-soft"
        >
          <span className="flex size-[38px] shrink-0 items-center justify-center overflow-clip rounded-full bg-primary-soft text-[13px] leading-[1.45] font-semibold text-primary-strong">
            {me ? initials(me.name) : '··'}
          </span>
          <span className="flex flex-col items-start overflow-clip whitespace-nowrap">
            <span className="text-[13px] leading-[1.45] font-semibold text-ink">{me?.name ?? 'Memuat…'}</span>
            <span className="text-[11px] leading-[1.45] text-muted">{me ? (ROLE_LABEL[me.role] ?? me.role) : ' '}</span>
          </span>
          <img src="/icons/chevron-down.svg" alt="" width={16} height={16} className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
        </button>

        {open ? (
          <div className="absolute top-full right-0 z-40 mt-2 w-60 overflow-clip rounded-card border border-line bg-surface p-2 shadow-panel">
            <div className="px-3 py-2">
              <p className="truncate text-[13px] font-semibold text-ink">{me?.name}</p>
              <p className="truncate text-xs text-muted">{me?.email ?? me?.username}</p>
            </div>
            <div className="my-1 border-t border-line" />
            <button
              type="button"
              onClick={logout}
              disabled={loggingOut}
              className="flex w-full items-center gap-2 rounded-field px-3 py-2 text-left text-[13px] font-semibold text-danger transition-colors hover:bg-danger-soft disabled:opacity-60"
            >
              {loggingOut ? 'Sedang keluar…' : 'Keluar'}
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
