'use client';

import { useEffect, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** Lebar panel; default md. */
  size?: 'sm' | 'md' | 'lg';
}

const SIZES = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl' } as const;

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="Tutup dialog"
        onClick={onClose}
        className="absolute inset-0 bg-brand/40 backdrop-blur-[2px]"
      />
      <div className={cn('relative w-full rounded-card border border-line bg-surface shadow-card', SIZES[size])}>
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-base font-semibold text-brand">{title}</h2>
          {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
        </div>
        {children ? <div className="max-h-[65vh] overflow-y-auto px-6 py-5">{children}</div> : null}
        {footer ? (
          /* flex-wrap: footer dua tombol berlabel panjang (mis. "Kembali
             mengerjakan" + "Ya, kumpulkan") tetap muat di layar 360px. */
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
