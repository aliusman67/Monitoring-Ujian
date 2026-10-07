'use client';

/**
 * Hasil Quiz (desain hasil-quiz-peringkat-peserta-next, layar 1): kartu
 * Jadwal/Durasi/Peserta/Rata-rata, podium peringkat 1-3, tabel peringkat
 * peserta dengan badge Total Alert, tautan "Detail Laporan" (matriks
 * pelanggaran per jenis + ekspor xlsx/csv/pdf), dan koreksi esai bila ada.
 * Sumber data: GET /api/quizzes/{id}/results.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { durationMinutes, formatDate, formatTime } from '@/components/quiz/format';
import type { ResultsData, ResultParticipant } from '@/components/quiz/types';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const MEDALS = ['🥇', '🥈', '🥉'];

/** 0 alert netral · 1-2 warning · >=3 danger (mengikuti desain). */
function alertBadge(total: number) {
  const tone = total <= 0 ? 'neutral' : total >= 3 ? 'danger' : 'warning';
  return <Badge tone={tone}>{total} alert</Badge>;
}

/** Skor "96 / 100" ala podium desain; skala maksimal quiz 0-100. */
function scoreLabel(score: number | null): string {
  return score === null ? '—' : `${Math.round(score * 100) / 100} / 100`;
}

export default function ResultsPage() {
  const params = useParams<{ id: string }>();
  const quizId = Number(params?.id);

  const [data, setData] = useState<ResultsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const podium = useMemo(
    () => ranked.filter((row) => row.score !== null).slice(0, 3),
    [ranked],
  );

  const essayPending = useMemo(
    () => ranked.some((p) => Number(p.essayPending ?? 0) > 0 || p.essayPending === true),
    [ranked],
  );

  const counts = useMemo(() => {
    const selesai = ranked.filter((row) => ['submitted', 'timed_out'].includes(row.status)).length;
    const dihentikan = ranked.filter((row) => ['kicked', 'terminated'].includes(row.status)).length;
    return { selesai, dihentikan };
  }, [ranked]);

  if (!Number.isFinite(quizId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Quiz tidak ditemukan" />
      </div>
    );
  }

  const quiz = data?.quiz;
  const stats = data?.stats;
  const duration = durationMinutes(quiz?.scheduledStartAt, quiz?.scheduledEndAt);

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Hasil Quiz"
        description={quiz?.title ?? 'Memuat…'}
        actions={
          <>
            {quiz ? <QuizStatusBadge status={quiz.status} /> : null}
            {essayPending ? (
              <Link href={`/quizzes/${quizId}/grading`}>
                <Button variant="secondary">Koreksi Esai</Button>
              </Link>
            ) : null}
            <Link href={`/quizzes/${quizId}/report`}>
              <Button variant="secondary">
                <Icon name="chart-column" size={17} />
                Detail Laporan
              </Button>
            </Link>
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
          {/* Ringkasan pelaksanaan */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard label="Jadwal">
              {quiz?.scheduledStartAt
                ? `${formatDate(quiz.scheduledStartAt)} · ${formatTime(quiz.scheduledStartAt)}–${formatTime(quiz.scheduledEndAt)}`
                : '—'}
            </SummaryCard>
            <SummaryCard label="Durasi">{duration ? `${duration} menit` : '—'}</SummaryCard>
            <SummaryCard label="Peserta">{stats?.participantCount ?? 0} siswa</SummaryCard>
            <SummaryCard label="Rata-rata Nilai">
              {stats?.average === null || stats?.average === undefined
                ? '—'
                : String(stats.average).replace('.', ',')}
            </SummaryCard>
          </div>

          {/* Podium peringkat 1-3 */}
          {podium.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-3">
              {podium.map((row, index) => (
                <div
                  key={row.id}
                  className={cn(
                    'flex items-center gap-4 rounded-card border bg-surface p-5 shadow-panel',
                    index === 0 ? 'border-primary' : 'border-line',
                  )}
                >
                  <span className="text-[32px] leading-none">{MEDALS[index]}</span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="truncate text-sm font-semibold text-ink">{row.user?.name ?? '—'}</p>
                    <p className="text-xs text-muted">
                      Peringkat {index + 1}
                      {row.className ? ` · ${row.className}` : ''}
                    </p>
                    <p className="text-2xl font-semibold text-brand">{scoreLabel(row.score)}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Tabel peringkat peserta */}
          <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-panel">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-surface-soft text-xs font-semibold tracking-wide text-muted uppercase">
                  <th className="px-4 py-3.5">Peringkat</th>
                  <th className="px-4 py-3.5">Nama Siswa</th>
                  <th className="px-4 py-3.5">Kelas</th>
                  <th className="px-4 py-3.5">Skor</th>
                  <th className="px-4 py-3.5">Total Alert</th>
                  <th className="px-4 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((row: ResultParticipant, index) => (
                  <tr key={row.id} className="border-t border-line">
                    <td className="px-4 py-3 align-middle text-muted">{index + 1}</td>
                    <td className="px-4 py-3 align-middle">
                      <p className="max-w-[260px] truncate text-sm font-semibold text-ink">
                        {row.user?.name ?? '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-middle">{row.className ?? '—'}</td>
                    <td className="px-4 py-3 align-middle">
                      <span className="text-lg font-semibold text-brand">
                        {row.score === null ? '—' : Math.round(row.score * 100) / 100}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-middle">{alertBadge(row.violationCount ?? 0)}</td>
                    <td className="px-4 py-3 align-middle">
                      <ParticipantStatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
                {ranked.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-muted">
                      Belum ada hasil — peserta belum mengumpulkan jawaban.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-xs text-muted">
              <span>
                Peringkat 1–{ranked.length} dari {ranked.length} peserta
              </span>
              <Link href={`/quizzes/${quizId}/report`} className="font-semibold text-primary hover:underline">
                Lihat semua →
              </Link>
            </div>
          </div>

          <p className="text-xs text-muted">
            {counts.selesai} peserta selesai · {counts.dihentikan} dihentikan · Skor dihitung dari
            jawaban yang tersimpan.
          </p>
        </>
      )}
    </div>
  );
}

function SummaryCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-card border border-line bg-surface p-5 shadow-panel">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1.5 text-lg font-semibold text-brand">{children}</p>
    </div>
  );
}
