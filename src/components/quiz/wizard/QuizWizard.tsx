'use client';

/**
 * Wizard buat/edit quiz (Figma 5:5373 → 5:9811): 6 langkah dengan stepper,
 * panel panduan + ringkasan, simpan draft (POST/PATCH /api/quizzes), bentrok
 * jadwal 409 ditangani inline, dan terbitkan (POST /api/quizzes/{id}/publish).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { durationMinutes } from '@/components/quiz/format';
import { ApiRequestError, api } from '@/lib/api-client';
import type { ClassOption, QuizDetail, QuizListItem, ScheduleConflict } from '../types';
import { Stepper } from '../Stepper';
import { WizardPanel } from './WizardPanel';
import { StepInfo } from './StepInfo';
import { StepSchedule } from './StepSchedule';
import { StepQuestions } from './StepQuestions';
import { StepParticipants } from './StepParticipants';
import { StepProtection } from './StepProtection';
import { StepReview } from './StepReview';
import {
  EMPTY_DRAFT,
  WIZARD_STEPS,
  conflictsFromError,
  draftFromDetail,
  draftToBody,
  type WizardDraft,
} from './draft';

const STEP_GUIDES: Record<number, string> = {
  0: 'Gunakan judul yang spesifik agar siswa mudah mengenali materi dan tujuan ujian.',
  1: 'Pastikan jadwal tidak bentrok dengan quiz kelas lain pada jam yang sama.',
  2: 'Pilih soal dari bank soal, lalu sesuaikan poin dan urutan penayangan.',
  3: 'Undang seluruh kelas atau tambahkan siswa tertentu secara individual.',
  4: 'Aktifkan pengacakan dan batas pelanggaran sesuai tingkat keamanan yang dibutuhkan.',
  5: 'Periksa seluruh ringkasan sebelum quiz diterbitkan dan menerima siswa.',
};

export interface QuizWizardProps {
  mode: 'new' | 'edit';
  quizId?: number;
}

export function QuizWizard({ mode, quizId }: QuizWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<WizardDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<ScheduleConflict[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(mode === 'edit' ? (quizId ?? null) : null);
  const [quizStatus, setQuizStatus] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(mode === 'edit');
  const [detailError, setDetailError] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [detailQuestions, setDetailQuestions] = useState<
    Array<{ id: number; content: string; type: string; points: number }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<ClassOption[]>('/api/classes', { page: 1, perPage: 100 });
        if (!cancelled) setClasses(Array.isArray(data) ? data : []);
      } catch {
        /* nama kelas hanya untuk ringkasan */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'edit' || quizId === undefined) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<QuizDetail>(`/api/quizzes/${quizId}`);
        if (cancelled) return;
        setDraft(draftFromDetail(data));
        setQuizStatus(data.status);
        setDetailQuestions(
          (data.questions ?? []).map((q) => ({
            id: q.sourceQuestionId,
            content: q.content,
            type: q.type,
            points: q.points,
          })),
        );
      } catch (error) {
        if (!cancelled) {
          setDetailError(
            error instanceof ApiRequestError ? error.body.message : 'Gagal memuat quiz.',
          );
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, quizId]);

  const patch = useCallback((next: Partial<WizardDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setErrors((current) => {
      const cleaned = { ...current };
      for (const key of Object.keys(next)) delete cleaned[key];
      return cleaned;
    });
  }, []);

  function validateStep(target: number): Record<string, string> {
    const next: Record<string, string> = {};
    if (target >= 0) {
      if (!draft.title.trim()) next.title = 'Judul wajib diisi.';
      if (!draft.description.trim()) next.description = 'Deskripsi wajib diisi.';
    }
    if (target >= 1) {
      if (!draft.startAt) next.startAt = 'Tentukan waktu mulai.';
      if (!draft.endAt) next.endAt = 'Tentukan waktu selesai.';
      if (draft.startAt && draft.endAt && new Date(draft.endAt) <= new Date(draft.startAt)) {
        next.endAt = 'Waktu selesai harus setelah waktu mulai.';
      }
    }
    if (target >= 2) {
      if (draft.questions.length === 0) {
        next.questions = 'Pilih minimal satu soal.';
      } else if (
        draft.questions.some((q) => !Number.isFinite(q.points) || q.points < 0.25 || q.points > 1000)
      ) {
        // Cermin quizQuestionPickSchema (min 0.25, max 1000). Tanpa ini, poin
        // yang dikosongkan guru (input number -> 0/NaN) baru ketahuan saat
        // server menolak dengan pesan generik "Data yang dikirim tidak valid".
        next.questions = 'Poin setiap soal harus antara 0,25 dan 1000.';
      }
    }
    if (target >= 3 && draft.classIds.length === 0 && draft.studentIds.length === 0) {
      next.targets = 'Pilih minimal satu kelas atau siswa.';
    }
    if (target >= 4) {
      const score = Number(draft.passingScore);
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        next.passingScore = 'Ambang lulus harus 0–100.';
      }
    }
    return next;
  }

  function goNext() {
    setFormError(null);
    const next = validateStep(step);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setStep((current) => Math.min(current + 1, WIZARD_STEPS.length - 1));
  }

  /** Lompat ke langkah pertama yang memiliki error validasi. */
  function focusFirstError(all: Record<string, string>) {
    if (all.title || all.description) setStep(0);
    else if (all.startAt || all.endAt) setStep(1);
    else if (all.questions) setStep(2);
    else if (all.targets) setStep(3);
    else if (all.passingScore) setStep(4);
  }

  function applySaveError(error: unknown): boolean {
    const conflictList = conflictsFromError(error);
    if (conflictList) {
      setConflicts(conflictList);
      setStep(1);
      setFormError(null);
      return true;
    }
    if (error instanceof ApiRequestError) {
      const fields = error.fieldErrors;
      const keys = Object.keys(fields);
      // Pesan server untuk VALIDATION_ERROR bersifat generik ("Data yang
      // dikirim tidak valid"); detail per-field ada di `details`. Tampilkan
      // pesan field pertama agar guru tahu apa yang harus diperbaiki —
      // kunci seperti `questions.0.points` tidak terpetakan ke input mana pun.
      setFormError(keys.length > 0 ? `${fields[keys[0]]}` : error.body.message);
      setErrors((current) => ({ ...current, ...fields }));
    } else {
      setFormError('Tidak dapat menghubungi server. Coba lagi.');
    }
    return false;
  }

  /** Simpan state wizard ke server; kembalikan id quiz (dibuat bila mode new). */
  const persist = useCallback(async (): Promise<number | null> => {
    const body = draftToBody(draft);
    if (savedId) {
      await api.patch(`/api/quizzes/${savedId}`, body);
      return savedId;
    }
    const { data } = await api.post<QuizListItem>('/api/quizzes', body);
    const createdId = typeof data?.id === 'number' ? data.id : null;
    if (createdId) setSavedId(createdId);
    return createdId;
  }, [draft, savedId]);

  async function saveDraft() {
    setFormError(null);
    setConflicts(null);
    // Server menolak draft yang tidak lengkap (jadwal kosong -> "Format
    // tanggal/waktu tidak valid", tanpa soal/target -> 422 generik). Validasi
    // penuh di klien dengan pesan per-field jauh sebelum request dikirim —
    // inilah sumber bug "Data yang dikirim tidak valid" saat membuat ujian.
    const all = validateStep(5);
    if (Object.keys(all).length > 0) {
      setErrors(all);
      focusFirstError(all);
      return;
    }
    setSaving(true);
    try {
      await persist();
      setSavedAt(new Date().toISOString());
      setQuizStatus((current) => current ?? 'draft');
    } catch (error) {
      applySaveError(error);
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    setFormError(null);
    setConflicts(null);
    const all = validateStep(5);
    if (Object.keys(all).length > 0) {
      setErrors(all);
      focusFirstError(all);
      return;
    }
    setPublishing(true);
    try {
      const id = await persist();
      if (!id) throw new Error('Quiz belum tersimpan.');
      await api.post(`/api/quizzes/${id}/publish`);
      router.push(`/quizzes/${id}/waiting-room`);
    } catch (error) {
      applySaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  const classNames = useMemo(
    () =>
      draft.classIds
        .map((id) => classes.find((option) => option.id === id)?.name)
        .filter((name): name is string => Boolean(name)),
    [draft.classIds, classes],
  );

  const mins = durationMinutes(draft.startAt, draft.endAt);
  const totalPoints = draft.questions.reduce((sum, q) => sum + (q.points || 0), 0);

  if (loadingDetail) {
    return <div className="p-8 text-sm text-muted">Memuat quiz…</div>;
  }
  if (detailError) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState
          title="Quiz tidak dapat dimuat"
          description={detailError}
          action={
            <Button variant="secondary" onClick={() => router.push('/quizzes')}>
              Kembali ke daftar
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title={mode === 'edit' ? 'Edit Quiz' : 'Buat Quiz Baru'}
        description={`Langkah ${step + 1} dari ${WIZARD_STEPS.length} · ${WIZARD_STEPS[step]}`}
        actions={
          quizStatus && quizStatus !== 'draft' ? (
            <QuizStatusBadge status={quizStatus} />
          ) : savedAt ? (
            <Badge tone="neutral">Draft tersimpan</Badge>
          ) : (
            <Badge tone="neutral">Belum diterbitkan</Badge>
          )
        }
      />

      <Stepper steps={[...WIZARD_STEPS]} current={step} onStepClick={setStep} />

      {formError ? (
        <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          {step === 0 ? <StepInfo draft={draft} patch={patch} errors={errors} /> : null}
          {step === 1 ? (
            <StepSchedule draft={draft} patch={patch} errors={errors} conflicts={conflicts} />
          ) : null}
          {step === 2 ? (
            <StepQuestions
              draft={draft}
              patch={patch}
              errors={errors}
              initialSelectedInfo={detailQuestions}
            />
          ) : null}
          {step === 3 ? <StepParticipants draft={draft} patch={patch} errors={errors} /> : null}
          {step === 4 ? <StepProtection draft={draft} patch={patch} errors={errors} /> : null}
          {step === 5 ? (
            <StepReview
              draft={draft}
              classNames={classNames}
              onPublish={publish}
              publishing={publishing}
              publishError={null}
            />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <WizardPanel title="Panduan langkah">
            <Icon name="lightbulb" size={28} />
            <p className="text-sm text-muted">{STEP_GUIDES[step]}</p>
          </WizardPanel>
          <WizardPanel title="Ringkasan quiz">
            <p className="text-[13px] font-semibold text-ink">{draft.title.trim() || 'Quiz tanpa judul'}</p>
            <p className="text-[13px] text-muted">
              {draft.questions.length} soal · total {totalPoints} poin
              {mins ? ` · ${mins} menit` : ''}
            </p>
            <p className="text-[13px] text-muted">
              {classNames.length
                ? `${classNames.join(', ')}`
                : 'Belum ada kelas'}
              {draft.studentIds.length ? ` · ${draft.studentIds.length} siswa individu` : ''}
            </p>
            <Badge tone="neutral">{savedAt ? 'Draft tersimpan' : 'Belum diterbitkan'}</Badge>
          </WizardPanel>
        </div>
      </div>

      {/* flex-wrap: tiga tombol (Batal + Simpan Draft + Selanjutnya) tidak
          muat sebaris di 360px; di layar sempit tombol kanan turun baris. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" onClick={() => router.push('/quizzes')}>
          Batal
        </Button>
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={saveDraft} loading={saving}>
            Simpan Draft
          </Button>
          {step < WIZARD_STEPS.length - 1 ? (
            <Button onClick={goNext}>
              <Icon name="arrow-right" size={17} />
              Selanjutnya
            </Button>
          ) : (
            <Button onClick={publish} loading={publishing}>
              Terbitkan
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
