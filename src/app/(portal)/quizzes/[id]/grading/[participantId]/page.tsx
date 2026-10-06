'use client';

/**
 * Lembar koreksi satu peserta (tanpa Figma — komposisi token):
 * GET /api/quizzes/{id}/grading/{participantId}. Jawaban PG tampil read-only;
 * jawaban esai punya input poin 0..points dan disimpan via
 * PATCH /api/quizzes/{id}/grading/answers/{answerId} (answerId string).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { GradingItem, GradingParticipantData } from '@/components/quiz/types';

interface ItemDraft {
  points: string;
  isCorrect: boolean;
}

export default function GradingParticipantPage() {
  const params = useParams<{ id: string; participantId: string }>();
  const router = useRouter();
  const quizId = Number(params?.id);
  const participantId = Number(params?.participantId);

  const [sheet, setSheet] = useState<GradingParticipantData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [itemError, setItemError] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<GradingParticipantData>(
        `/api/quizzes/${quizId}/grading/${participantId}`,
      );
      setSheet(data);
      setDrafts({});
      setSavedIds(new Set());
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat lembar koreksi.');
    } finally {
      setLoading(false);
    }
  }, [quizId, participantId]);

  useEffect(() => {
    if (Number.isFinite(quizId) && Number.isFinite(participantId)) void load();
  }, [quizId, participantId, load]);

  const items = sheet?.items ?? [];
  const essayItems = useMemo(() => items.filter((item) => item.type === 'essay'), [items]);
  const gradedCount = useMemo(
    () => essayItems.filter((item) => item.pointsAwarded !== null && item.pointsAwarded !== undefined).length,
    [essayItems],
  );

  function draftFor(item: GradingItem): ItemDraft {
    return (
      drafts[item.answerId] ?? {
        points: item.pointsAwarded !== null && item.pointsAwarded !== undefined ? String(item.pointsAwarded) : '',
        isCorrect: Boolean(item.isCorrect),
      }
    );
  }

  function isDirty(item: GradingItem): boolean {
    const draft = drafts[item.answerId];
    if (!draft) return false;
    const originalPoints =
      item.pointsAwarded !== null && item.pointsAwarded !== undefined ? String(item.pointsAwarded) : '';
    return draft.points !== originalPoints || draft.isCorrect !== Boolean(item.isCorrect);
  }

  async function saveItem(item: GradingItem) {
    const draft = draftFor(item);
    const points = Number(draft.points);
    if (draft.points === '' || !Number.isFinite(points) || points < 0 || points > item.points) {
      setItemError((current) => ({
        ...current,
        [item.answerId]: `Poin harus 0–${item.points}.`,
      }));
      return;
    }
    setItemError((current) => {
      const next = { ...current };
      delete next[item.answerId];
      return next;
    });
    setSavingId(item.answerId);
    try {
      await api.patch(`/api/quizzes/${quizId}/grading/answers/${item.answerId}`, {
        pointsAwarded: points,
        isCorrect: draft.isCorrect,
      });
      setSavedIds((current) => new Set(current).add(item.answerId));
      // segarkan nilai item tanpa reload penuh
      setSheet((current) =>
        current
          ? {
              ...current,
              items: current.items.map((row) =>
                row.answerId === item.answerId
                  ? { ...row, pointsAwarded: points, isCorrect: draft.isCorrect }
                  : row,
              ),
            }
          : current,
      );
    } catch (err) {
      setItemError((current) => ({
        ...current,
        [item.answerId]:
          err instanceof ApiRequestError ? err.body.message : 'Gagal menyimpan nilai.',
      }));
    } finally {
      setSavingId(null);
    }
  }

  if (!Number.isFinite(quizId) || !Number.isFinite(participantId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Data koreksi tidak ditemukan" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Koreksi Esai"
        description={
          sheet?.participant
            ? `${sheet.participant.user?.name ?? 'Peserta'}${
                sheet.participant.className ? ` · ${sheet.participant.className}` : ''
              }`
            : 'Memuat peserta…'
        }
        actions={
          <>
            {sheet ? (
              <Badge tone={gradedCount === essayItems.length && essayItems.length > 0 ? 'primary' : 'warning'}>
                {gradedCount}/{essayItems.length} esai dinilai
              </Badge>
            ) : null}
            <Button variant="secondary" onClick={() => router.push(`/quizzes/${quizId}/grading`)}>
              Kembali ke Antrean
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState
          title="Gagal memuat"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat lembar koreksi…
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="Tidak ada jawaban" description="Peserta belum mengumpulkan jawaban." />
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => {
            const draft = draftFor(item);
            const isEssay = item.type === 'essay';
            return (
              <Card key={item.answerId}>
                <CardHeader
                  title={`Soal ${item.position} · ${isEssay ? 'Esai' : 'Pilihan Ganda'}`}
                  description={item.content}
                  actions={<Badge tone="neutral">{item.points} poin</Badge>}
                />
                <div className="flex flex-col gap-3 p-5">
                  <div
                    className={cn(
                      'rounded-field border px-3 py-2 text-[13px]',
                      isEssay ? 'border-line bg-surface-soft text-ink' : 'border-line bg-surface text-ink',
                    )}
                  >
                    <p className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
                      Jawaban peserta
                    </p>
                    {isEssay ? (
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {item.answerText?.trim() || (
                          <span className="text-muted">(tidak dijawab)</span>
                        )}
                      </p>
                    ) : (
                      <p className="flex items-center gap-2">
                        <span className="font-semibold">
                          {item.selectedOptionLabel ?? '—'}
                        </span>
                        {item.isCorrect === true ? (
                          <Badge tone="primary">Benar</Badge>
                        ) : item.isCorrect === false ? (
                          <Badge tone="danger">Salah</Badge>
                        ) : null}
                      </p>
                    )}
                  </div>

                  {isEssay ? (
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-[13px] font-semibold text-ink">
                          Poin (0–{item.points})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={item.points}
                          value={draft.points}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [item.answerId]: { ...draft, points: event.target.value },
                            }))
                          }
                          className="h-11 w-28 rounded-field border border-line bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                        />
                      </label>
                      <label className="flex items-center gap-2 pb-3 text-[13px] text-ink">
                        <input
                          type="checkbox"
                          checked={draft.isCorrect}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [item.answerId]: { ...draft, isCorrect: event.target.checked },
                            }))
                          }
                          className="size-4 accent-primary"
                        />
                        Tandai jawaban benar
                      </label>
                      <div className="ml-auto flex items-center gap-2 pb-0.5">
                        {savedIds.has(item.answerId) && !isDirty(item) ? (
                          <span className="text-xs font-semibold text-primary-strong">Tersimpan</span>
                        ) : null}
                        <Button
                          size="sm"
                          onClick={() => saveItem(item)}
                          loading={savingId === item.answerId}
                          disabled={!isDirty(item)}
                        >
                          Simpan Nilai
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted">
                      Jawaban pilihan ganda dinilai otomatis
                      {item.pointsAwarded !== null && item.pointsAwarded !== undefined
                        ? ` · perolehan ${item.pointsAwarded} poin.`
                        : '.'}
                    </p>
                  )}

                  {itemError[item.answerId] ? (
                    <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">
                      {itemError[item.answerId]}
                    </p>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
