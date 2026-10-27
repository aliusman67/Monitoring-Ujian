'use client';

/**
 * Dashboard Admin — slicing Figma 5:403. Data dari GET /api/dashboard/overview
 * (envelope kontrak): kartu statistik, kuis berlangsung, dan kuis terjadwal.
 */

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { QuizStatusBadge } from '@/components/ui/Badge';
import { ErrorPanel, LoadingPanel } from '@/components/portal/Feedback';
import { PageHeader } from '@/components/portal/PageHeader';
import { formatLongDate } from '@/components/quiz/format';
import { api } from '@/lib/api-client';

interface OverviewCard {
  key: string;
  label: string;
  value: number | string;
  hint?: string;
}

interface QuizRingkas {
  id: number;
  title: string;
  status: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  participantCount: number;
}

interface Overview {
  role: string;
  cards: OverviewCard[];
  ongoing: QuizRingkas[];
  upcoming: QuizRingkas[];
}

interface MeProfile {
  name: string;
  role: string;
}

function greeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 19) return 'Selamat sore';
  return 'Selamat malam';
}

function timeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function dateTimeOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const CARD_ICONS: Array<{ match: RegExp; src: string }> = [
  { match: /siswa|peserta/i, src: '/icons/users-metric.svg' },
  { match: /guru/i, src: '/icons/graduation-cap-metric.svg' },
  { match: /soal/i, src: '/icons/file-question.svg' },
  { match: /quiz|kuis/i, src: '/icons/clipboard-check.svg' },
];

function cardIcon(key: string, label: string): string {
  const haystack = `${key} ${label}`;
  return CARD_ICONS.find((entry) => entry.match.test(haystack))?.src ?? '/icons/circle-check.svg';
}

const quizColumns: Array<Column<QuizRingkas>> = [
  {
    key: 'quiz',
    header: 'Quiz',
    className: 'w-[300px]',
    render: (row) => (
      <div className="flex flex-col gap-1">
        <p className="text-[13px] font-semibold text-ink">{row.title}</p>
        <p className="text-xs text-muted">
          {timeOf(row.scheduledStartAt)} – {timeOf(row.scheduledEndAt)}
        </p>
      </div>
    ),
  },
  {
    key: 'participants',
    header: 'Peserta',
    className: 'w-[90px]',
    render: (row) => <span className="text-[13px] text-ink">{row.participantCount}</span>,
  },
  {
    key: 'status',
    header: 'Status',
    className: 'w-[116px]',
    render: (row) => <QuizStatusBadge status={row.status} />,
  },
];

export default function DashboardPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [me, setMe] = useState<MeProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt] = useState(() => new Date());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, meRes] = await Promise.all([
        api.get<Overview>('/api/dashboard/overview'),
        api.get<MeProfile>('/api/auth/me'),
      ]);
      setOverview(overviewRes.data);
      setMe(meRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Formatter bersama mengunci zona waktu ke WIB: container berjalan di UTC,
  // jadi tanpa penguncian ini SSR dan browser berbeda tanggal lewat tengah
  // malam WIB (hydration mismatch).
  const today = formatLongDate(new Date());

  const ongoing = overview?.ongoing ?? [];
  const upcoming = overview?.upcoming ?? [];
  const activeParticipants = ongoing.reduce((sum, quiz) => sum + (quiz.participantCount ?? 0), 0);

  return (
    <div className="flex w-full flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Dashboard" description={today} />

      {loading ? <LoadingPanel /> : null}
      {!loading && error ? <ErrorPanel message={error} onRetry={load} /> : null}

      {!loading && !error && overview ? (
        <>
          <section className="flex w-full flex-wrap items-center justify-between gap-6 overflow-clip rounded-card bg-brand p-5 sm:p-7">
            <div className="flex min-w-0 flex-col gap-2 overflow-clip">
              {/* break-words: nama guru panjang tidak terpotong mid-word di 360px. */}
              <p className="text-[25px] leading-[1.2] font-semibold break-words text-white">
                {greeting(loadedAt)}, {me?.name ?? 'Rekan Guru'} 👋
              </p>
              <p className="text-sm leading-[1.45] text-primary-soft">
                Seluruh kegiatan ujian sekolah, dalam satu tempat.
              </p>
              <p className="text-[13px] leading-[1.45] text-primary-soft">
                {ongoing.length} kuis berlangsung · {activeParticipants} peserta aktif · Sistem beroperasi normal
              </p>
            </div>
            <div className="flex flex-col items-end gap-2.5 overflow-clip">
              <img src="/icons/shield-check.svg" alt="" width={40} height={40} />
              <span className="overflow-clip rounded-full bg-primary-soft px-2.5 py-[5px] text-xs leading-[1.45] font-semibold whitespace-nowrap text-primary-strong">
                ● Sistem normal
              </span>
            </div>
          </section>

          <section className="flex w-full flex-wrap items-start gap-4">
            {overview.cards.map((card) => (
              <Card key={card.key} className="flex min-w-[220px] flex-1 flex-col gap-3.5 p-6">
                <div className="flex w-full items-center justify-between overflow-clip">
                  <p className="text-sm leading-[1.45] whitespace-nowrap text-muted">{card.label}</p>
                  <img src={cardIcon(card.key, card.label)} alt="" width={20} height={20} className="shrink-0" />
                </div>
                <p className="text-[32px] leading-[1.2] font-semibold whitespace-nowrap text-brand">{card.value}</p>
                {card.hint ? <p className="text-xs leading-[1.45] text-primary-strong">{card.hint}</p> : null}
              </Card>
            ))}
          </section>

          <section className="flex w-full flex-nowrap items-start gap-6 max-lg:flex-wrap">
            <div className="flex min-w-0 flex-[2_1_0] flex-col gap-4 overflow-clip">
              <p className="text-lg leading-[1.45] font-semibold whitespace-nowrap text-brand">Quiz berlangsung</p>
              {ongoing.length === 0 ? (
                <EmptyState
                  title="Tidak ada quiz berlangsung"
                  description="Quiz yang sedang dikerjakan peserta akan tampil di sini."
                />
              ) : (
                <DataTable columns={quizColumns} rows={ongoing} rowKey={(row) => row.id} />
              )}
              {ongoing.length > 0 ? (
                <p className="text-xs leading-[1.45] text-muted">
                  {ongoing.length} kuis aktif · Diperbarui pukul {timeOf(loadedAt.toISOString())}
                </p>
              ) : null}
            </div>

            <Card className="flex min-w-0 flex-1 flex-col gap-3.5 p-6">
              <p className="w-full text-lg leading-[1.45] font-semibold text-brand">Quiz terjadwal</p>
              {upcoming.length === 0 ? (
                <p className="text-[13px] text-muted">Belum ada quiz terjadwal.</p>
              ) : (
                upcoming.map((quiz) => (
                  <div key={quiz.id} className="flex w-full items-start gap-2.5 overflow-clip">
                    <img src="/icons/calendar.svg" alt="" width={18} height={18} className="mt-0.5 shrink-0" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-clip">
                      <p className="w-full truncate text-[13px] font-semibold text-ink">{quiz.title}</p>
                      <p className="w-full text-xs text-muted">
                        {dateTimeOf(quiz.scheduledStartAt)} · {quiz.participantCount} peserta
                      </p>
                    </div>
                    <QuizStatusBadge status={quiz.status} />
                  </div>
                ))
              )}
            </Card>
          </section>
        </>
      ) : null}
    </div>
  );
}
