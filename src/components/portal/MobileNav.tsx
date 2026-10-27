'use client';

/**
 * Navigasi portal layar kecil: tombol hamburger (hanya tampil < lg) yang
 * membuka drawer off-canvas dari kiri berisi SidebarContent.
 *
 * Pola overlay/panel mengikuti ParticipantDrawer (fixed inset-0 + panel
 * fixed inset-y-0). Drawer menutup saat: klik overlay, tombol X, Escape,
 * atau pindah halaman; scroll body dikunci selama terbuka.
 */

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SidebarContent } from '@/components/portal/Sidebar';

export function MobileNav({ role }: { role: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Pindah halaman => tutup drawer (navigasi dari menu itu sendiri).
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Escape menutup; scroll body dikunci agar latar tidak ikut bergulir.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label="Buka menu navigasi"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex size-10 shrink-0 items-center justify-center rounded-field transition-colors hover:bg-surface-soft lg:hidden"
      >
        <img src="/icons/menu.svg" alt="" width={22} height={22} />
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-brand/30 lg:hidden"
          />
          <aside
            role="dialog"
            aria-label="Menu navigasi"
            className="fixed inset-y-0 left-0 z-50 flex w-full max-w-[300px] flex-col border-r border-line bg-surface shadow-card lg:hidden"
          >
            <button
              type="button"
              aria-label="Tutup"
              onClick={() => setOpen(false)}
              className="absolute top-5 right-3 z-10 rounded-field p-1 text-muted transition-colors hover:bg-surface-soft hover:text-ink"
            >
              <img src="/icons/x.svg" alt="" width={18} height={18} />
            </button>
            <SidebarContent role={role} className="min-h-0 flex-1 overflow-y-auto overflow-x-clip" />
          </aside>
        </>
      ) : null}
    </>
  );
}
