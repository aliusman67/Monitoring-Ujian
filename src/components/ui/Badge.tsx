import { cn } from '@/lib/cn';

/**
 * Badge status. Nilai mengikuti enum lowercase skema baru; label Bahasa
 * Indonesia untuk tampilan portal.
 */

type Tone = 'primary' | 'info' | 'warning' | 'danger' | 'neutral';

const TONES: Record<Tone, string> = {
  primary: 'bg-primary-soft text-primary-strong',
  info: 'bg-info-soft text-info',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-soft text-muted border border-line',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export const PARTICIPANT_STATUS_LABEL: Record<string, string> = {
  invited: 'Diundang',
  joined: 'Bergabung',
  in_progress: 'Mengerjakan',
  submitted: 'Terkumpul',
  timed_out: 'Waktu habis',
  kicked: 'Dikeluarkan',
  terminated: 'Dihentikan',
  absent: 'Tidak hadir',
};

export const PARTICIPANT_STATUS_TONE: Record<string, Tone> = {
  invited: 'neutral',
  joined: 'info',
  in_progress: 'warning',
  submitted: 'primary',
  timed_out: 'warning',
  kicked: 'danger',
  terminated: 'danger',
  absent: 'neutral',
};

export const QUIZ_STATUS_LABEL: Record<string, string> = {
  draft: 'Draf',
  scheduled: 'Terjadwal',
  ongoing: 'Berlangsung',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

export const QUIZ_STATUS_TONE: Record<string, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  ongoing: 'warning',
  completed: 'primary',
  cancelled: 'danger',
};

export function ParticipantStatusBadge({ status }: { status: string }) {
  return <Badge tone={PARTICIPANT_STATUS_TONE[status] ?? 'neutral'}>{PARTICIPANT_STATUS_LABEL[status] ?? status}</Badge>;
}

export function QuizStatusBadge({ status }: { status: string }) {
  return <Badge tone={QUIZ_STATUS_TONE[status] ?? 'neutral'}>{QUIZ_STATUS_LABEL[status] ?? status}</Badge>;
}
