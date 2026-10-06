'use client';

/**
 * Antrean koreksi esai (tanpa Figma — komposisi token): daftar peserta dari
 * GET /api/quizzes/{id}/grading dengan progres penilaian per peserta.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge, ParticipantStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import type { GradingQueueItem } from '@/components/quiz/types';
import { ApiRequestError, api } from '@/lib/api-client';

export default function GradingQueuePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const quizId = Number(params?.id);

  const [rows, setRows] = useState<GradingQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<GradingQueueItem[]>(`/api/quizzes/${quizId}/grading`);
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat antrean koreksi.');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    if (Number.isFinite(quizId)) void load();
  }, [quizId, load]);

  const pendingTotal = useMemo(
    () => rows.reduce((sum, row) => sum + (row.pendingCount ?? 0), 0),
    [rows],
  );

  const columns: Array<Column<GradingQueueItem>> = [
    {
      key: 'participant',
      header: 'Peserta',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-ink">{row.userName}</p>
          <p className="text-xs text-muted">
            {row.className ?? '—'}
            {row.nis ? ` · NIS ${row.nis}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <ParticipantStatusBadge status={row.status} />,
    },
    {
      key: 'progress',
      header: 'Progres Koreksi',
      render: (row) => (
        <div className="flex min-w-[140px] flex-col gap-1">
          <span className="text-[13px] text-ink">
            {row.gradedCount}/{row.essayCount} esai
          </span>
          <span className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
            <span
              className="block h-full rounded-full bg-primary transition-all"
              style={{
                width: `${row.essayCount ? Math.round((row.gradedCount / row.essayCount) * 100) : 0}%`,
              }}
            />
          </span>
        </div>
      ),
    },
    {
      key: 'pending',
      header: 'Menunggu',
      className: 'w-24',
      render: (row) =>
        row.pendingCount > 0 ? (
          <Badge tone="warning">{row.pendingCount}</Badge>
        ) : (
          <Badge tone="primary">Selesai</Badge>
        ),
    },
    {
      key: 'score',
      header: 'Skor',
      className: 'w-20',
      render: (row) => <span className="font-semibold">{row.score ?? '—'}</span>,
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <Button
          size="sm"
          variant={row.pendingCount > 0 ? 'primary' : 'secondary'}
          onClick={() => router.push(`/quizzes/${quizId}/grading/${row.participantId}`)}
        >
          {row.pendingCount > 0 ? 'Nilai' : 'Lihat'}
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Koreksi Esai"
        description={
          pendingTotal > 0
            ? `${pendingTotal} jawaban esai menunggu penilaian.`
            : 'Semua jawaban esai telah dinilai.'
        }
        actions={
          <Button variant="secondary" onClick={() => router.push(`/quizzes/${quizId}/results`)}>
            Kembali ke Hasil
          </Button>
        }
      />
      {error ? (
        <EmptyState
          title="Gagal memuat antrean"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat antrean koreksi…
        </div>
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.participantId}
          empty={
            <EmptyState
              title="Tidak ada esai"
              description="Quiz ini tidak memiliki soal esai atau belum ada jawaban."
            />
          }
        />
      )}
    </div>
  );
}
