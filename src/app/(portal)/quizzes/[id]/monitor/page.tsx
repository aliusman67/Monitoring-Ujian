'use client';

/**
 * Monitoring quiz berlangsung (Figma 5:10939): tabel live (peserta, status,
 * pelanggaran, pelanggaran terakhir, skor) via useMonitorStream (SSE +
 * fallback polling), drawer detail peserta, aksi keluarkan (5:11124), dan
 * hentikan quiz (POST /api/quizzes/{id}/end).
 */

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge, ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/quiz/PageHeader';
import { ParticipantDrawer } from '@/components/quiz/ParticipantDrawer';
import { formatDateTime } from '@/components/quiz/format';
import { useMonitorStream } from '@/components/quiz/use-monitor-stream';
import type { MonitorParticipant } from '@/components/quiz/types';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export default function MonitorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const quizId = Number(params?.id);
  const { data, loading, error, mode, refresh } = useMonitorStream(
    Number.isFinite(quizId) ? quizId : null,
  );
  const [selected, setSelected] = useState<MonitorParticipant | null>(null);
  const [endOpen, setEndOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  const participants = data?.participants ?? [];
  const quiz = data?.quiz;

  const progress = useMemo(() => {
    const total = participants.length;
    const done = participants.filter((p) =>
      ['submitted', 'timed_out', 'kicked', 'terminated'].includes(p.status),
    ).length;
    return { total, done };
  }, [participants]);

  async function endQuiz() {
    setEnding(true);
    setEndError(null);
    try {
      await api.post(`/api/quizzes/${quizId}/end`);
      setEndOpen(false);
      router.push(`/quizzes/${quizId}/results`);
    } catch (err) {
      setEndError(err instanceof Error ? err.message : 'Gagal menghentikan quiz.');
    } finally {
      setEnding(false);
    }
  }

  if (!Number.isFinite(quizId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Quiz tidak ditemukan" />
      </div>
    );
  }

  const columns: Array<Column<MonitorParticipant>> = [
    {
      key: 'participant',
      header: 'Peserta',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-ink">{row.user?.name ?? '—'}</p>
          <p className="text-xs text-muted">{row.className ?? '—'}</p>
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
      header: 'Progres',
      className: 'w-24',
      render: (row) => <span>{row.answeredCount ?? '—'} jawab</span>,
    },
    {
      key: 'violations',
      header: 'Pelanggaran',
      className: 'w-28',
      render: (row) => (
        <span
          className={cn(
            'font-semibold',
            row.violationCount > 0
              ? quiz?.maxViolations && row.violationCount >= quiz.maxViolations
                ? 'text-danger'
                : 'text-warning'
              : 'text-ink',
          )}
        >
          {row.violationCount}
          {quiz?.maxViolations ? ` / ${quiz.maxViolations}` : ''}
        </span>
      ),
    },
    {
      key: 'lastViolation',
      header: 'Pelanggaran Terakhir',
      render: (row) => (
        <span className={row.lastViolationAt ? 'text-ink' : 'text-muted'}>
          {row.lastViolationAt ? formatDateTime(row.lastViolationAt) : '—'}
        </span>
      ),
    },
    {
      key: 'score',
      header: 'Skor',
      className: 'w-20',
      render: (row) => <span className="font-semibold">{row.score ?? '—'}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Monitoring Quiz"
        description={quiz?.title ?? 'Memuat quiz…'}
        actions={
          <>
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold',
                mode === 'live' ? 'bg-primary-soft text-primary-strong' : 'bg-warning-soft text-warning',
              )}
            >
              <span
                className={cn(
                  'size-2 rounded-full',
                  mode === 'live' ? 'animate-pulse bg-primary' : 'bg-warning',
                )}
              />
              {mode === 'live' ? 'Live' : 'Polling'}
            </span>
            {quiz ? <QuizStatusBadge status={quiz.status} /> : null}
            <Button variant="secondary" onClick={() => router.push('/quizzes')}>
              Kembali
            </Button>
            <Button variant="danger" onClick={() => setEndOpen(true)} disabled={quiz?.status !== 'ongoing'}>
              Hentikan Quiz
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState
          title="Koneksi monitoring terganggu"
          description={error}
          action={
            <Button variant="secondary" onClick={refresh}>
              Muat ulang
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-card border border-line bg-surface p-5 shadow-panel">
              <p className="text-2xl font-semibold text-brand">{progress.done}/{progress.total}</p>
              <p className="mt-1 text-[13px] text-muted">Peserta selesai</p>
            </div>
            <div className="rounded-card border border-line bg-surface p-5 shadow-panel">
              <p className="text-2xl font-semibold text-warning">
                {participants.reduce((sum, p) => sum + (p.violationCount || 0), 0)}
              </p>
              <p className="mt-1 text-[13px] text-muted">Total pelanggaran</p>
            </div>
            <div className="rounded-card border border-line bg-surface p-5 shadow-panel">
              <p className="text-2xl font-semibold text-info">
                {participants.filter((p) => p.status === 'in_progress').length}
              </p>
              <p className="mt-1 text-[13px] text-muted">Sedang mengerjakan</p>
            </div>
          </div>

          {data?.violationTotals?.length ? (
            <Card>
              <CardHeader title="Pelanggaran terbanyak" />
              <div className="flex flex-wrap gap-2 p-5">
                {data.violationTotals.map((total) => (
                  <Badge key={total.code} tone={total.count > 0 ? 'warning' : 'neutral'}>
                    {total.label || total.code}: {total.count}
                  </Badge>
                ))}
              </div>
            </Card>
          ) : null}

          <div className="flex flex-col gap-4">
            <DataTable
              columns={columns}
              rows={participants}
              rowKey={(row) => row.id}
              onRowClick={setSelected}
              empty={
                loading ? (
                  <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
                    Memuat peserta…
                  </div>
                ) : (
                  <EmptyState
                    title="Belum ada peserta"
                    description="Peserta akan muncul saat mereka membuka quiz."
                  />
                )
              }
            />
            <p className="text-xs text-muted">
              Klik baris peserta untuk melihat linimasa pelanggaran.
            </p>
          </div>
        </>
      )}

      <ParticipantDrawer
        quizId={quizId}
        participant={selected}
        onClose={() => setSelected(null)}
        onKicked={refresh}
      />

      <Modal
        open={endOpen}
        onClose={() => setEndOpen(false)}
        title="Hentikan Quiz?"
        description={quiz ? `“${quiz.title}” akan diakhiri sekarang.` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEndOpen(false)}>
              Batal
            </Button>
            <Button variant="danger" onClick={endQuiz} loading={ending}>
              Ya, Hentikan
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink">
          Semua sesi yang sedang berjalan akan dihentikan dan nilai dihitung. Hasil dapat dilihat
          di halaman hasil.
        </p>
        {endError ? (
          <p className="mt-3 rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">{endError}</p>
        ) : null}
      </Modal>
    </div>
  );
}
