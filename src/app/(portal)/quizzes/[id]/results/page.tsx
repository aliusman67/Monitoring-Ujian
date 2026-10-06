'use client';

/**
 * Hasil Quiz (Figma 5:11331): kartu statistik (rata-rata, tertinggi, terendah,
 * lulus), leaderboard peserta dengan badge kelulusan, tombol ekspor xlsx/csv
 * (GET /api/quizzes/{id}/export), dan tautan koreksi esai bila ada.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Badge, ParticipantStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/quiz/PageHeader';
import { formatDateTime } from '@/components/quiz/format';
import type { ResultsData, ResultParticipant } from '@/components/quiz/types';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export default function ResultsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const quizId = Number(params?.id);

  const [data, setData] = useState<ResultsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [includeViolations, setIncludeViolations] = useState(true);
  const [includeAnswers, setIncludeAnswers] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<ResultsData>(`/api/quizzes/${quizId}/results`);
      setData(result.data);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat hasil quiz.');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    if (Number.isFinite(quizId)) void load();
  }, [quizId, load]);

  const ranked = useMemo(() => {
    const list = [...(data?.participants ?? [])];
    list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return list;
  }, [data]);

  const essayPending = useMemo(
    () => ranked.some((p) => Number(p.essayPending ?? 0) > 0 || p.essayPending === true),
    [ranked],
  );

  async function runExport(format: 'xlsx' | 'csv') {
    setExporting(format);
    setExportError(null);
    try {
      const blob = await apiDownload(`/api/quizzes/${quizId}/export`, {
        format,
        includeViolations: includeViolations ? 'true' : undefined,
        includeAnswers: includeAnswers ? 'true' : undefined,
      });
      const title = (data?.quiz?.title ?? 'quiz').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      saveBlob(blob, `hasil-${title || quizId}.${format}`);
      setExportOpen(false);
    } catch (err) {
      setExportError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengekspor hasil.');
    } finally {
      setExporting(null);
    }
  }

  if (!Number.isFinite(quizId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Quiz tidak ditemukan" />
      </div>
    );
  }

  const stats = data?.stats;

  const columns: Array<Column<ResultParticipant>> = [
    {
      key: 'rank',
      header: '#',
      className: 'w-12',
      render: (row) => {
        const rank = ranked.indexOf(row) + 1;
        return (
          <span
            className={cn(
              'font-semibold',
              rank <= 3 ? 'text-primary-strong' : 'text-muted',
            )}
          >
            {rank}
          </span>
        );
      },
    },
    {
      key: 'participant',
      header: 'Peserta',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-ink">{row.user?.name ?? '—'}</p>
          <p className="text-xs text-muted">
            {row.className ?? '—'}
            {row.user?.nis ? ` · NIS ${row.user.nis}` : ''}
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
      key: 'score',
      header: 'Skor',
      className: 'w-20',
      render: (row) => <span className="font-semibold">{row.score ?? '—'}</span>,
    },
    {
      key: 'passed',
      header: 'Kelulusan',
      render: (row) =>
        row.isPassed === null || row.isPassed === undefined ? (
          <span className="text-muted">—</span>
        ) : (
          <Badge tone={row.isPassed ? 'primary' : 'danger'}>{row.isPassed ? 'Lulus' : 'Tidak Lulus'}</Badge>
        ),
    },
    {
      key: 'violations',
      header: 'Pelanggaran',
      className: 'w-24',
      render: (row) => <span>{row.violationCount ?? 0}</span>,
    },
    {
      key: 'submitted',
      header: 'Dikumpulkan',
      render: (row) => (
        <span className={row.submittedAt ? '' : 'text-muted'}>
          {row.submittedAt ? formatDateTime(row.submittedAt) : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Hasil Quiz"
        description={data?.quiz?.title ?? 'Memuat…'}
        actions={
          <>
            {essayPending ? (
              <Link href={`/quizzes/${quizId}/grading`}>
                <Button variant="secondary">Koreksi Esai</Button>
              </Link>
            ) : null}
            <Button variant="secondary" onClick={() => setExportOpen(true)}>
              Ekspor
            </Button>
            <Button variant="secondary" onClick={() => router.push('/quizzes')}>
              Kembali
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState
          title="Gagal memuat hasil"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading && !data ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat hasil…
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Rata-rata" value={stats?.average ?? '—'} />
            <StatCard label="Tertinggi" value={stats?.highest ?? '—'} />
            <StatCard label="Terendah" value={stats?.lowest ?? '—'} />
            <StatCard
              label="Lulus"
              value={`${stats?.passedCount ?? 0}/${stats?.participantCount ?? 0}`}
            />
          </div>

          <DataTable
            columns={columns}
            rows={ranked}
            rowKey={(row) => row.id}
            empty={
              <EmptyState
                title="Belum ada hasil"
                description="Hasil akan muncul setelah peserta mengumpulkan jawaban."
              />
            }
          />
        </>
      )}

      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Ekspor Hasil"
        description="Unduh hasil quiz sebagai berkas Excel atau CSV."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setExportOpen(false)}>
              Tutup
            </Button>
            <Button onClick={() => void runExport('xlsx')} loading={exporting === 'xlsx'}>
              Unduh .xlsx
            </Button>
            <Button variant="secondary" onClick={() => void runExport('csv')} loading={exporting === 'csv'}>
              Unduh .csv
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-[13px]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeViolations}
              onChange={(event) => setIncludeViolations(event.target.checked)}
              className="size-4 accent-primary"
            />
            Sertakan data pelanggaran
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeAnswers}
              onChange={(event) => setIncludeAnswers(event.target.checked)}
              className="size-4 accent-primary"
            />
            Sertakan jawaban peserta
          </label>
          {exportError ? (
            <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">{exportError}</p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-card border border-line bg-surface p-5 shadow-panel">
      <p className="text-2xl font-semibold text-brand">{value}</p>
      <p className="mt-1 text-[13px] text-muted">{label}</p>
    </div>
  );
}
