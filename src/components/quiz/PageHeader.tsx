import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Judul halaman portal (Figma 5:3578): judul 28px semibold warna brand,
 * subjudul muted, aksi rata kanan.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-6', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h1 className="text-[28px] leading-[1.2] font-semibold text-brand">{title}</h1>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  );
}
