'use client';

/** Hasil ujian siswa: skor + pembahasan bila diizinkan guru. */

import { useEffect, useState } from 'react';
import { RichText } from '@/components/ui/RichText';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Badge, ParticipantStatusBadge } from '@/components/ui/Badge';
import { ApiRequestError, api } from '@/lib/api-client';

interface ResultItem {
  position: number;
  type: string;
  content: string;
  /** Gambar soal (upload guru ≤500 KB); sinkron dengan kontrak aplikasi mobile. */
  imageUrl?: string | null;
  points: number;
  selectedOptionLabel: string | null;
  answerText: string | null;
  isCorrect: boolean | null;
  pointsAwarded: number | null;
  review: {
    explanation: string | null;
    options: Array<{ optionLabel: string; optionText: string; isCorrect: boolean; imageUrl?: string | null }>;
  } | null;
}

interface ResultPayload {
  participant: {
    id: number;
    status: string;
    score: number | null;
    isPassed: boolean | null;
    submittedAt: string | null;
    violationCount: number;
    kickReason: string | null;
  };
  quiz: { id: number; title: string; status: string; passingScore: number; showResultToStudent: boolean };
  canReview: boolean;
  items: ResultItem[];
}

export default function StudentResultPage() {
  const params = useParams<{ participantId: string }>();
  const participantId = Number(params.participantId);
  const [data, setData] = useState<ResultPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ResultPayload>(`/api/student/participants/${participantId}/result`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat hasil'));
  }, [participantId]);

  if (error) return <Card className="p-6 text-[13px] text-danger">{error}</Card>;
  if (!data) return <Card className="p-6 text-[13px] text-muted">Memuat…</Card>;

  const showScore = data.quiz.showResultToStudent;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-brand">{data.quiz.title}</h1>
        <p className="text-[13px] text-muted">Hasil pengerjaan ujian Anda.</p>
      </div>

      <Card className="flex flex-wrap items-center gap-6 p-6">
        <div>
          <p className="text-xs font-semibold text-muted">NILAI</p>
          <p className="text-3xl font-semibold text-brand">
            {showScore ? (data.participant.score ?? '—') : 'Disembunyikan'}
          </p>
        </div>
        {showScore && data.participant.isPassed !== null ? (
          <Badge tone={data.participant.isPassed ? 'primary' : 'danger'}>
            {data.participant.isPassed ? 'Lulus' : `Belum lulus (KKM ${data.quiz.passingScore})`}
          </Badge>
        ) : null}
        <ParticipantStatusBadge status={data.participant.status} />
        <div className="text-[13px] text-muted">Pelanggaran tercatat: {data.participant.violationCount}</div>
        {data.participant.kickReason ? (
          <div className="text-[13px] text-danger">{data.participant.kickReason}</div>
        ) : null}
        <Link href="/u" className="ml-auto text-[13px] font-semibold text-primary hover:underline">
          Kembali ke daftar ujian
        </Link>
      </Card>

      {data.canReview ? (
        <div className="flex flex-col gap-3">
          {data.items.map((item) => (
            <Card key={item.position} className="flex flex-col gap-3 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">
                  SOAL {item.position} · {item.type === 'essay' ? 'Esai' : 'Pilihan ganda'}
                </span>
                <Badge tone={item.isCorrect === null ? 'warning' : item.isCorrect ? 'primary' : 'danger'}>
                  {item.isCorrect === null
                    ? 'Menunggu penilaian'
                    : item.isCorrect
                      ? `Benar (+${item.pointsAwarded})`
                      : `Salah (+${item.pointsAwarded ?? 0})`}
                </Badge>
              </div>
              <RichText text={item.content} />
              {item.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.imageUrl}
                  alt={`Gambar soal ${item.position}`}
                  loading="lazy"
                  className="max-h-80 w-full rounded-field border border-line bg-surface-soft object-contain"
                />
              ) : null}
              {item.type === 'multiple_choice' ? (
                <div className="flex flex-col gap-1.5">
                  {item.review?.options.map((option) => (
                    <div
                      key={option.optionLabel}
                      className={
                        option.isCorrect
                          ? 'rounded-field bg-primary-soft px-3 py-1.5 text-[13px] text-primary-strong'
                          : option.optionLabel === item.selectedOptionLabel
                            ? 'rounded-field bg-danger-soft px-3 py-1.5 text-[13px] text-danger'
                            : 'px-3 py-1.5 text-[13px] text-muted'
                      }
                    >
                      <strong className="mr-1">{option.optionLabel}.</strong>
                      {option.optionText}
                      {option.optionLabel === item.selectedOptionLabel ? ' (jawaban Anda)' : ''}
                      {option.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={option.imageUrl}
                          alt={`Gambar opsi ${option.optionLabel}`}
                          loading="lazy"
                          className="mt-1.5 max-h-40 rounded-field border border-line bg-surface-soft object-contain"
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-field bg-surface-soft px-3 py-2 text-[13px] text-ink">
                  {item.answerText || '(tidak dijawab)'}
                </p>
              )}
              {item.review?.explanation ? (
                <p className="text-[13px] text-muted">
                  <strong className="text-ink">Pembahasan:</strong> {item.review.explanation}
                </p>
              ) : null}
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-5 text-[13px] text-muted">
          Pembahasan akan dibuka setelah ujian selesai dan diizinkan oleh pengawas.
        </Card>
      )}
    </div>
  );
}
