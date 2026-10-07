'use client';

/**
 * Langkah 3 wizard — Pilih Soal (Figma 5:6903): pilih dari bank soal
 * (GET /api/questions), atur poin per soal, dan urutkan.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { stripRichText } from '@/lib/richtext';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { QuestionGroup, QuestionListItem } from '@/components/questions/types';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepQuestions({
  draft,
  patch,
  errors,
  initialSelectedInfo,
}: {
  draft: WizardDraft;
  patch: (next: Partial<WizardDraft>) => void;
  errors: Record<string, string>;
  /** Info soal terpilih dari detail quiz (mode edit) agar judul tampil walau tak ada di halaman bank. */
  initialSelectedInfo?: Array<{ id: number; content: string; type: string; points: number }>;
}) {
  const [bank, setBank] = useState<QuestionListItem[]>([]);
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [search, setSearch] = useState('');
  const [searchText, setSearchText] = useState('');
  const [groupId, setGroupId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [questions, questionGroups] = await Promise.all([
        api.get<QuestionListItem[]>('/api/questions', {
          page: 1,
          perPage: 50,
          search: search || undefined,
          groupId: groupId || undefined,
        }),
        groups.length
          ? Promise.resolve({ data: groups })
          : api.get<QuestionGroup[]>('/api/question-groups', { page: 1, perPage: 100 }),
      ]);
      setBank(Array.isArray(questions.data) ? questions.data : []);
      setGroups(Array.isArray(questionGroups.data) ? questionGroups.data : []);
    } catch {
      setBank([]);
      setLoadError('Gagal memuat bank soal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }, [search, groupId, groups]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, groupId]);

  const bankById = useMemo(() => {
    const map = new Map<number, QuestionListItem>();
    for (const q of bank) map.set(q.id, q);
    return map;
  }, [bank]);

  /** Soal terpilih yang tidak (belum) tampil di halaman bank tetap shown via cache. */
  const [extra, setExtra] = useState<Map<number, QuestionListItem>>(new Map());

  useEffect(() => {
    if (!initialSelectedInfo?.length) return;
    setExtra((current) => {
      const next = new Map(current);
      for (const info of initialSelectedInfo) {
        if (!next.has(info.id)) {
          next.set(info.id, {
            id: info.id,
            content: info.content,
            type: info.type as QuestionListItem['type'],
            points: info.points,
            group: { id: 0, title: '' },
          });
        }
      }
      return next;
    });
  }, [initialSelectedInfo]);
  const selected = draft.questions;
  const selectedIds = useMemo(() => new Set(selected.map((q) => q.sourceQuestionId)), [selected]);

  function toggleQuestion(question: QuestionListItem) {
    setExtra((current) => {
      const next = new Map(current);
      next.set(question.id, question);
      return next;
    });
    if (selectedIds.has(question.id)) {
      patch({ questions: selected.filter((q) => q.sourceQuestionId !== question.id) });
    } else {
      patch({ questions: [...selected, { sourceQuestionId: question.id, points: question.points || 1 }] });
    }
  }

  function setPoints(index: number, points: number) {
    patch({
      questions: selected.map((q, i) => (i === index ? { ...q, points: Math.max(0, points) } : q)),
    });
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = selected.slice();
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    patch({ questions: next });
  }

  function remove(index: number) {
    patch({ questions: selected.filter((_, i) => i !== index) });
  }

  const totalPoints = selected.reduce((sum, q) => sum + (q.points || 0), 0);

  return (
    <div className="flex flex-col gap-5">
      <WizardPanel
        title={`Soal terpilih (${selected.length})`}
        actions={
          <span className="text-xs text-muted">
            Total {totalPoints} poin
          </span>
        }
      >
        {errors.questions ? <p className="text-xs text-danger">{errors.questions}</p> : null}
        {selected.length === 0 ? (
          <p className="text-[13px] text-muted">
            Belum ada soal dipilih. Centang soal dari bank di bawah, atur poin, dan urutkan.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {selected.map((q, index) => {
              const info = bankById.get(q.sourceQuestionId) ?? extra.get(q.sourceQuestionId);
              return (
                <li
                  key={q.sourceQuestionId}
                  className="flex items-center gap-3 rounded-field border border-line bg-surface-soft px-3 py-2.5"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary-strong">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {info ? stripRichText(info.content) : `Soal #${q.sourceQuestionId}`}
                    </p>
                    {info ? (
                      <p className="text-xs text-muted">
                        {info.group?.title ?? '—'}
                        {info.type === 'essay' ? ' · Esai' : ''}
                      </p>
                    ) : null}
                  </div>
                  <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                    Poin
                    <input
                      type="number"
                      min={0}
                      value={String(q.points)}
                      onChange={(event) => setPoints(index, Number(event.target.value))}
                      className="h-9 w-16 rounded-field border border-line bg-surface px-2 text-[13px] text-ink focus:border-primary focus:outline-none"
                    />
                  </label>
                  <div className="flex shrink-0 items-center gap-1">
                    <IconButton label="Naikkan urutan" onClick={() => move(index, -1)} disabled={index === 0}>
                      ↑
                    </IconButton>
                    <IconButton
                      label="Turunkan urutan"
                      onClick={() => move(index, 1)}
                      disabled={index === selected.length - 1}
                    >
                      ↓
                    </IconButton>
                    <IconButton label="Hapus dari quiz" onClick={() => remove(index)} danger>
                      <Icon name="x" size={14} />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </WizardPanel>

      <WizardPanel title="Bank soal">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <Input
            placeholder="Cari soal…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            trailing={<Icon name="search" size={18} />}
          />
          <Select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
            <option value="">Semua kategori</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.title}
              </option>
            ))}
          </Select>
        </div>
        {loadError ? (
          <EmptyState title="Bank soal gagal dimuat" description={loadError} />
        ) : loading ? (
          <p className="py-6 text-center text-sm text-muted">Memuat bank soal…</p>
        ) : bank.length === 0 ? (
          <EmptyState
            title="Belum ada soal"
            description="Tambahkan soal di Manajemen Soal terlebih dahulu."
          />
        ) : (
          <ul className="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
            {bank.map((question) => {
              const checked = selectedIds.has(question.id);
              return (
                <li key={question.id}>
                  <button
                    type="button"
                    onClick={() => toggleQuestion(question)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-field border px-3 py-2.5 text-left transition-colors',
                      checked
                        ? 'border-primary bg-primary-soft'
                        : 'border-line bg-surface hover:bg-surface-soft',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[6px] border text-[11px] font-bold',
                        checked ? 'border-primary bg-primary text-white' : 'border-line-strong bg-surface',
                      )}
                    >
                      {checked ? '✓' : ''}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink">{stripRichText(question.content)}</span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                        <span>{question.group?.title ?? '—'}</span>
                        <Badge tone="neutral">{question.type === 'essay' ? 'Esai' : 'PG'}</Badge>
                        <span>{question.points} poin</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </WizardPanel>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex size-8 items-center justify-center rounded-field border border-line bg-surface text-sm font-semibold text-muted transition-colors',
        'hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-40',
        danger && 'hover:border-danger/40 hover:bg-danger-soft hover:text-danger',
      )}
    >
      {children}
    </button>
  );
}
