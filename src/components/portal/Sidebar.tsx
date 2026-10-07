'use client';

/**
 * Navigasi utama portal — slicing Figma 5:404 (Dashboard Admin) dan
 * turunannya di semua layar PORTAL ADMIN WEB. Menu mengikuti role user.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrandMark } from '@/components/BrandMark';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { cn } from '@/lib/cn';

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

const NAV_BY_ROLE: Record<string, { section: string; items: NavItem[] }> = {
  admin: {
    section: 'PORTAL ADMIN',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: '/icons/layout-dashboard.svg' },
      { href: '/users', label: 'Pengguna', icon: '/icons/users.svg' },
      { href: '/classes', label: 'Kelas & Tahun Ajaran', icon: '/icons/school.svg' },
    ],
  },
  guru: {
    section: 'PORTAL GURU',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: '/icons/layout-dashboard.svg' },
      { href: '/questions', label: 'Bank Soal', icon: '/icons/file-question.svg' },
      { href: '/quizzes', label: 'Ujian', icon: '/icons/clipboard-check.svg' },
      { href: '/riwayat', label: 'Riwayat', icon: '/icons/clipboard-list.svg' },
    ],
  },
};

export function Sidebar({ role }: { role: string }) {
  const pathname = usePathname();
  const nav = NAV_BY_ROLE[role] ?? NAV_BY_ROLE.admin;

  return (
    <aside className="flex w-[260px] shrink-0 flex-col gap-8 self-stretch overflow-clip border-r border-line bg-surface p-6">
      <div className="flex items-center gap-2.5 overflow-clip">
        <BrandMark size={32} />
        <span className="text-[23px] leading-[1.45] font-semibold whitespace-nowrap text-brand">Quizkan</span>
      </div>

      <div className="flex w-full flex-col gap-[5px] overflow-clip">
        <p className="text-sm leading-[1.45] font-semibold text-brand">SMP Negeri 5 Tangerang</p>
        <p className="text-xs leading-[1.45] text-muted">Tahun ajaran 2026/2027</p>
      </div>

      <nav className="flex w-full flex-col gap-2 overflow-clip">
        <p className="text-[10px] leading-[1.45] font-semibold whitespace-nowrap text-muted">{nav.section}</p>
        {nav.items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex h-12 w-full items-center gap-3 overflow-clip rounded-field p-3 text-[13px] leading-[1.45] font-semibold transition-colors',
                active ? 'bg-primary-strong text-white' : 'bg-surface text-muted hover:bg-surface-soft',
              )}
            >
              <MaskIcon src={item.icon} size={20} />
              <span className="whitespace-nowrap">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="min-h-0 w-full flex-1" />

      {/* Pusat bantuan (Swagger UI) kini khusus admin - link disembunyikan
          dari role lain agar tidak mengajak ke halaman yang akan menolak. */}
      {role === 'admin' ? (
        <div className="flex w-full flex-col gap-2 overflow-clip rounded-card bg-canvas p-4">
          <img src="/icons/headset.svg" alt="" width={20} height={20} className="shrink-0" />
          <p className="text-sm leading-[1.45] font-semibold whitespace-nowrap text-brand">Butuh bantuan?</p>
          <p className="text-xs leading-[1.45] text-muted">Panduan penggunaan Quizkan untuk sekolah Anda.</p>
          <a href="/docs" className="text-xs leading-[1.45] font-semibold whitespace-nowrap text-primary hover:underline">
            Buka pusat bantuan →
          </a>
        </div>
      ) : null}

      <p className="text-xs leading-[1.45] whitespace-nowrap text-muted">© 2026 Quizkan</p>
    </aside>
  );
}
