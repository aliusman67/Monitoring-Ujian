'use client';

/**
 * Langkah 3 wizard — Pilih Soal (Figma 5:6903): pilih dari bank soal
 * (GET /api/questions), atur poin per soal, dan urutkan.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stripRichText } from '@/lib/richtext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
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
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [search, setSearch] = useState('');
  const [searchText, setSearchText] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Seluruh soal kelompok terpilih (untuk pilih-semua / kosongkan), dimuat
  // berpaginasi karena `perPage` server maksimal 100 dan quiz maksimal 200 soal.
  const [groupQuestions, setGroupQuestions] = useState<QuestionListItem[]>([]);
  const [groupTotal, setGroupTotal] = useState<number | null>(null);
  const [capWarning, setCapWarning] = useState<string | null>(null);
  const groupAbort = useRef<AbortController | null>(null);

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
          subjectId: !groupId && subjectId ? subjectId : undefined,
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
  }, [search, groupId, subjectId, groups]);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Array<{ id: number; name: string }>>('/api/subjects')
      .then(({ data }) => {
        if (!cancelled) setSubjects(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setSubjects([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Muat seluruh soal kelompok terpilih (loop paginasi, cap 20 halaman).
  useEffect(() => {
    groupAbort.current?.abort();
    setCapWarning(null);
    if (!groupId) {
      setGroupQuestions([]);
      setGroupTotal(null);
      return;
    }
    const controller = new AbortController();
    groupAbort.current = controller;
    let cancelled = false;
    (async () => {
      try {
        const collected: QuestionListItem[] = [];
        let total: number | null = null;
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 20 && collected.length < 200) {
          const result = await api.get<QuestionListItem[]>(
            '/api/questions',
            { groupId: Number(groupId), page, perPage: 100 },
            controller.signal,
          );
          collected.push(...(Array.isArray(result.data) ? result.data : []));
          total = result.meta?.total ?? total;
          totalPages = result.meta?.totalPages ?? 1;
          page += 1;
        }
        if (!cancelled) {
          setGroupQuestions(collected);
          setGroupTotal(total);
        }
      } catch {
        if (!cancelled) {
          setGroupQuestions([]);
          setGroupTotal(null);
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [groupId]);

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

  const visibleGroups = useMemo(() => {
    if (!subjectId) return groups;
    if (subjectId === 'none') return groups.filter((group) => !group.subjectId);
    return groups.filter((group) => group.subjectId === Number(subjectId));
  }, [groups, subjectId]);

  const allGroupSelected =
    groupQuestions.length > 0 && groupQuestions.every((q) => selectedIds.has(q.id));

  /** Centang seluruh soal kelompok terpilih (cap 200 soal per quiz). */
  function selectAllInGroup() {
    const additions = groupQuestions.filter((q) => !selectedIds.has(q.id));
    const room = Math.max(0, 200 - selected.length);
    const taken = additions.slice(0, room);
    if (taken.length < additions.length) {
      setCapWarning(
        `Maksimum 200 soal per quiz tercapai — ${additions.length - taken.length} soal kelompok ini tidak ditambahkan.`,
      );
    }
    if (taken.length === 0) return;
    setExtra((current) => {
      const next = new Map(current);
      for (const question of taken) next.set(question.id, question);
      return next;
    });
    patch({
      questions: [
        ...selected,
        ...taken.map((q) => ({ sourceQuestionId: q.id, points: q.points || 1 })),
      ],
    });
  }

  function clearGroupSelection() {
    const ids = new Set(groupQuestions.map((q) => q.id));
    patch({ questions: selected.filter((q) => !ids.has(q.sourceQuestionId)) });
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
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-field border border-line bg-surface-soft px-3 py-2.5"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary-strong">
                    {index + 1}
                  </span>
                  {/* basis-56 di <sm memaksa Poin+aksi turun ke baris kedua
                      alih-alih meremukkan input; sm+ kembali satu baris. */}
                  <div className="min-w-0 grow basis-56 sm:basis-0">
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
                  <label className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted sm:ml-0">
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
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_180px_220px]">
          <Input
            placeholder="Cari soal…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            trailing={<Icon name="search" size={18} />}
          />
          <Select
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setGroupId('');
            }}
          >
            <option value="">Semua mapel</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
            <option value="none">Tanpa mapel</option>
          </Select>
          <Select value={groupId} onChange={(event) => setGroupId(event.target.value)}>
            <option value="">Semua kelompok</option>
            {visibleGroups.map((group) => (
              <option key={group.id} value={group.id}>
                {subjectId === '' && group.subject ? `${group.subject.name} / ${group.title}` : group.title}
              </option>
            ))}
          </Select>
        </div>
        {groupId && groupTotal !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-field bg-surface-soft px-3 py-2">
            <span className="text-xs text-muted">
              Kelompok: {groups.find((group) => group.id === Number(groupId))?.title ?? ''} ·{' '}
              {groupTotal} soal
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={allGroupSelected ? clearGroupSelection : selectAllInGroup}
            >
              <Icon name="clipboard-check" size={15} />
              {allGroupSelected ? 'Kosongkan pilihan kelompok ini' : 'Pilih semua soal kelompok ini'}
            </Button>
          </div>
        ) : null}
        {capWarning ? <Callout tone="warning">{capWarning}</Callout> : null}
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
