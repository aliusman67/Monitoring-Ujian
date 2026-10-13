'use client';

/**
 * Kotak pesan bernada (sukses / peringatan / bahaya / info) untuk hasil aksi
 * dan panduan kontekstual — dipakai dialog impor bank soal (state valid &
 * invalid pada mockup) dan langkah wizard. Ikon di-tint mengikuti warna teks
 * via MaskIcon supaya satu aset SVG cukup untuk semua nada.
 */

import type { ReactNode } from 'react';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { cn } from '@/lib/cn';

export type CalloutTone = 'success' | 'warning' | 'danger' | 'info';

const TONES: Record<CalloutTone, string> = {
  success: 'bg-primary-soft text-primary-strong',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
};

const DEFAULT_ICONS: Record<CalloutTone, string> = {
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'triangle-alert',
  info: 'info',
};

export function Callout({
  tone,
  title,
  icon,
  children,
  className,
}: {
  tone: CalloutTone;
  /** Baris pertama tebal (mis. "Perbaiki baris 7"). */
  title?: string;
  /** Nama ikon di /public/icons tanpa ekstensi; default mengikuti nada. */
  icon?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-field p-4', TONES[tone], className)}
    >
      <MaskIcon src={`/icons/${icon ?? DEFAULT_ICONS[tone]}.svg`} size={18} className="mt-0.5" />
      <div className="text-[13px] leading-relaxed">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title ? 'mt-0.5' : '')}>{children}</div> : null}
      </div>
    </div>
  );
}
