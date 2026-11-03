'use client';

/**
 * Riwayat Quiz (Figma 5:11769 + hasil-quiz-peringkat-peserta-next): daftar
 * quiz selesai (status=completed pada GET /api/quizzes) + tautan hasil,
 * laporan aktivitas ("Detail Riwayat Quiz", /quizzes/{id}/report), dan ekspor
 * xlsx/csv per quiz (GET /api/quizzes/{id}/export).
 */

import { useCallback, useEffect, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { durationMinutes, formatDate, formatTime } from '@/components/quiz/format';
import type { QuizListItem } from '@/components/quiz/types';
import { ApiRequestError, api, apiDownload, saveBlob, type PageMeta } from '@/lib/api-client';

const PER_PAGE = 10;

export default function RiwayatPage() {
  const router = useRouter();
  const [rows, setRows] = useState<QuizListItem[]>([]);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuizListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Riwayat berisi quiz completed — hapus hanya untuk admin (API 403 untuk guru).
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
        status: 'completed',
        search: search || undefined,
      });
      setRows(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta ?? null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat riwayat.');
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function exportResults(quiz: QuizListItem, format: 'xlsx' | 'csv') {
    setExportingId(quiz.id);
    setError(null);
    try {
      const blob = await apiDownload(`/api/quizzes/${quiz.id}/export`, { format });
      const slug = quiz.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      saveBlob(blob, `hasil-${slug || quiz.id}.${format}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengekspor hasil.');
    } finally {
      setExportingId(null);
    }
  }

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

  const columns: Array<Column<QuizListItem>> = [
    {
      key: 'title',
      header: 'Judul Quiz',
      render: (row) => (
        <span className="block max-w-[320px] text-[13px] font-semibold text-ink">{row.title}</span>
      ),
    },
    {
      key: 'schedule',
      header: 'Pelaksanaan',
      render: (row) =>
        row.scheduledStartAt ? (
          <span>
            {formatDate(row.scheduledStartAt)} · {formatTime(row.scheduledStartAt)}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'duration',
      header: 'Durasi',
      className: 'w-24',
      render: (row) => {
        const mins = durationMinutes(row.scheduledStartAt, row.scheduledEndAt);
        return <span>{mins ? `${mins} menit` : '—'}</span>;
      },
    },
    {
      key: 'participants',
      header: 'Peserta',
      className: 'w-20',
      render: (row) => <span>{row.participantCount ?? '—'}</span>,
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-primary">
          <button
            type="button"
            className="hover:underline"
            onClick={() => router.push(`/quizzes/${row.id}/results`)}
          >
            Lihat Hasil
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            className="hover:underline"
            onClick={() => router.push(`/quizzes/${row.id}/report`)}
          >
            Laporan
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 hover:underline disabled:opacity-50"
            disabled={exportingId === row.id}
            onClick={() => void exportResults(row, 'xlsx')}
          >
            <Icon name="download" size={14} />
            Excel
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            className="hover:underline disabled:opacity-50"
            disabled={exportingId === row.id}
            onClick={() => void exportResults(row, 'csv')}
          >
            CSV
          </button>
          {isAdminUser ? (
            <>
              <span className="text-muted">·</span>
              <button
                type="button"
                className="text-danger hover:underline"
                onClick={() => setDeleteTarget(row)}
              >
                Hapus
              </button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Riwayat Quiz"
        description="Arsip penilaian yang telah selesai, siap diaudit dan dibagikan."
        actions={
          <Button variant="secondary" onClick={() => router.push('/quizzes')}>
            Kelola Quiz
          </Button>
        }
      />

      <div className="max-w-md">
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
          title="Gagal memuat riwayat"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat riwayat…
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            empty={
              <EmptyState
                title="Belum ada riwayat"
                description="Quiz yang telah selesai akan muncul di sini."
              />
            }
          />
          {meta ? <Pagination meta={meta} onPage={setPage} /> : null}
          <p className="text-xs text-muted">{meta?.total ?? rows.length} quiz selesai</p>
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
          Quiz beserta seluruh data peserta, jawaban, dan hasil akan dihapus permanen dari riwayat
          dan tidak dapat dikembalikan. Ekspor Excel/CSV terlebih dahulu bila arsipnya masih
          dibutuhkan.
        </p>
      </Modal>
    </div>
  );
}
