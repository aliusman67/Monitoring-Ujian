'use client';

/**
 * Header portal — slicing Figma 5:431. Menampilkan remah jalan dan profil dari
 * GET /api/auth/me. Klik profil membuka dropdown dengan tiga aksi:
 *   - Lihat Profil      -> /profile            (halaman profil saya)
 *   - Ganti Password    -> /profile#password   (tab ganti password)
 *   - Keluar            -> POST /api/auth/logout
 */

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ApiRequestError, api } from '@/lib/api-client';
import { MobileNav } from '@/components/portal/MobileNav';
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
  profile: 'Profil Saya',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase() || '?';
}

export function Topbar({ role }: { role: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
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
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Letak dropdown (fixed) — recompute saat open, resize, dan scroll supaya
  // tetap menempel di bawah avatar.
  useEffect(() => {
    if (!open) return;
    function place() {
      const el = menuRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const segment = pathname.split('/').filter(Boolean)[0] ?? 'dashboard';
  // Sumber role: prop dari session server (selalu ada sejak render pertama).
  // `me` baru terisi setelah fetch /api/auth/me — sebelumnya `me?.role` null
  // membuat label default ke "Portal Admin" di semua halaman guru.
  const portalName = (me?.role ?? role) === 'admin' ? 'Portal Admin' : 'Portal Guru';
  const crumb = CRUMB_LABEL[segment] ?? segment;

  async function logout() {
    setLoggingOut(true);
    try {
      await api.post('/api/auth/logout', {});
    } catch {
      // sesi dianggap habis walau request gagal
    }
    // Navigasi dokumen penuh: selain bersih dari request RSC (header
    // protokol router), juga wipe cache client-router — data quiz/soal yang
    // sempat diprefetch tidak tertinggal di memori browser pasca-logout.
    window.location.replace('/login');
  }

  return (
    // CATATAN: header & kontainer menu TIDAK memakai overflow-clip, dan
    // dropdown diposisikan `fixed` (bukan absolute di bawah header) — kombinasi
    // ini menjamin menu profil tidak pernah terpotong ancestor mana pun
    // (termasuk kolom layout portal ber-overflow-clip) di semua role & ukuran
    // layar. Remahan panjang dipotong lewat truncate.
    <header className="flex h-[76px] w-full shrink-0 items-center justify-between border-b border-line bg-surface px-4 sm:px-8">
      <div className="flex min-w-0 items-center gap-2">
        {/* Hamburger + drawer navigasi; hanya tampil di layar < lg. */}
        <MobileNav role={role} />
        <p className="min-w-0 truncate text-[13px] leading-[1.45] whitespace-pre text-muted">{`${portalName}   /   ${crumb}`}</p>
      </div>

      <div className="relative flex items-center gap-3" ref={menuRef}>
        <button type="button" aria-label="Notifikasi" className="relative flex size-5 shrink-0 items-center justify-center">
          <img src="/icons/bell.svg" alt="" width={20} height={20} />
        </button>

        <button
          type="button"
          aria-label="Buka menu profil"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-3 overflow-clip rounded-full py-1 pr-1 pl-0 transition-colors hover:bg-surface-soft"
        >
          <span className="flex size-[38px] shrink-0 items-center justify-center overflow-clip rounded-full bg-primary-soft text-[13px] leading-[1.45] font-semibold text-primary-strong">
            {me ? initials(me.name) : '··'}
          </span>
          {/* Nama/role hanya tampil di layar >= sm; ponsel cukup avatar. */}
          <span className="hidden flex-col items-start overflow-clip whitespace-nowrap sm:flex">
            <span className="text-[13px] leading-[1.45] font-semibold text-ink">{me?.name ?? 'Memuat…'}</span>
            <span className="text-[11px] leading-[1.45] text-muted">{me ? (ROLE_LABEL[me.role] ?? me.role) : ' '}</span>
          </span>
          <img src="/icons/chevron-down.svg" alt="" width={16} height={16} className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
        </button>

        {open && menuPos ? (
          <div
            style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }}
            role="menu"
            aria-label="Menu profil"
            className="z-50 w-60 max-w-[calc(100vw-16px)] overflow-clip rounded-card border border-line bg-surface p-2 shadow-panel"
          >
            <div className="px-3 py-2">
              <p className="truncate text-[13px] font-semibold text-ink">{me?.name}</p>
              <p className="truncate text-xs text-muted">{me?.email ?? me?.username}</p>
            </div>
            <div className="my-1 border-t border-line" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push('/profile');
              }}
              role="menuitem"
              className="flex w-full items-center rounded-field px-3 py-2 text-left text-[13px] font-semibold text-ink transition-colors hover:bg-surface-soft"
            >
              Lihat Profil
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                // Hash dibaca halaman /profile untuk membuka tab Ganti Password.
                router.push('/profile#password');
              }}
              role="menuitem"
              className="flex w-full items-center rounded-field px-3 py-2 text-left text-[13px] font-semibold text-ink transition-colors hover:bg-surface-soft"
            >
              Ganti Password
            </button>
            <div className="my-1 border-t border-line" />
            <button
              type="button"
              onClick={logout}
              disabled={loggingOut}
              role="menuitem"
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
