'use client';

/** Pratinjau soal (aksi "Lihat") dari GET /api/questions/{id}. */

import { useEffect, useState } from 'react';
import { RichText } from '@/components/ui/RichText';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ApiRequestError, api } from '@/lib/api-client';
import { optionLabel, QUESTION_TYPE_LABEL, type QuestionDetail, type QuestionType } from './types';

export function QuestionDetailModal({
  questionId,
  onClose,
}: {
  questionId: number | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<QuestionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (questionId === null) {
      setDetail(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data } = await api.get<QuestionDetail>(`/api/questions/${questionId}`);
        if (!cancelled) setDetail(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat soal.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [questionId]);

  const type = (detail?.type ?? 'multiple_choice') as QuestionType;

  return (
    <Modal open={questionId !== null} onClose={onClose} title="Detail Soal" size="md">
      {loading ? <p className="text-sm text-muted">Memuat…</p> : null}
      {error ? <p className="text-[13px] text-danger">{error}</p> : null}
      {detail ? (
        <div className="flex flex-col gap-4 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">{QUESTION_TYPE_LABEL[type] ?? detail.type}</Badge>
            <Badge tone="neutral">{detail.group?.title ?? '—'}</Badge>
            <span className="text-muted">Bobot {detail.points} poin</span>
          </div>
          <RichText text={detail.content} />
          {detail.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={detail.imageUrl}
              alt="Gambar soal"
              className="max-h-56 rounded-field border border-line object-contain"
            />
          ) : null}
          {type === 'multiple_choice' ? (
            <ul className="flex flex-col gap-2">
              {(detail.options ?? []).map((option, index) => (
                <li
                  key={option.id ?? index}
                  className={
                    option.isCorrect
                      ? 'flex items-baseline gap-2 rounded-field bg-primary-soft px-3 py-2 font-semibold text-primary-strong'
                      : 'flex items-baseline gap-2 rounded-field border border-line px-3 py-2 text-ink'
                  }
                >
                  <span className="font-semibold">{option.optionLabel || optionLabel(index)}</span>
                  <span>{option.optionText}</span>
                  {option.isCorrect ? <span className="ml-auto text-xs">Kunci</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {detail.explanation ? (
            <div className="rounded-field border border-line bg-surface-soft p-3">
              <p className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">Pembahasan</p>
              <p className="leading-relaxed text-ink">{detail.explanation}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
