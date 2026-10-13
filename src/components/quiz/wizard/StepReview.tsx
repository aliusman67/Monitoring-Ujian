'use client';

/**
 * Langkah 6 wizard — Tinjau & Terbitkan (Figma 5:9811): ringkasan seluruh
 * langkah + tombol terbitkan (POST /api/quizzes/{id}/publish).
 */

import { Button } from '@/components/ui/Button';
import { durationMinutes, formatDateTime } from '@/components/quiz/format';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepReview({
  draft,
  classNames,
  onPublish,
  publishing,
  publishError,
}: {
  draft: WizardDraft;
  classNames: string[];
  onPublish: () => void;
  publishing: boolean;
  publishError: string | null;
}) {
  const totalPoints = draft.questions.reduce((sum, q) => sum + (q.points || 0), 0);
  const mins = durationMinutes(draft.startAt, draft.endAt);

  return (
    <WizardPanel title="Tinjau ringkasan quiz">
      <dl className="flex flex-col divide-y divide-line">
        <SummaryRow term="Judul">
          <span className="font-semibold text-ink">{draft.title || '—'}</span>
        </SummaryRow>
        <SummaryRow term="Deskripsi">{draft.description?.trim() || '—'}</SummaryRow>
        <SummaryRow term="Jadwal">
          {draft.startAt && draft.endAt
            ? `${formatDateTime(draft.startAt)} – ${formatDateTime(draft.endAt)}${mins ? ` (${mins} menit)` : ''}`
            : 'Belum dijadwalkan'}
        </SummaryRow>
        <SummaryRow term="Soal">
          {draft.questions.length} soal · total {totalPoints} poin
        </SummaryRow>
        <SummaryRow term="Peserta">
          {classNames.length ? `Kelas: ${classNames.join(', ')}` : 'Belum ada kelas dipilih'}
          {draft.studentIds.length ? ` · ${draft.studentIds.length} siswa individu` : ''}
        </SummaryRow>
        <SummaryRow term="Agama peserta">
          {draft.agama
            ? `Hanya siswa beragama ${draft.agama}`
            : 'Semua agama'}
        </SummaryRow>
        <SummaryRow term="Perlindungan">
          Maks. {draft.maxViolations || 0} pelanggaran · ambang lulus {draft.passingScore || 0}
        </SummaryRow>
        <SummaryRow term="Pengacakan">
          {[
            draft.randomizeQuestions ? 'soal diacak' : null,
            draft.randomizeAnswers ? 'opsi diacak' : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'tanpa pengacakan'}
        </SummaryRow>
        <SummaryRow term="Hasil ke siswa">
          {draft.showResultToStudent ? 'Ditampilkan setelah selesai' : 'Disembunyikan'}
        </SummaryRow>
      </dl>

      {publishError ? (
        <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
          {publishError}
        </p>
      ) : null}

      <div className="flex flex-col gap-2.5 pt-2">
        <Button onClick={onPublish} loading={publishing} className="w-full">
          {publishing ? 'Menerbitkan…' : 'Terbitkan Quiz'}
        </Button>
        <p className="text-center text-xs text-muted">
          Setelah diterbitkan, quiz masuk ke jadwal dan tidak dapat diubah sepenuhnya.
        </p>
      </div>
    </WizardPanel>
  );
}

function SummaryRow({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[160px_minmax(0,1fr)]">
      <dt className="text-xs font-semibold tracking-wide text-muted uppercase">{term}</dt>
      <dd className="text-[13px] text-ink">{children}</dd>
    </div>
  );
}
