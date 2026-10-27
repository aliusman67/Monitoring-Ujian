'use client';

import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/**
 * Kontrol isian mengikuti desain Figma: label 13px semibold, kotak input putih
 * border #e6f4ed radius 8px tinggi minimum 46px.
 */

export interface FieldShellProps {
  label: string;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}

export function FieldShell({ label, error, hint, htmlFor, children, className }: FieldShellProps) {
  return (
    <div className={cn('flex w-full flex-col gap-[7px]', className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

// text-base (16px) di bawah sm: iOS Safari men-zoom halaman otomatis saat
// fokus ke input berukuran < 16px — sangat mengganggu di tengah ujian.
// Desktop (sm:) tetap 13px sesuai desain Figma.
const CONTROL_BASE =
  'w-full rounded-field border bg-surface px-3 py-3 text-base sm:text-[13px] text-ink placeholder:text-muted/70 ' +
  'focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors min-h-[46px]';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, trailing, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const control = (
    <div
      className={cn(
        CONTROL_BASE,
        'flex items-center gap-2',
        error ? 'border-danger' : 'border-line',
        className,
      )}
    >
      <input
        ref={ref}
        id={inputId}
        className="min-w-0 flex-1 bg-transparent outline-none"
        {...rest}
      />
      {trailing}
    </div>
  );
  if (!label) return control;
  return (
    <FieldShell label={label} error={error} hint={hint} htmlFor={inputId}>
      {control}
    </FieldShell>
  );
});

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'trailing'> {}

/** Input password dengan tombol tampil/sembunyi (ikon mata dari desain). */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  props,
  ref,
) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      {...props}
      ref={ref}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          tabIndex={-1}
          aria-label={visible ? 'Sembunyikan password' : 'Tampilkan password'}
          onClick={() => setVisible((v) => !v)}
          className="shrink-0 text-muted hover:text-ink"
        >
          <img
            src="/icons/eye.svg"
            alt=""
            width={18}
            height={18}
            className={cn('size-[18px]', visible && 'opacity-60')}
          />
        </button>
      }
    />
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, className, id, children, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const control = (
    <select
      ref={ref}
      id={selectId}
      className={cn(CONTROL_BASE, error ? 'border-danger' : 'border-line', 'py-[11px]', className)}
      {...rest}
    >
      {children}
    </select>
  );
  if (!label) return control;
  return (
    <FieldShell label={label} error={error} hint={hint} htmlFor={selectId}>
      {control}
    </FieldShell>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const areaId = id ?? autoId;
  const control = (
    <textarea
      ref={ref}
      id={areaId}
      className={cn(CONTROL_BASE, 'min-h-[96px] py-3', error ? 'border-danger' : 'border-line', className)}
      {...rest}
    />
  );
  if (!label) return control;
  return (
    <FieldShell label={label} error={error} hint={hint} htmlFor={areaId}>
      {control}
    </FieldShell>
  );
});
