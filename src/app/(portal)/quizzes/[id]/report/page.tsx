'use client';

/**
 * Detail Riwayat Quiz (desain hasil-quiz-peringkat-peserta-next, layar 2):
 * laporan lengkap aktivitas ujian — matriks pelanggaran per peserta per jenis
 * (GET /api/quizzes/{id}/report), ringkasan alert vs aktivitas diblokir, dan
 * ekspor .xlsx / .csv / .pdf (GET /api/quizzes/{id}/export).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { formatDate, formatTime } from '@/components/quiz/format';
import type { ReportData, ReportRow } from '@/components/quiz/types';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const PER_PAGE = 10;

/** 0 alert netral · 1-2 warning · >=3 danger (mengikuti desain). */
function alertTone(total: number): 'neutral' | 'warning' | 'danger' {
  if (total <= 0) return 'neutral';
  return total >= 3 ? 'danger' : 'warning';
}

export default function QuizReportPage() {
  const params = useParams<{ id: string }>();
  const quizId = Number(params?.id);

  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<ReportData>(`/api/quizzes/${quizId}/report`);
      setData(result.data);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat laporan.');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    if (Number.isFinite(quizId)) void load();
  }, [quizId, load]);

  const pageRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const start = (page - 1) * PER_PAGE;
    return rows.slice(start, start + PER_PAGE);
  }, [data, page]);

  const totalPages = Math.max(1, Math.ceil((data?.rows.length ?? 0) / PER_PAGE));

  async function runExport(format: 'xlsx' | 'csv' | 'pdf') {
    if (!data) return;
    setExporting(format);
    setError(null);
    try {
      const blob = await apiDownload(`/api/quizzes/${quizId}/export`, {
        format,
        includeViolations: 'true',
      });
      const slug = data.quiz.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      saveBlob(blob, `laporan-${slug || quizId}.${format}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengekspor laporan.');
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

  const summary = data?.summary;
  const scheduleText = data?.quiz.scheduledStartAt
    ? `${formatDate(data.quiz.scheduledStartAt)} · ${formatTime(data.quiz.scheduledStartAt)}–${formatTime(data.quiz.scheduledEndAt)} WIB`
    : 'Jadwal belum ditentukan';
  const metaText = [
    data?.quiz.classNames.length ? data.quiz.classNames.join(', ') : null,
    data ? `${data.rows.length} peserta` : null,
    data?.quiz.teacherName ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Detail Riwayat Quiz"
        description={data?.quiz.title ?? 'Memuat…'}
        actions={
          <>
            <Button variant="secondary" onClick={() => void runExport('xlsx')} loading={exporting === 'xlsx'}>
              <Icon name="download" size={17} />
              .xlsx
            </Button>
            <Button variant="secondary" onClick={() => void runExport('csv')} loading={exporting === 'csv'}>
              <Icon name="download" size={17} />
              .csv
            </Button>
            <Button onClick={() => void runExport('pdf')} loading={exporting === 'pdf'}>
              <Icon name="download" size={17} />
              .pdf
            </Button>
            <Link href={`/quizzes/${quizId}/results`}>
              <Button variant="secondary">Kembali</Button>
            </Link>
          </>
        }
      />

      {error ? (
        <EmptyState
          title="Gagal memuat laporan"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading && !data ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat laporan…
        </div>
      ) : data && summary ? (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
              <div>
                <QuizStatusBadge status={data.quiz.status} />
              </div>
              <p className="text-sm font-semibold text-brand">{scheduleText}</p>
              <p className="text-[13px] text-muted">{metaText}</p>
            </div>
            <div className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
              <p className="text-[13px] text-muted">Ringkasan aktivitas</p>
              <p className="text-[28px] leading-[1.2] font-semibold text-brand">
                {summary.alerts} alert · {summary.blocked} aktivitas diblokir
              </p>
              <p className="text-[13px] text-muted">
                {summary.participantsWithAlerts} peserta dengan alert · {summary.stoppedParticipants} ujian
                dihentikan
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-field bg-info-soft p-4">
            <Icon name="info" size={20} />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-semibold text-info">Laporan lengkap aktivitas ujian</p>
              <p className="text-[13px] text-ink">
                Waktu dicatat dalam WIB. Menyalin, menempel, dan klik kanan diblokir serta dicatat
                tanpa menambah total alert.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-panel">
            <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-surface-soft text-xs font-semibold tracking-wide text-muted uppercase">
                  <th className="px-4 py-3.5">Nama / NIS</th>
                  {data.columns.map((column) => (
                    <th key={column.code} className="px-3 py-3.5 whitespace-nowrap">
                      {column.label}
                    </th>
                  ))}
                  <th className="px-3 py-3.5 whitespace-nowrap">Total Alert</th>
                  <th className="px-4 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row: ReportRow) => (
                  <tr key={row.participantId} className="border-t border-line">
                    <td className="px-4 py-3 align-middle">
                      <p className="max-w-[200px] truncate text-[13px] font-semibold text-ink">{row.name}</p>
                      <p className="text-[11px] text-muted">{row.nis}</p>
                    </td>
                    {data.columns.map((column) => (
                      <td key={column.code} className="px-3 py-3 align-middle">
                        <span className={row.counts[column.code] > 0 ? 'font-semibold text-ink' : 'text-muted'}>
                          {row.counts[column.code] ?? 0}
                        </span>
                      </td>
                    ))}
                    <td className="px-3 py-3 align-middle">
                      <span className="font-semibold text-ink">{row.total}</span>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <ParticipantStatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
                {pageRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={data.columns.length + 3}
                      className="px-4 py-10 text-center text-sm text-muted"
                    >
                      Tidak ada aktivitas pelanggaran pada quiz ini.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-xs text-muted">
              <span>
                Menampilkan {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, data.rows.length)} dari{' '}
                {data.rows.length} peserta · Ekspor mencakup seluruh peserta
              </span>
              {totalPages > 1 ? (
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-field border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink disabled:opacity-40"
                  >
                    ‹
                  </button>
                  {Array.from({ length: totalPages }, (_, index) => index + 1).map((number) => (
                    <button
                      key={number}
                      type="button"
                      onClick={() => setPage(number)}
                      className={cn(
                        'rounded-field px-2.5 py-1.5 text-[13px] font-semibold',
                        number === page ? 'bg-primary-soft text-primary-strong' : 'text-primary hover:underline',
                      )}
                    >
                      {number}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-field border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink disabled:opacity-40"
                  >
                    ›
                  </button>
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-5 shadow-panel">
            <p className="text-sm font-semibold text-brand">Total seluruh peserta</p>
            <p className="text-[13px] text-ink">
              {data.columns.length
                ? data.columns.map((column) => `${column.label}: ${column.count}`).join(' · ')
                : 'Tidak ada aktivitas tercatat'}
            </p>
          </div>

          <p className="text-xs text-muted">
            Laporan tersedia dalam Excel, CSV, dan PDF · Termasuk skor, status, alasan penghentian,
            dan waktu aktivitas.
          </p>
        </>
      ) : null}
    </div>
  );
}
