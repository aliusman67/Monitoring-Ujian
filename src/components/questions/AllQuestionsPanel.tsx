'use client';

/**
 * Panel list soal datar (dulu isi halaman Manajemen Soal) — dipakai dua kali:
 * tab "Semua Soal" di /questions dan badan halaman /questions/group/{id}.
 * Panel memuat datanya sendiri dari GET /api/questions. Bila `lockedGroupId`
 * diset: filter kelompok/mapel/status dan kolom kelompok disembunyikan, query
 * selalu difilter ke kelompok itu, dan `onMutated` dipanggil setelah
 * hapus/impor agar induk menyegarkan questionCount. `reloadToken` yang berubah
 * memicu muat ulang (mis. setelah dialog impor selesai).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/quiz/Icon';
import { QuestionDetailModal } from './QuestionDetailModal';
import { QUESTION_TYPE_LABEL, type QuestionGroup, type QuestionListItem } from './types';
import { ApiRequestError, api, type PageMeta } from '@/lib/api-client';

const PER_PAGE = 10;

const GROUP_STATUS_LABEL: Record<string, string> = {
  active: 'Aktif',
  archived: 'Arsip',
};

function groupStatusLabel(status?: string): string {
  if (!status) return '—';
  return GROUP_STATUS_LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1);
}

function groupStatusTone(status?: string): 'primary' | 'neutral' {
  return status === 'active' ? 'primary' : 'neutral';
}

export interface AllQuestionsPanelProps {
  groups: QuestionGroup[];
  subjects: Array<{ id: number; name: string }>;
  /** Terkunci pada satu kelompok (halaman detail judul ujian). */
  lockedGroupId?: number;
  /** Dipanggil setelah hapus/impor — induk menyegarkan jumlah soal. */
  onMutated?: () => void;
  /** Berubah = muat ulang daftar (mis. selesai impor dari header halaman). */
  reloadToken?: number;
}

export function AllQuestionsPanel({
  groups,
  subjects,
  lockedGroupId,
  onMutated,
  reloadToken = 0,
}: AllQuestionsPanelProps) {
  const router = useRouter();
  const [rows, setRows] = useState<QuestionListItem[]>([]);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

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
      const result = await api.get<QuestionListItem[]>('/api/questions', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        groupId: lockedGroupId ?? (groupId || undefined),
        subjectId: lockedGroupId ? undefined : subjectId || undefined,
      });
      setRows(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta ?? null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat daftar soal.');
    } finally {
      setLoading(false);
    }
  }, [page, search, groupId, subjectId, lockedGroupId]);

  useEffect(() => {
    void load();
  }, [load, reloadToken]);

  const groupById = useMemo(() => {
    const map = new Map<number, QuestionGroup>();
    for (const group of groups) map.set(group.id, group);
    return map;
  }, [groups]);

  /** Kelompok pada select difilter mapel terpilih; "Semua mapel" = semuanya. */
  const visibleGroups = useMemo(() => {
    if (!subjectId) return groups;
    return groups.filter((group) => group.subjectId === Number(subjectId));
  }, [groups, subjectId]);

  const visibleRows = useMemo(() => {
    if (lockedGroupId || !status) return rows;
    return rows.filter((row) => {
      const groupStatus = groupById.get(row.group?.id)?.status ?? '';
      return status === 'active' ? groupStatus === 'active' : groupStatus !== 'active';
    });
  }, [rows, status, groupById, lockedGroupId]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/questions/${deleteTarget.id}`);
      setDeleteTarget(null);
      await load();
      onMutated?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal menghapus soal.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const columns: Array<Column<QuestionListItem>> = [
    {
      key: 'no',
      header: 'No',
      className: 'w-12',
      render: (row) => (
        <span>{visibleRows.indexOf(row) + 1 + ((meta?.page ?? page) - 1) * PER_PAGE}</span>
      ),
    },
    {
      key: 'content',
      header: 'Pertanyaan',
      render: (row) => (
        <div className="flex max-w-[420px] flex-col">
          <span className="text-[13px] font-semibold text-ink">{row.content}</span>
          <span className="text-xs text-muted">
            {QUESTION_TYPE_LABEL[row.type] ?? row.type}
            {row.type === 'multiple_choice' && row.optionCount !== undefined
              ? ` · ${row.optionCount} opsi`
              : ''}
          </span>
        </div>
      ),
    },
    ...(lockedGroupId
      ? []
      : ([
          {
            key: 'group',
            header: 'Judul Ujian (Mapel)',
            render: (row: QuestionListItem) => (
              <span>
                {row.group?.title ?? '—'}
                {row.group?.subject ? (
                  <span className="text-xs text-muted"> · {row.group.subject.name}</span>
                ) : null}
              </span>
            ),
          },
        ] as Array<Column<QuestionListItem>>)),
    {
      key: 'points',
      header: 'Poin',
      className: 'w-16',
      render: (row) => <span>{row.points}</span>,
    },
    ...(lockedGroupId
      ? []
      : ([
          {
            key: 'status',
            header: 'Status',
            render: (row: QuestionListItem) => {
              const groupStatus = groupById.get(row.group?.id)?.status;
              return <Badge tone={groupStatusTone(groupStatus)}>{groupStatusLabel(groupStatus)}</Badge>;
            },
          },
        ] as Array<Column<QuestionListItem>>)),
    {
      key: 'actions',
      header: 'Aksi',
      render: (row) => (
        <div className="flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-primary">
          <button type="button" className="hover:underline" onClick={() => setDetailId(row.id)}>
            Lihat
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            className="hover:underline"
            onClick={() => router.push(`/questions/${row.id}/edit`)}
          >
            Edit
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            className="text-danger hover:underline"
            onClick={() => setDeleteTarget(row)}
          >
            Hapus
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {lockedGroupId ? null : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Input
            label="Cari pertanyaan"
            placeholder="Kata kunci pertanyaan"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            maxLength={LIMITS.search}
            trailing={<Icon name="search" size={18} />}
          />
          <Select
            label="Mapel"
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setGroupId('');
              setPage(1);
            }}
          >
            <option value="">Semua mapel</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </Select>
          <Select
            label="Judul ujian"
            value={groupId}
            onChange={(event) => {
              setGroupId(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua judul ujian</option>
            {visibleGroups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.subject ? `${group.subject.name} / ${group.title}` : `Tanpa Mapel / ${group.title}`}
              </option>
            ))}
          </Select>
          <Select
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif / Arsip</option>
          </Select>
        </div>
      )}

      {error ? (
        <EmptyState
          title="Gagal memuat soal"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat soal…
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <DataTable
            columns={columns}
            rows={visibleRows}
            rowKey={(row) => row.id}
            empty={
              <EmptyState
                title="Belum ada soal"
                description="Tambahkan soal baru atau impor dari berkas template."
                action={
                  <Link href={lockedGroupId ? `/questions/new?groupId=${lockedGroupId}` : '/questions/new'}>
                    <Button>+ Tambah Soal</Button>
                  </Link>
                }
              />
            }
          />
          {meta ? <Pagination meta={meta} onPage={setPage} /> : null}
          <p className="text-xs text-muted">
            {meta?.total ?? visibleRows.length} soal
            {groupId && !lockedGroupId ? ` · ${groupById.get(Number(groupId))?.title ?? ''}` : ''}
            {meta?.activeCount !== undefined && meta?.draftCount !== undefined
              ? ` · ${meta.activeCount} aktif · ${meta.draftCount} draft`
              : ''}
          </p>
        </div>
      )}

      <QuestionDetailModal questionId={detailId} onClose={() => setDetailId(null)} />

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Soal"
        description={deleteTarget ? deleteTarget.content : undefined}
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
          Soal yang dihapus tidak dapat dikembalikan. Lanjutkan?
        </p>
      </Modal>
    </div>
  );
}
