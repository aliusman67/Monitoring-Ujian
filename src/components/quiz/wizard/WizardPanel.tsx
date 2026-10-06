import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Kartu panel wizard (Figma 5:5449): border line, radius 12, judul 18px brand. */
export function WizardPanel({
  title,
  children,
  actions,
  className,
}: {
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn('flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel', className)}
    >
      {title ? (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-brand">{title}</h2>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}
