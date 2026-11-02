'use client';

/**
 * Langkah 3 wizard — Pilih Soal (Figma 5:6903).
 *
 * Group-first: tab utama "Judul ujian" menampilkan daftar kelompok soal
 * (GET /api/question-groups); klik sebuah judul menarik SEMUA soal di dalamnya
 * ke quiz (cap 200), klik lagi saat semuanya terpilih mengeluarkannya, dan
 * chevron membuka checklist per-soal untuk pilihan detail. Tab "Cari soal"
 * memakai list bank datar untuk menambah soal satuan. Panel "Soal terpilih"
 * (urutan, poin, hapus) tidak berubah.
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

const MAX_QUIZ_QUESTIONS = 200;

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
  const [tab, setTab] = useState<'groups' | 'search'>('groups');
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState<string | null>(null);

  const [bank, setBank] = useState<QuestionListItem[]>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [search, setSearch] = useState('');
  const [searchText, setSearchText] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [bankLoading, setBankLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [capWarning, setCapWarning] = useState<string | null>(null);

  /** Cache soal per kelompok hasil loop paginasi (cap 200 soal/kelompok). */
  const groupCache = useRef<Map<number, QuestionListItem[]>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);
  const [busyGroups, setBusyGroups] = useState<Set<number>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<number>>(new Set());
  const [groupRowErrors, setGroupRowErrors] = useState<Record<number, string>>({});
  const fetchControllers = useRef<Set<AbortController>>(new Set());

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Daftar judul ujian: loop paginasi (perPage maks 100, maks 5 halaman = 500).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const collected: QuestionGroup[] = [];
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 5) {
          const result = await api.get<QuestionGroup[]>('/api/question-groups', {
            page,
            perPage: 100,
          });
          collected.push(...(Array.isArray(result.data) ? result.data : []));
          totalPages = result.meta?.totalPages ?? 1;
          page += 1;
        }
        if (!cancelled) {
          setGroups(collected);
          setGroupsError(null);
        }
      } catch {
        if (!cancelled) setGroupsError('Gagal memuat daftar judul ujian. Coba lagi.');
      } finally {
        if (!cancelled) setGroupsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Abort semua fetch kelompok yang belum selesai saat unmount.
  useEffect(() => {
    const controllers = fetchControllers.current;
    return () => {
      for (const controller of controllers) controller.abort();
    };
  }, []);

  // Bank soal untuk tab "Cari soal" (tanpa filter kelompok — sudah digantikan tab grup).
  const load = useCallback(async () => {
    setBankLoading(true);
    setLoadError(null);
    try {
      const questions = await api.get<QuestionListItem[]>('/api/questions', {
        page: 1,
        perPage: 50,
        search: search || undefined,
        subjectId: subjectId && subjectId !== 'none' ? subjectId : undefined,
      });
      setBank(Array.isArray(questions.data) ? questions.data : []);
    } catch {
      setBank([]);
      setLoadError('Gagal memuat bank soal. Coba lagi.');
    } finally {
      setBankLoading(false);
    }
  }, [search, subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  /** Ref sinkron — klik "semua" async tidak boleh kehilangan update (stale closure). */
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  function patchQuestions(next: WizardDraft['questions']) {
    selectedRef.current = next;
    patch({ questions: next });
  }

  /** Ambil (atau pakai cache) seluruh soal satu kelompok; loop maks 2 hal × 100, cap 200. */
  async function fetchGroupQuestions(id: number): Promise<QuestionListItem[]> {
    const cached = groupCache.current.get(id);
    if (cached) return cached;
    const controller = new AbortController();
    fetchControllers.current.add(controller);
    try {
      const collected: QuestionListItem[] = [];
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages && page <= 20 && collected.length < 200) {
        const result = await api.get<QuestionListItem[]>(
          '/api/questions',
          { groupId: id, page, perPage: 100 },
          controller.signal,
        );
        collected.push(...(Array.isArray(result.data) ? result.data : []));
        totalPages = result.meta?.totalPages ?? 1;
        page += 1;
      }
      groupCache.current.set(id, collected);
      setCacheVersion((version) => version + 1);
      return collected;
    } finally {
      fetchControllers.current.delete(controller);
    }
  }

  function resolveInfo(questionId: number): QuestionListItem | undefined {
    return (
      bankById.get(questionId) ??
      extra.get(questionId) ??
      [...groupCache.current.values()].find((list) => list.some((q) => q.id === questionId))?.find(
        (q) => q.id === questionId,
      )
    );
  }

  /** Berapa soal dari kelompok ini yang sudah terpilih (0 bila belum dimuat). */
  function selectedCountFromGroup(groupId: number): number {
    const cached = groupCache.current.get(groupId);
    if (cached) return cached.filter((q) => selectedIds.has(q.id)).length;
    // Soal dari extra (pernah disentuh) saja — kelompok belum di-fetch.
    return selected.filter((q) => resolveInfo(q.sourceQuestionId)?.group?.id === groupId).length;
  }

  async function addAllFromGroup(group: QuestionGroup) {
    if (busyGroups.has(group.id)) return;
    setBusyGroups((current) => new Set(current).add(group.id));
    setGroupRowErrors((current) => {
      const next = { ...current };
      delete next[group.id];
      return next;
    });
    try {
      const questions = await fetchGroupQuestions(group.id);
      const current = selectedRef.current;
      const ids = new Set(current.map((q) => q.sourceQuestionId));
      const additions = questions.filter((q) => !ids.has(q.id));
      const room = Math.max(0, MAX_QUIZ_QUESTIONS - current.length);
      const taken = additions.slice(0, room);
      setCapWarning(
        taken.length < additions.length
          ? `Maksimum ${MAX_QUIZ_QUESTIONS} soal per quiz tercapai — ${additions.length - taken.length} soal dari "${group.title}" tidak ditambahkan.`
          : null,
      );
      if (taken.length === 0) return;
      setExtra((map) => {
        const next = new Map(map);
        for (const question of taken) next.set(question.id, question);
        return next;
      });
      patchQuestions([
        ...current,
        ...taken.map((q) => ({ sourceQuestionId: q.id, points: q.points || 1 })),
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setGroupRowErrors((current) => ({
        ...current,
        [group.id]: 'Gagal memuat soal dari judul ujian ini. Coba lagi.',
      }));
    } finally {
      setBusyGroups((current) => {
        const next = new Set(current);
        next.delete(group.id);
        return next;
      });
    }
  }

  async function removeAllFromGroup(group: QuestionGroup) {
    if (busyGroups.has(group.id)) return;
    setBusyGroups((current) => new Set(current).add(group.id));
    try {
      const questions = await fetchGroupQuestions(group.id);
      const ids = new Set(questions.map((q) => q.id));
      patchQuestions(selectedRef.current.filter((q) => !ids.has(q.sourceQuestionId)));
      setCapWarning(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setGroupRowErrors((current) => ({
        ...current,
        [group.id]: 'Gagal memuat soal dari judul ujian ini. Coba lagi.',
      }));
    } finally {
      setBusyGroups((current) => {
        const next = new Set(current);
        next.delete(group.id);
        return next;
      });
    }
  }

  function toggleGroupRow(group: QuestionGroup) {
    const fetched = groupCache.current.get(group.id);
    const chosen = selectedCountFromGroup(group.id);
    const total = fetched ? fetched.length : (group.questionCount ?? 0);
    if (fetched && total > 0 && chosen >= total) {
      void removeAllFromGroup(group);
    } else {
      void addAllFromGroup(group);
    }
  }

  async function toggleExpand(groupId: number) {
    const opening = !expandedGroups.has(groupId);
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (opening) next.add(groupId);
      else next.delete(groupId);
      return next;
    });
    if (opening && !groupCache.current.has(groupId)) {
      setBusyGroups((current) => new Set(current).add(groupId));
      try {
        await fetchGroupQuestions(groupId);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setGroupRowErrors((current) => ({
            ...current,
            [groupId]: 'Gagal memuat soal dari judul ujian ini. Coba lagi.',
          }));
        }
      } finally {
        setBusyGroups((current) => {
          const next = new Set(current);
          next.delete(groupId);
          return next;
        });
      }
    }
  }

  function toggleQuestion(question: QuestionListItem) {
    setExtra((current) => {
      const next = new Map(current);
      next.set(question.id, question);
      return next;
    });
    const current = selectedRef.current;
    if (current.some((q) => q.sourceQuestionId === question.id)) {
      patchQuestions(current.filter((q) => q.sourceQuestionId !== question.id));
    } else {
      patchQuestions([
        ...current,
        { sourceQuestionId: question.id, points: question.points || 1 },
      ]);
    }
  }

  function setPoints(index: number, points: number) {
    patchQuestions(
      selected.map((q, i) =>
        // NaN (input terisi karakter tak valid) pertahankan poin lama; 0 dari
        // field yang dikosongkan dibiarkan tampak agar guru bisa mengetik ulang
        // — validateStep menolak 0 (< 0,25 minimum server) dengan pesan jelas
        // sebelum payload dikirim.
        i === index ? { ...q, points: Number.isFinite(points) ? Math.max(0, points) : q.points } : q,
      ),
    );
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = selected.slice();
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    patchQuestions(next);
  }

  function remove(index: number) {
    patchQuestions(selected.filter((_, i) => i !== index));
  }

  /** Grup pada tab daftar difilter mapel terpilih; 'none' = tanpa mapel. */
  const visibleGroups = useMemo(() => {
    if (!subjectId) return groups;
    if (subjectId === 'none') return groups.filter((group) => !group.subjectId);
    return groups.filter((group) => group.subjectId === Number(subjectId));
  }, [groups, subjectId]);

  const totalPoints = selected.reduce((sum, q) => sum + (q.points || 0), 0);
  const atCap = selected.length >= MAX_QUIZ_QUESTIONS;
  // cacheVersion dibaca agar render ulang saat isi cache berubah.
  void cacheVersion;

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
            Belum ada soal dipilih. Klik sebuah judul ujian di bawah untuk menarik seluruh
            soalnya, atau cari soal satuan — lalu atur poin dan urutkan.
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
                      min={0.25}
                      max={1000}
                      step={0.25}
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
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Cara pilih soal">
          {(
            [
              { key: 'groups', label: 'Judul ujian' },
              { key: 'search', label: 'Cari soal' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => setTab(item.key)}
              className={cn(
                'rounded-field px-4 py-2 text-[13px] font-semibold transition-colors',
                tab === item.key
                  ? 'bg-primary-soft text-primary-strong'
                  : 'border border-line bg-surface text-muted hover:bg-surface-soft',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {capWarning ? <Callout tone="warning">{capWarning}</Callout> : null}

        {tab === 'groups' ? (
          groupsLoading ? (
            <p className="py-6 text-center text-sm text-muted">Memuat judul ujian…</p>
          ) : groupsError ? (
            <EmptyState title="Judul ujian gagal dimuat" description={groupsError} />
          ) : visibleGroups.length === 0 ? (
            <EmptyState
              title="Belum ada judul ujian"
              description="Buat judul ujian beserta soalnya di Bank Soal terlebih dahulu."
            />
          ) : (
            <>
              <div className="max-w-[280px]">
                <Select
                  value={subjectId}
                  onChange={(event) => setSubjectId(event.target.value)}
                >
                  <option value="">Semua mapel</option>
                  {subjects.map((subject) => (
                    <option key={subject.id} value={subject.id}>
                      {subject.name}
                    </option>
                  ))}
                  <option value="none">Tanpa mapel</option>
                </Select>
              </div>
              <ul className="flex max-h-[460px] flex-col gap-2 overflow-y-auto pr-1">
                {visibleGroups.map((group) => {
                  const fetched = groupCache.current.get(group.id);
                  const chosen = selectedCountFromGroup(group.id);
                  const total = fetched ? fetched.length : (group.questionCount ?? 0);
                  const fullySelected = total > 0 && chosen >= total;
                  const busy = busyGroups.has(group.id);
                  const expanded = expandedGroups.has(group.id);
                  return (
                    <li key={group.id} className="flex flex-col gap-2">
                      <div
                        className={cn(
                          'flex items-stretch gap-1 rounded-field border transition-colors',
                          fullySelected
                            ? 'border-primary bg-primary-soft'
                            : 'border-line bg-surface hover:bg-surface-soft',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroupRow(group)}
                          disabled={busy || (atCap && !fullySelected)}
                          className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[6px] border text-[11px] font-bold',
                              fullySelected
                                ? 'border-primary bg-primary text-white'
                                : chosen > 0
                                  ? 'border-primary bg-surface text-primary-strong'
                                  : 'border-line-strong bg-surface',
                            )}
                          >
                            {busy ? '…' : fullySelected ? '✓' : chosen > 0 ? chosen : ''}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="block text-[13px] font-semibold text-ink">
                                {group.title}
                              </span>
                              {group.status === 'archived' ? (
                                <Badge tone="neutral">Arsip</Badge>
                              ) : null}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {group.subject ? `${group.subject.name} · ` : ''}
                              {group.questionCount ?? 0} soal
                              {chosen > 0 && !fullySelected ? ` · ${chosen} terpilih` : ''}
                              {fullySelected ? ' · semua terpilih' : ''}
                              {busy ? ' · memuat…' : ''}
                            </span>
                          </span>
                          <span className="mt-0.5 shrink-0 text-xs text-muted">
                            {busy
                              ? ''
                              : fullySelected
                                ? 'Keluarkan semua'
                                : chosen > 0
                                  ? 'Lengkapi semua'
                                  : 'Tambahkan semua'}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={expanded ? 'Tutup daftar soal' : 'Lihat daftar soal'}
                          title={expanded ? 'Tutup daftar soal' : 'Lihat daftar soal'}
                          onClick={() => void toggleExpand(group.id)}
                          className="flex w-10 shrink-0 items-center justify-center border-l border-line/60 text-muted hover:bg-surface-soft"
                        >
                          <span className={cn('text-xs transition-transform', expanded && 'rotate-180')}>
                            ▾
                          </span>
                        </button>
                      </div>
                      {groupRowErrors[group.id] ? (
                        <p className="pl-3 text-xs text-danger">{groupRowErrors[group.id]}</p>
                      ) : null}
                      {expanded ? (
                        <div className="ml-4 flex flex-col gap-2 border-l border-line pl-4">
                          {busy || !fetched ? (
                            <p className="py-2 text-xs text-muted">Memuat soal…</p>
                          ) : fetched.length === 0 ? (
                            <p className="py-2 text-xs text-muted">Judul ujian ini belum berisi soal.</p>
                          ) : (
                            fetched.map((question) => {
                              const checked = selectedIds.has(question.id);
                              return (
                                <button
                                  key={question.id}
                                  type="button"
                                  onClick={() => toggleQuestion(question)}
                                  className={cn(
                                    'flex w-full items-start gap-3 rounded-field border px-3 py-2 text-left transition-colors',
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
                                    <span className="block text-[13px] font-semibold text-ink">
                                      {stripRichText(question.content)}
                                    </span>
                                    <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                                      <Badge tone="neutral">
                                        {question.type === 'essay' ? 'Esai' : 'PG'}
                                      </Badge>
                                      <span>{question.points} poin</span>
                                    </span>
                                  </span>
                                </button>
                              );
                            })
                          )}
                          {fetched && (group.questionCount ?? 0) > fetched.length ? (
                            <p className="text-xs text-muted">
                              Hanya {fetched.length} soal pertama yang dapat dipilih dari
                              judul ujian besar (maks quiz {MAX_QUIZ_QUESTIONS} soal).
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
              <Input
                placeholder="Cari soal…"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                trailing={<Icon name="search" size={18} />}
              />
              <Select
                value={subjectId}
                onChange={(event) => setSubjectId(event.target.value)}
              >
                <option value="">Semua mapel</option>
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
                <option value="none">Tanpa mapel</option>
              </Select>
            </div>
            {loadError ? (
              <EmptyState title="Bank soal gagal dimuat" description={loadError} />
            ) : bankLoading ? (
              <p className="py-6 text-center text-sm text-muted">Memuat bank soal…</p>
            ) : bank.length === 0 ? (
              <EmptyState
                title="Belum ada soal"
                description="Tambahkan soal di Bank Soal terlebih dahulu."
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
                          <span className="block text-[13px] font-semibold text-ink">
                            {stripRichText(question.content)}
                          </span>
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
          </>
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
