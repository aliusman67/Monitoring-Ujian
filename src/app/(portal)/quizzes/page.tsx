'use client';

/**
 * Manajemen Quiz (Figma 5:5225): daftar quiz + tab status + filter + aksi
 * sesuai status (Pantau / Detail · Edit / Lanjutkan / Lihat Hasil).
 */

import { useCallback, useEffect, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { QuizStatusBadge } from '@/components/ui/Badge';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { durationMinutes, formatDate, formatTime } from '@/components/quiz/format';
import type { QuizListItem } from '@/components/quiz/types';
import { ApiRequestError, api, type PageMeta } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const PER_PAGE = 10;

const TABS: Array<{ key: string; label: string }> = [
  { key: '', label: 'Semua' },
  { key: 'draft', label: 'Draft' },
  { key: 'scheduled', label: 'Terjadwal' },
  { key: 'ongoing', label: 'Berlangsung' },
  { key: 'completed', label: 'Selesai' },
];

export default function QuizzesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<QuizListItem[]>([]);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuizListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Quiz completed hanya bisa dihapus admin (lihat DELETE /api/quizzes/{id}).
    api
      .get<{ id: number; role: string }>('/api/auth/me')
      .then((result) => {
        if (!cancelled) setIsAdminUser(result.data.role === 'admin');
      })
      .catch(() => {
        if (!cancelled) setIsAdminUser(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<QuizListItem[]>('/api/quizzes', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        status: status || undefined,
      });
      setRows(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta ?? null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat daftar quiz.');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/quizzes/${deleteTarget.id}`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal menghapus quiz.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function renderActions(row: QuizListItem) {
    switch (row.status) {
      case 'ongoing':
        return (
          <ActionLink label="Pantau" onClick={() => router.push(`/quizzes/${row.id}/monitor`)} />
        );
      case 'scheduled':
        return (
          <>
            <ActionLink label="Detail" onClick={() => router.push(`/quizzes/${row.id}/waiting-room`)} />
            <Sep />
            <ActionLink label="Edit" onClick={() => router.push(`/quizzes/${row.id}/edit`)} />
            <Sep />
            <ActionButton danger label="Hapus" onClick={() => setDeleteTarget(row)} />
          </>
        );
      case 'draft':
        return (
          <>
            <ActionLink label="Lanjutkan" onClick={() => router.push(`/quizzes/${row.id}/edit`)} />
            <Sep />
            <ActionButton danger label="Hapus" onClick={() => setDeleteTarget(row)} />
          </>
        );
      case 'completed':
        return (
          <>
            <ActionLink label="Lihat Hasil" onClick={() => router.push(`/quizzes/${row.id}/results`)} />
            {isAdminUser ? (
              <>
                <Sep />
                <ActionButton danger label="Hapus" onClick={() => setDeleteTarget(row)} />
              </>
            ) : null}
          </>
        );
      default:
        return (
          <>
            <ActionLink label="Detail" onClick={() => router.push(`/quizzes/${row.id}/edit`)} />
            <Sep />
            <ActionButton danger label="Hapus" onClick={() => setDeleteTarget(row)} />
          </>
        );
    }
  }

  const columns: Array<Column<QuizListItem>> = [
    {
      key: 'title',
      header: 'Judul Quiz',
      render: (row) => (
        <span className="block max-w-[300px] text-[13px] font-semibold text-ink">{row.title}</span>
      ),
    },
    {
      key: 'schedule',
      header: 'Jadwal',
      render: (row) =>
        row.scheduledStartAt ? (
          <span>
            {formatDate(row.scheduledStartAt)} · {formatTime(row.scheduledStartAt)}
          </span>
        ) : (
          <span className="text-muted">Belum dijadwalkan</span>
        ),
    },
    {
      key: 'participants',
      header: 'Peserta',
      className: 'w-20',
      render: (row) => <span>{row.participantCount ?? '—'}</span>,
    },
    {
      key: 'duration',
      header: 'Soal / Durasi',
      render: (row) => {
        const mins = durationMinutes(row.scheduledStartAt, row.scheduledEndAt);
        return <span>{mins ? `${mins} menit` : '—'}</span>;
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <QuizStatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => <div className="flex items-center gap-1 whitespace-nowrap">{renderActions(row)}</div>,
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Quiz"
        description="Buat, jadwalkan, dan pantau penilaian kelas Anda."
        actions={
          <Button onClick={() => router.push('/quizzes/new')}>+ Buat Quiz</Button>
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter status quiz">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={status === tab.key}
            onClick={() => {
              setStatus(tab.key);
              setPage(1);
            }}
            className={cn(
              'rounded-field px-4 py-2.5 text-[13px] font-semibold transition-colors',
              status === tab.key
                ? 'bg-primary-soft text-primary-strong'
                : 'border border-line bg-surface text-muted hover:bg-surface-soft',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
        <Input
          label="Cari quiz"
          placeholder="Judul quiz"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          maxLength={LIMITS.search}
          trailing={<Icon name="search" size={18} />}
        />
      </div>

      {error ? (
        <EmptyState
          title="Gagal memuat quiz"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat quiz…
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            empty={
              <EmptyState
                title="Belum ada quiz"
                description={
                  status
                    ? 'Tidak ada quiz pada status ini. Coba tab lain.'
                    : 'Buat quiz pertama Anda untuk memulai penilaian.'
                }
                action={<Button onClick={() => router.push('/quizzes/new')}>+ Buat Quiz</Button>}
              />
            }
          />
          {meta ? <Pagination meta={meta} onPage={setPage} /> : null}
          <p className="text-xs text-muted">
            {meta?.total ?? rows.length} quiz
            {meta?.statusCounts
              ? ` · ${meta.statusCounts.ongoing ?? 0} berlangsung · ${meta.statusCounts.scheduled ?? 0} terjadwal · ${meta.statusCounts.draft ?? 0} draft · ${meta.statusCounts.completed ?? 0} selesai`
              : ''}
          </p>
        </div>
      )}

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Quiz"
        description={deleteTarget?.title}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={deleting}>
              Hapus
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink">
          Quiz beserta seluruh data peserta, jawaban, dan hasil akan dihapus permanen dan tidak
          dapat dikembalikan.
        </p>
      </Modal>
    </div>
  );
}

function ActionLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-xs font-semibold text-primary hover:underline">
      {label}
    </button>
  );
}

function ActionButton({
  label,
  onClick,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'text-xs font-semibold hover:underline',
        danger ? 'text-danger' : 'text-primary',
      )}
    >
      {label}
    </button>
  );
}

function Sep() {
  return <span className="text-muted">·</span>;
}
