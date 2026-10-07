'use client';

/**
 * Langkah 5 wizard — Perlindungan (Figma 5:8530): batas pelanggaran,
 * pengacakan soal/opsi, ambang lulus, dan tampilan hasil ke siswa.
 */

import { Input } from '@/components/ui/Field';
import { LIMITS } from '@/lib/form-limits';
import { Toggle } from '@/components/quiz/Toggle';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepProtection({
  draft,
  patch,
  errors,
}: {
  draft: WizardDraft;
  patch: (next: Partial<WizardDraft>) => void;
  errors: Record<string, string>;
}) {
  return (
    <WizardPanel title="Perlindungan & penilaian">
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Maks. Pelanggaran"
          type="number"
          min={0}
          max={LIMITS.maxViolations}
          value={draft.maxViolations}
          onChange={(event) => patch({ maxViolations: event.target.value })}
          error={errors.maxViolations}
          hint="Siswa otomatis dihentikan bila melebihi batas. 0 = tanpa batas."
        />
        <Input
          label="Ambang Lulus"
          type="number"
          min={0}
          max={100}
          value={draft.passingScore}
          onChange={(event) => patch({ passingScore: event.target.value })}
          error={errors.passingScore}
          hint="Nilai minimum kelulusan (0–100)."
        />
      </div>
      <div className="flex flex-col gap-4 rounded-field border border-line bg-surface-soft p-4">
        <Toggle
          label="Acak urutan soal"
          description="Setiap siswa melihat urutan soal yang berbeda."
          checked={draft.randomizeQuestions}
          onChange={(next) => patch({ randomizeQuestions: next })}
        />
        <Toggle
          label="Acak urutan opsi jawaban"
          description="Opsi pilihan ganda diacak per siswa."
          checked={draft.randomizeAnswers}
          onChange={(next) => patch({ randomizeAnswers: next })}
        />
        <Toggle
          label="Tampilkan hasil ke siswa"
          description="Siswa dapat melihat nilai setelah quiz selesai."
          checked={draft.showResultToStudent}
          onChange={(next) => patch({ showResultToStudent: next })}
        />
      </div>
    </WizardPanel>
  );
}
