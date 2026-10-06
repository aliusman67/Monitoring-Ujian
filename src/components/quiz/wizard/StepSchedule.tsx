'use client';

/**
 * Langkah 2 wizard — Jadwal (Figma 5:6640). Bentrok jadwal dari respons 409
 * `details.conflicts` (desain 5:6771) dirender sebagai daftar peringatan inline.
 */

import { Icon } from '@/components/quiz/Icon';
import { durationMinutes, formatDateTime } from '@/components/quiz/format';
import { Input } from '@/components/ui/Field';
import type { ScheduleConflict } from '../types';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepSchedule({
  draft,
  patch,
  errors,
  conflicts,
}: {
  draft: WizardDraft;
  patch: (next: Partial<WizardDraft>) => void;
  errors: Record<string, string>;
  conflicts: ScheduleConflict[] | null;
}) {
  const mins = durationMinutes(draft.startAt, draft.endAt);

  return (
    <WizardPanel title="Jadwal pelaksanaan">
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Mulai *"
          type="datetime-local"
          value={draft.startAt}
          onChange={(event) => patch({ startAt: event.target.value })}
          error={errors.scheduledStartAt ?? errors.startAt}
        />
        <Input
          label="Selesai *"
          type="datetime-local"
          value={draft.endAt}
          onChange={(event) => patch({ endAt: event.target.value })}
          error={errors.scheduledEndAt ?? errors.endAt}
        />
      </div>
      <p className="text-xs text-muted">
        {mins
          ? `Durasi quiz: ${mins} menit. Siswa dapat bergabung sejak jam mulai hingga selesai.`
          : 'Tentukan waktu mulai dan selesai yang valid (selesai setelah mulai).'}
      </p>

      {conflicts && conflicts.length > 0 ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-field border border-warning/40 bg-warning-soft p-4"
        >
          <div className="flex items-start gap-3">
            <Icon name="triangle-alert" size={20} />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold text-warning">Jadwal bentrok dengan quiz lain</p>
              <p className="text-[13px] text-ink">
                Perbaiki waktu berikut agar tidak bertabrakan, lalu simpan/terbitkan lagi:
              </p>
            </div>
          </div>
          <ul className="flex flex-col gap-1.5">
            {conflicts.map((conflict) => (
              <li
                key={conflict.id}
                className="rounded-field border border-warning/30 bg-surface px-3 py-2 text-[13px] text-ink"
              >
                <span className="font-semibold">{conflict.title}</span>
                <span className="text-muted">
                  {' '}
                  · {formatDateTime(conflict.scheduledStartAt)} – {formatDateTime(conflict.scheduledEndAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </WizardPanel>
  );
}
