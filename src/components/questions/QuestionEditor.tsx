'use client';

/**
 * Editor soal (Figma 5:3685 Tambah Soal / 5:3799 Edit soal).
 * MC: opsi A–E dapat ditambah/hapus, tepat satu ditandai jawaban benar.
 * Esai: tanpa opsi, ada kolom pembahasan.
 * Bicara ke POST /api/questions & PUT /api/questions/{id} (WEB_CONTRACT).
 */

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  MAX_OPTIONS,
  MIN_OPTIONS,
  optionLabel,
  type QuestionGroup,
  type QuestionSaveBody,
  type QuestionType,
} from './types';

interface OptionState {
  text: string;
  isCorrect: boolean;
}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB sesuai petunjuk desain

export interface QuestionEditorProps {
  mode: 'create' | 'edit';
  questionId?: number;
  groups: QuestionGroup[];
  initialGroupId?: number;
  onSaved: () => void;
  onCancel: () => void;
}

export function QuestionEditor({
  mode,
  questionId,
  groups,
  initialGroupId,
  onSaved,
  onCancel,
}: QuestionEditorProps) {
  const [loadingDetail, setLoadingDetail] = useState(mode === 'edit');
  const [groupId, setGroupId] = useState<number>(initialGroupId ?? groups[0]?.id ?? 0);
  const [type, setType] = useState<QuestionType>('multiple_choice');
  const [content, setContent] = useState('');
  const [points, setPoints] = useState(4);
  const [explanation, setExplanation] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [options, setOptions] = useState<OptionState[]>([
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode !== 'edit' || questionId === undefined) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<import('./types').QuestionDetail>(`/api/questions/${questionId}`);
        if (cancelled) return;
        setType(data.type);
        setContent(data.content);
        setPoints(data.points ?? 1);
        setExplanation(data.explanation ?? '');
        setImageUrl(data.imageUrl ?? '');
        setGroupId(data.questionGroupId ?? data.group?.id ?? groupId);
        if (data.type === 'multiple_choice') {
          const opts = (data.options ?? []).map((option) => ({
            text: option.optionText,
            isCorrect: option.isCorrect,
          }));
          setOptions(opts.length >= MIN_OPTIONS ? opts : [
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
          ]);
        }
      } catch (error) {
        if (!cancelled) {
          setFormError(
            error instanceof ApiRequestError
              ? error.body.message
              : 'Gagal memuat soal. Coba lagi.',
          );
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, questionId]);

  const correctIndex = options.findIndex((option) => option.isCorrect);

  function updateOption(index: number, text: string) {
    setOptions((current) => current.map((option, i) => (i === index ? { ...option, text } : option)));
  }

  function markCorrect(index: number) {
    setOptions((current) => current.map((option, i) => ({ ...option, isCorrect: i === index })));
  }

  function addOption() {
    setOptions((current) =>
      current.length >= MAX_OPTIONS ? current : [...current, { text: '', isCorrect: false }],
    );
  }

  function removeOption(index: number) {
    setOptions((current) => {
      if (current.length <= MIN_OPTIONS) return current;
      const next = current.filter((_, i) => i !== index);
      if (current[index]?.isCorrect && !next.some((option) => option.isCorrect)) {
        next[0] = { ...next[0], isCorrect: true };
      }
      return next;
    });
  }

  function pickImage(event: React.ChangeEvent<HTMLInputElement>) {
    setImageNotice(null);
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g)$/.test(file.type)) {
      setImageNotice('Format harus PNG atau JPG.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageNotice('Ukuran gambar maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImageUrl(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!groupId) next.questionGroupId = 'Pilih kategori / mapel.';
    if (!content.trim()) next.content = 'Isi pertanyaan soal.';
    if (!Number.isFinite(points) || points < 1) next.points = 'Bobot poin minimal 1.';
    if (type === 'multiple_choice') {
      if (options.length < MIN_OPTIONS) next.options = 'Minimal dua opsi jawaban.';
      if (options.some((option) => !option.text.trim())) next.options = 'Semua opsi harus terisi.';
      if (options.filter((option) => option.isCorrect).length !== 1) {
        next.correct = 'Tandai tepat satu jawaban benar.';
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function save() {
    setFormError(null);
    if (!validate()) return;
    setSaving(true);
    const body: QuestionSaveBody = {
      questionGroupId: groupId,
      type,
      content: content.trim(),
      points,
      ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(type === 'multiple_choice'
        ? {
            options: options.map((option, index) => ({
              optionLabel: optionLabel(index),
              optionText: option.text.trim(),
              isCorrect: option.isCorrect,
            })),
          }
        : {}),
    };
    try {
      if (mode === 'edit' && questionId !== undefined) {
        await api.put(`/api/questions/${questionId}`, body);
      } else {
        await api.post('/api/questions', body);
      }
      onSaved();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.body.message);
        setErrors((current) => ({ ...current, ...error.fieldErrors }));
      } else {
        setFormError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (loadingDetail) {
    return <p className="py-12 text-center text-sm text-muted">Memuat soal…</p>;
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* Kolom kiri: isi soal */}
      <div className="flex min-w-0 flex-col gap-5">
        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pertanyaan</h2>
          <div
            aria-hidden
            className="flex items-center gap-5 bg-canvas px-2.5 py-2 text-sm text-ink"
          >
            <span className="font-semibold">B</span>
            <span className="italic">I</span>
            <span className="underline">U</span>
            <span className="text-muted">│&nbsp; Daftar &nbsp;·&nbsp; Rumus &nbsp;·&nbsp; Tautan</span>
          </div>
          <Textarea
            label={type === 'essay' ? 'Soal' : 'Pertanyaan'}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            error={errors.content}
            placeholder={
              type === 'essay'
                ? 'Tuliskan soal esai di sini…'
                : 'Contoh: Akar-akar persamaan x² − 5x + 6 = 0 adalah …'
            }
            className="min-h-[120px] text-base"
          />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={pickImage} />
          {imageUrl ? (
            <div className="flex items-center gap-3 rounded-field border border-line bg-surface-soft p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="Gambar soal" className="h-16 w-16 rounded-field border border-line object-contain" />
              <div className="flex flex-1 flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                  Ganti gambar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setImageUrl('')}>
                  Hapus gambar
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex h-[100px] w-full items-center justify-center gap-3 rounded-field border border-dashed border-line-strong bg-surface transition-colors hover:bg-surface-soft"
            >
              <Icon name="image-plus" size={20} />
              <span className="flex flex-col items-start text-left leading-normal">
                <span className="text-[13px] font-semibold text-ink">Tambahkan gambar (opsional)</span>
                <span className="text-xs text-muted">PNG atau JPG · Maks. 2 MB</span>
              </span>
            </button>
          )}
          {imageNotice ? <p className="text-xs text-danger">{imageNotice}</p> : null}
        </section>

        {type === 'multiple_choice' ? (
          <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-brand">Pilihan jawaban</h2>
              <Button
                size="sm"
                variant="secondary"
                onClick={addOption}
                disabled={options.length >= MAX_OPTIONS}
              >
                + Tambah Opsi
              </Button>
            </div>
            {errors.options ? <p className="text-xs text-danger">{errors.options}</p> : null}
            {errors.correct ? <p className="text-xs text-danger">{errors.correct}</p> : null}
            <div className="flex flex-col gap-3">
              {options.map((option, index) => (
                <div key={index} className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-ink">
                    Opsi {optionLabel(index)}
                  </span>
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        'flex min-h-[46px] flex-1 items-center gap-2 rounded-field border bg-surface px-3 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25',
                        errors.options ? 'border-danger' : 'border-line',
                      )}
                    >
                      <input
                        value={option.text}
                        onChange={(event) => updateOption(index, event.target.value)}
                        placeholder={`Isi teks opsi ${optionLabel(index)}`}
                        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
                      />
                    </div>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={option.isCorrect}
                      title="Tandai sebagai jawaban benar"
                      onClick={() => markCorrect(index)}
                      className={cn(
                        'flex h-[46px] shrink-0 items-center gap-1.5 rounded-field border px-3 text-[13px] font-semibold transition-colors',
                        option.isCorrect
                          ? 'border-primary bg-primary-soft text-primary-strong'
                          : 'border-line bg-surface text-muted hover:bg-surface-soft',
                      )}
                    >
                      <Icon name="circle-check" size={16} />
                      Benar
                    </button>
                    <button
                      type="button"
                      title={`Hapus opsi ${optionLabel(index)}`}
                      aria-label={`Hapus opsi ${optionLabel(index)}`}
                      onClick={() => removeOption(index)}
                      disabled={options.length <= MIN_OPTIONS}
                      className="flex size-[46px] shrink-0 items-center justify-center rounded-field border border-line bg-surface text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-6 shadow-panel">
            <h2 className="text-lg font-semibold text-brand">Jawaban esai</h2>
            <p className="text-[13px] text-muted">
              Soal esai tidak memiliki opsi pilihan ganda. Jawaban siswa dinilai manual pada
              halaman koreksi setelah quiz selesai.
            </p>
          </section>
        )}

        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pembahasan</h2>
          <Textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            placeholder="Penjelasan jawaban benar (opsional, tampil di hasil siswa bila diizinkan)…"
            error={errors.explanation}
          />
        </section>
      </div>

      {/* Kolom kanan: pengaturan & aksi */}
      <div className="flex min-w-0 flex-col gap-5">
        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pengaturan</h2>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-ink">Tipe Soal *</span>
            <div className="grid grid-cols-2 gap-2">
              {(['multiple_choice', 'essay'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setType(value)}
                  className={cn(
                    'h-11 rounded-field border text-sm font-semibold transition-colors',
                    type === value
                      ? 'border-primary bg-primary text-white'
                      : 'border-line-strong bg-surface text-ink hover:bg-surface-soft',
                  )}
                >
                  {value === 'multiple_choice' ? 'Pilihan Ganda' : 'Esai'}
                </button>
              ))}
            </div>
          </div>
          <Select
            label="Kategori / Mapel *"
            value={groupId || ''}
            onChange={(event) => setGroupId(Number(event.target.value))}
            error={errors.questionGroupId}
          >
            <option value="" disabled>
              Pilih kategori
            </option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.title}
              </option>
            ))}
          </Select>
          <Input
            label="Bobot Poin *"
            type="number"
            min={1}
            value={String(points)}
            onChange={(event) => setPoints(Number(event.target.value))}
            error={errors.points}
          />
          {type === 'multiple_choice' ? (
            <Select
              label="Jawaban Benar *"
              value={String(correctIndex)}
              onChange={(event) => markCorrect(Number(event.target.value))}
              error={errors.correct}
            >
              <option value="-1" disabled>
                Belum dipilih
              </option>
              {options.map((option, index) => (
                <option key={index} value={index}>
                  {optionLabel(index)}
                  {option.text.trim() ? ` — ${option.text.trim()}` : ''}
                </option>
              ))}
            </Select>
          ) : null}
        </section>

        {type === 'multiple_choice' && correctIndex >= 0 ? (
          <div className="flex items-start gap-3 rounded-field bg-primary-soft p-4">
            <Icon name="circle-check" size={20} />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-semibold text-primary-strong">
                Kunci jawaban: {optionLabel(correctIndex)}
              </p>
              <p className="text-[13px] text-ink">
                Setiap jawaban benar memperoleh {points} poin. Jawaban salah memperoleh 0 poin.
              </p>
            </div>
          </div>
        ) : null}

        {formError ? (
          <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <Button onClick={save} loading={saving} className="w-full">
            {mode === 'edit' ? 'Simpan Perubahan' : 'Simpan'}
          </Button>
          <Button variant="secondary" onClick={onCancel} className="w-full">
            Batal
          </Button>
        </div>
      </div>
    </div>
  );
}
