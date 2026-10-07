'use client';

/** Langkah 1 wizard — Informasi Dasar (Figma 5:5373). */

import { Input, Textarea } from '@/components/ui/Field';
import { LIMITS } from '@/lib/form-limits';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepInfo({
  draft,
  patch,
  errors,
}: {
  draft: WizardDraft;
  patch: (next: Partial<WizardDraft>) => void;
  errors: Record<string, string>;
}) {
  return (
    <WizardPanel title="Informasi dasar quiz">
      <Input
        label="Judul Quiz *"
        value={draft.title}
        onChange={(event) => patch({ title: event.target.value })}
        error={errors.title}
        maxLength={LIMITS.quizTitle}
        placeholder="Contoh: UTS Matematika — Persamaan Kuadrat"
      />
      <Textarea
        label="Deskripsi *"
        value={draft.description}
        onChange={(event) => patch({ description: event.target.value })}
        error={errors.description}
        maxLength={LIMITS.description}
        className="min-h-[100px]"
        placeholder="Jelaskan cakupan dan instruksi quiz untuk siswa…"
      />
      <p className="text-xs text-muted">Judul dan deskripsi akan ditampilkan pada undangan siswa.</p>
    </WizardPanel>
  );
}
