import type { ReactNode } from 'react';

/**
 * Judul halaman portal — slicing Figma 5:442 / 5:587: judul 28px semibold
 * warna brand, keterangan 14px muted, aksi di kanan.
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex w-full flex-wrap items-center gap-6 overflow-clip">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 overflow-clip">
        <h1 className="w-full text-[28px] leading-[1.2] font-semibold text-brand">{title}</h1>
        {description ? <p className="w-full text-sm leading-[1.45] text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5 overflow-clip">{actions}</div> : null}
    </div>
  );
}
