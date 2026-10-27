'use client';

/**
 * Detail Riwayat Quiz — slicing desain "detailriwayatquiz": kartu agregat
 * (rata-rata, siswa selesai, total peringatan, nilai tertinggi), kartu
 * Informasi quiz + panel EXPORT HASIL, podium peringkat 1-3, dan leaderboard
 * peserta yang barisnya bisa dibuka untuk melihat riwayat pelanggaran.
 *
 * Sumber: GET /api/quizzes/{id}/report (angka agregat & baris peserta) dan
 * GET /api/quizzes/{id}/participants/{pid} (rincian baris yang dibuka).
 * Ekspor: GET /api/quizzes/{id}/export?format=xlsx|csv|pdf.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/quiz/Icon';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { durationMinutes, formatTime, initialsOf } from '@/components/quiz/format';
import {
  ACTIVITY_COLUMNS,
  activityCountFromCodes,
  activitySummaryLine,
  reportStatusLabel,
} from '@/lib/violation-activity';
import type { ReportData, ReportRow } from '@/components/quiz/types';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const PER_PAGE = 10;

function formatLongDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  // Zona waktu dikunci WIB: SSR berjalan di UTC container, browser di WIB —
  // tanpa ini keduanya bisa berbeda hari dan React melempar hydration mismatch.
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

/** 0 netral · 1-2 warning · >=3 danger (mengikuti desain). */
function warningTone(total: number): 'neutral' | 'warning' | 'danger' {
  if (total <= 0) return 'neutral';
  return total >= 3 ? 'danger' : 'warning';
}

function statusTone(status: string): 'primary' | 'danger' | 'neutral' {
  const label = reportStatusLabel(status);
  if (label === 'Selesai') return 'primary';
  if (label === 'Dihentikan') return 'danger';
  return 'neutral';
}

interface ExpandedDetail {
  events: Array<{ at: string; label: string; action: string }>;
  activity: Record<string, number>;
  correctCount: number;
  questionCount: number;
  total: number;
  nis: string;
  name: string;
}

export default function QuizReportPage() {
  const params = useParams<{ id: string }>();
  const quizId = Number(params?.id);

  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ExpandedDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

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

  async function runExport(format: 'xlsx' | 'csv' | 'pdf') {
    if (!data) return;
    setExporting(format);
    setError(null);
    try {
      const blob = await apiDownload(`/api/quizzes/${quizId}/export`, { format });
      const slug = data.quiz.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      saveBlob(blob, `laporan-hasil-${slug || quizId}.${format}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengekspor laporan.');
    } finally {
      setExporting(null);
    }
  }

  async function toggleRow(row: ReportRow) {
    if (expandedId === row.participantId) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(row.participantId);
    setDetail(null);
    setDetailLoading(true);
    try {
      const { data: participant } = await api.get<{
        violationCount: number;
        user: { name: string; username: string };
        submittedAt: string | null;
        violations: Array<{ typeCode: string; occurredAt: string; label: string; action: string }>;
        answers: Array<{ isCorrect: boolean | null }>;
      }>(`/api/quizzes/${quizId}/participants/${row.participantId}`);
      const codes = participant.violations.map((violation) => violation.typeCode);
      const activity: Record<string, number> = {};
      for (const column of ACTIVITY_COLUMNS) {
        activity[column.key] = activityCountFromCodes(codes, column);
      }
      setDetail({
        name: participant.user.name,
        nis: row.nis,
        total: participant.violationCount,
        events: participant.violations.map((violation) => ({
          at: violation.occurredAt,
          label: violation.label,
          action: violation.action,
        })),
        activity,
        correctCount: participant.answers.filter((answer) => answer.isCorrect === true).length,
        questionCount: participant.answers.length,
      });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat rincian peserta.');
    } finally {
      setDetailLoading(false);
    }
  }

  const pageRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const start = (page - 1) * PER_PAGE;
    return rows.slice(start, start + PER_PAGE);
  }, [data, page]);

  const totalPages = Math.max(1, Math.ceil((data?.rows.length ?? 0) / PER_PAGE));
  const podium = useMemo(() => (data?.rows ?? []).filter((row) => row.score !== null).slice(0, 3), [data]);

  if (!Number.isFinite(quizId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Quiz tidak ditemukan" />
      </div>
    );
  }

  const quiz = data?.quiz;
  const stats = data?.stats;
  const mins = durationMinutes(quiz?.scheduledStartAt, quiz?.scheduledEndAt);
  const protection = quiz
    ? `${quiz.maxViolations} pelanggaran · ${
        quiz.randomizeQuestions && quiz.randomizeAnswers
          ? 'Soal & jawaban diacak'
          : quiz.randomizeQuestions
            ? 'Soal diacak'
            : quiz.randomizeAnswers
              ? 'Jawaban diacak'
              : 'Tanpa pengacakan'
      }`
    : '—';

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Detail Riwayat Quiz"
        description={quiz ? `${quiz.title} · ${formatLongDate(quiz.scheduledStartAt)}` : 'Memuat…'}
        actions={
          <Button onClick={() => void runExport('xlsx')} loading={exporting === 'xlsx'}>
            <Icon name="download" size={17} />
            Export hasil
          </Button>
        }
      />

      {quiz ? (
        <div className="flex flex-wrap items-center gap-3">
          <QuizStatusBadge status={quiz.status} />
          <p className="text-[13px] text-muted">
            {formatTime(quiz.scheduledStartAt)}–{formatTime(quiz.scheduledEndAt)} WIB
            {mins ? ` · ${mins} menit` : ''} · {quiz.questionCount} soal · {quiz.participantCount} peserta
          </p>
        </div>
      ) : null}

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
      ) : data && quiz && stats ? (
        <>
          {/* Agregat */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatBox
              icon="chart-column"
              label="Rata-rata nilai"
              value={stats.average === null ? '—' : String(stats.average).replace('.', ',')}
              sub={`Dari seluruh ${quiz.participantCount} peserta`}
            />
            <StatBox
              icon="circle-check"
              label="Siswa selesai"
              value={`${stats.completed} / ${quiz.participantCount}`}
              sub={`${stats.stopped} ujian dihentikan`}
            />
            <StatBox
              icon="shield-check"
              label="Total peringatan"
              value={String(stats.totalWarnings)}
              sub="Agregat seluruh peserta"
            />
            <StatBox
              icon="trophy"
              label="Nilai tertinggi"
              value={stats.highest === null ? '—' : String(stats.highest)}
              sub="Skala nilai 0–100"
            />
          </div>

          {/* Informasi quiz + panel ekspor */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="rounded-card border border-line bg-surface p-6 shadow-panel">
              <p className="text-lg font-semibold text-brand">Informasi quiz</p>
              <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <InfoItem label="Kelompok soal" value={quiz.packetName ?? '—'} />
                <InfoItem label="Guru pembuat" value={quiz.teacherName ?? '—'} />
                <InfoItem
                  label="Peserta"
                  value={`${quiz.classNames.join(', ') || '—'} · ${quiz.participantCount} siswa`}
                />
                <InfoItem label="Perlindungan" value={protection} />
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-panel">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Export hasil</p>
              {(
                [
                  ['xlsx', 'Excel (.xlsx)'],
                  ['csv', 'CSV (.csv)'],
                  ['pdf', 'PDF (.pdf)'],
                ] as const
              ).map(([format, label]) => (
                <Link
                  key={format}
                  href={`/quizzes/${quizId}/export/preview?format=${format}`}
                  className="flex items-center gap-2 text-[13px] font-semibold text-primary hover:underline"
                >
                  <Icon name="file-spreadsheet" size={16} />
                  {label}
                </Link>
              ))}
              <p className="text-xs text-muted">
                Setiap format membuka pratinjau isi berkas lebih dulu; unduhan memakai tata letak
                yang sama persis dengan pratinjau.
              </p>
            </div>
          </div>

          {/* Podium */}
          {podium.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-3">
              {podium.map((row, index) => (
                <div
                  key={row.participantId}
                  className={cn(
                    'flex items-center gap-4 rounded-card border p-5 shadow-panel',
                    index === 0 ? 'border-primary bg-primary-soft/40' : 'border-line bg-surface',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-soft text-xs font-semibold text-primary-strong">
                      {initialsOf(row.name)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold tracking-wide text-primary-strong uppercase">
                        Peringkat {index + 1}
                      </p>
                      <p className="truncate text-sm font-semibold text-ink">{row.name}</p>
                      <p className="truncate text-xs text-muted">
                        {row.className ?? '—'} · {row.total} peringatan
                      </p>
                    </div>
                  </div>
                  <span className="text-2xl font-semibold text-brand">{row.score}</span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Leaderboard */}
          <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-lg font-semibold text-brand">Leaderboard peserta</p>
              <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-semibold text-muted">
                {data.rows.length} peserta
              </span>
            </div>

            <div className="overflow-x-auto rounded-card border border-line">
              <table className="w-full min-w-[860px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-surface-soft text-xs font-semibold tracking-wide text-muted uppercase">
                    <th className="w-24 px-4 py-3">Peringkat</th>
                    <th className="px-4 py-3">Siswa / NIS</th>
                    <th className="w-32 px-4 py-3">Kelas</th>
                    <th className="w-24 px-4 py-3">Nilai</th>
                    <th className="w-36 px-4 py-3">Peringatan</th>
                    <th className="w-36 px-4 py-3">Status</th>
                    <th className="w-12 px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <LeaderboardRow
                      key={row.participantId}
                      row={row}
                      expanded={expandedId === row.participantId}
                      detail={expandedId === row.participantId ? detail : null}
                      detailLoading={expandedId === row.participantId && detailLoading}
                      onToggle={() => void toggleRow(row)}
                    />
                  ))}
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted">
                        Belum ada peserta pada quiz ini.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
              <span>
                Menampilkan {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, data.rows.length)} dari{' '}
                {data.rows.length} peserta
              </span>
              {totalPages > 1 ? (
                /* flex-wrap: strip nomor halaman panjang tidak overflow di 360px */
                <span className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => current - 1)}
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
                    onClick={() => setPage((current) => current + 1)}
                    className="rounded-field border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink disabled:opacity-40"
                  >
                    ›
                  </button>
                </span>
              ) : null}
            </div>

            <p className="text-xs text-muted">
              Peringkat berdasarkan nilai tertinggi; peserta tanpa nilai berada di urutan akhir.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            <Link href={`/quizzes/${quizId}/results`} className="font-semibold text-primary hover:underline">
              ← Kembali ke hasil
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}


function StatBox({
  icon,
  label,
  value,
  sub,
}: {
  icon: string;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-5 shadow-panel">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] text-muted">{label}</p>
        <MaskIcon src={`/icons/${icon}.svg`} size={18} className="text-primary-strong" />
      </div>
      <p className="text-[28px] leading-[1.15] font-semibold text-brand">{value}</p>
      <p className="text-xs text-muted">{sub}</p>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="truncate text-sm font-semibold text-ink">{value}</p>
    </div>
  );
}

function LeaderboardRow({
  row,
  expanded,
  detail,
  detailLoading,
  onToggle,
}: {
  row: ReportRow;
  expanded: boolean;
  detail: ExpandedDetail | null;
  detailLoading: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className={cn('border-t border-line', expanded ? 'bg-surface-soft' : '')}>
        <td className="px-4 py-3 font-semibold text-ink">{row.rank}</td>
        <td className="px-4 py-3">
          <p className="max-w-[240px] truncate font-semibold text-ink">{row.name}</p>
          <p className="text-xs text-muted">{row.nis}</p>
        </td>
        <td className="px-4 py-3 text-ink">{row.className ?? '—'}</td>
        <td className="px-4 py-3 text-lg font-semibold text-brand">
          {row.score === null ? '—' : row.score}
        </td>
        <td className="px-4 py-3">
          <Badge tone={warningTone(row.total)}>{row.total} peringatan</Badge>
        </td>
        <td className="px-4 py-3">
          <Badge tone={statusTone(row.status)}>{reportStatusLabel(row.status)}</Badge>
        </td>
        <td className="px-4 py-3 text-center">
          <button
            type="button"
            onClick={onToggle}
            aria-label={expanded ? 'Tutup rincian peserta' : 'Lihat rincian peserta'}
            className="text-muted hover:text-ink"
          >
            <Icon name="chevron-down" size={16} className={cn(expanded ? 'rotate-180' : '')} />
          </button>
        </td>
      </tr>
      {expanded ? (
        <tr className="border-t border-line bg-primary-soft/30">
          <td colSpan={7} className="px-6 py-4">
            {detailLoading || !detail ? (
              <p className="text-[13px] text-muted">Memuat riwayat peserta…</p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm font-semibold text-ink">
                    {detail.name} · Riwayat pelanggaran
                  </p>
                  <span className="text-xs text-muted">{detail.nis}</span>
                  <Badge tone={warningTone(detail.total)}>Total {detail.total} peringatan</Badge>
                </div>
                <p className="text-[13px] text-ink">{activitySummaryLine(detail.activity)}</p>
                <ul className="flex flex-col gap-2">
                  {detail.events.map((event, index) => (
                    <li key={`${event.at}-${index}`} className="flex items-start gap-3">
                      <MaskIcon src="/icons/circle-alert.svg" size={16} className="mt-0.5 text-warning" />
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-ink">
                          {formatTime(event.at)} · {event.label}
                        </p>
                        <p className="text-xs text-muted">
                          {event.action === 'terminated'
                            ? 'Ujian dihentikan otomatis pada kejadian ini.'
                            : 'Peringatan ditampilkan ke siswa; ujian dilanjutkan.'}
                        </p>
                      </div>
                    </li>
                  ))}
                  {detail.events.length === 0 ? (
                    <li className="text-[13px] text-muted">Tidak ada pelanggaran tercatat.</li>
                  ) : null}
                  {detail.questionCount > 0 ? (
                    <li className="flex items-start gap-3">
                      <MaskIcon src="/icons/circle-check.svg" size={16} className="mt-0.5 text-primary-strong" />
                      <p className="text-[13px] text-ink">
                        Jawaban dikumpulkan · {detail.correctCount} jawaban benar dari{' '}
                        {detail.questionCount} soal.
                      </p>
                    </li>
                  ) : null}
                </ul>
              </div>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}
