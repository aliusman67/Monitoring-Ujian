'use client';

/**
 * Negara (state) muat/error yang dipakai ulang halaman portal.
 */

import { Button } from '@/components/ui/Button';

export function LoadingPanel({ label = 'Memuat data…' }: { label?: string }) {
  return (
    <div className="flex min-h-[160px] w-full items-center justify-center gap-3 rounded-card border border-line bg-surface px-6 py-12 text-sm text-muted shadow-panel">
      <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      {label}
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex w-full flex-col items-center justify-center gap-3 rounded-card border border-line bg-danger-soft px-6 py-12 text-center">
      <p className="text-sm font-semibold text-danger">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Coba lagi
        </Button>
      ) : null}
    </div>
  );
}
