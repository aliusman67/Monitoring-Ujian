'use client';

/**
 * Stepper wizard quiz (Figma 5:5422): lingkaran nomor 32px — aktif hijau
 * penuh, tidak aktif canvas — dengan label 12px di bawahnya.
 */

import { cn } from '@/lib/cn';

export interface StepperProps {
  steps: string[];
  current: number;
  onStepClick?: (index: number) => void;
}

export function Stepper({ steps, current, onStepClick }: StepperProps) {
  return (
    <nav
      aria-label="Langkah pembuatan quiz"
      className="grid gap-3 rounded-card border border-line bg-surface p-5 shadow-panel sm:grid-cols-6"
    >
      {steps.map((label, index) => {
        const active = index === current;
        const done = index < current;
        const button = (
          <span className="flex flex-col items-center gap-2.5 text-center">
            <span
              className={cn(
                'flex size-8 items-center justify-center rounded-full text-sm font-semibold transition-colors',
                active
                  ? 'bg-primary text-white'
                  : done
                    ? 'bg-primary-soft text-primary-strong'
                    : 'bg-canvas text-muted',
              )}
            >
              {index + 1}
            </span>
            <span
              className={cn(
                'text-xs leading-tight font-semibold whitespace-normal',
                active ? 'text-primary-strong' : 'text-muted',
              )}
            >
              {label}
            </span>
          </span>
        );
        return onStepClick ? (
          <button
            key={label}
            type="button"
            aria-current={active ? 'step' : undefined}
            onClick={() => onStepClick(index)}
            className="rounded-field px-1 py-1 hover:bg-surface-soft"
          >
            {button}
          </button>
        ) : (
          <div key={label} aria-current={active ? 'step' : undefined}>
            {button}
          </div>
        );
      })}
    </nav>
  );
}
