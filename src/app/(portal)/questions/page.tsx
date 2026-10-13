'use client';

/**
 * Manajemen Soal (Figma 5:3536): daftar bank soal + filter, aksi Lihat/Edit/
 * Hapus, unduh template, dialog impor, dan tautan tambah soal.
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
import { PageHeader } from '@/components/quiz/PageHeader';
import { ImportQuestionsModal } from '@/components/questions/ImportQuestionsModal';
import { QuestionDetailModal } from '@/components/questions/QuestionDetailModal';
import { QUESTION_TYPE_LABEL, type QuestionGroup, type QuestionListItem } from '@/components/questions/types';
import { ApiRequestError, api, apiDownload, saveBlob, type PageMeta } from '@/lib/api-client';

const PER_PAGE = 10;

const GROUP_STATUS_LABEL: Record<string, string> = {
  active: 'Aktif',
  draft: 'Draft',
  archived: 'Arsip',
};

function groupStatusLabel(status?: string): string {
  if (!status) return '—';
  return GROUP_STATUS_LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1);
}

function groupStatusTone(status?: string): 'primary' | 'neutral' {
  return status === 'active' ? 'primary' : 'neutral';
}

export default function QuestionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<QuestionListItem[]>([]);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [groupsResult, subjectsResult] = await Promise.all([
          api.get<QuestionGroup[]>('/api/question-groups', { page: 1, perPage: 100 }),
          api.get<Array<{ id: number; name: string }>>('/api/subjects'),
        ]);
        if (cancelled) return;
        setGroups(Array.isArray(groupsResult.data) ? groupsResult.data : []);
        setSubjects(Array.isArray(subjectsResult.data) ? subjectsResult.data : []);
      } catch {
        if (!cancelled) {
          setGroups([]);
          setSubjects([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<QuestionListItem[]>('/api/questions', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        groupId: groupId || undefined,
        subjectId: subjectId || undefined,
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
  }, [page, search, groupId, subjectId]);

  useEffect(() => {
    void load();
  }, [load]);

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
    if (!status) return rows;
    return rows.filter((row) => {
      const groupStatus = groupById.get(row.group?.id)?.status ?? '';
      return status === 'active' ? groupStatus === 'active' : groupStatus !== 'active';
    });
  }, [rows, status, groupById]);

  async function downloadTemplate() {
    setDownloading(true);
    setError(null);
    try {
      const blob = await apiDownload('/api/questions/template');
      saveBlob(blob, 'template-soal.xlsx');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengunduh template.');
    } finally {
      setDownloading(false);
    }
  }

  /** Buat mapel baru (POST /api/subjects) lalu aktifkan sebagai filter mapel. */
  async function createSubject() {
    const name = newSubjectName.trim();
    if (name.length < 2) {
      setSubjectError('Nama mata pelajaran minimal 2 karakter.');
      return;
    }
    setSavingSubject(true);
    setSubjectError(null);
    try {
      const { data } = await api.post<{ id: number; name: string }>('/api/subjects', { name });
      setSubjects((current) =>
        current.some((subject) => subject.id === data.id)
          ? current
          : [...current, data].sort((a, b) => a.name.localeCompare(b.name, 'id')),
      );
      setSubjectId(String(data.id));
      setGroupId('');
      setPage(1);
      setSubjectDialogOpen(false);
      setNewSubjectName('');
    } catch (err) {
      setSubjectError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal membuat mata pelajaran.',
      );
    } finally {
      setSavingSubject(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/questions/${deleteTarget.id}`);
      setDeleteTarget(null);
      await load();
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
    {
      key: 'group',
      header: 'Kelompok (Mapel)',
      render: (row) => (
        <span>
          {row.group?.title ?? '—'}
          {row.group?.subject ? (
            <span className="text-xs text-muted"> · {row.group.subject.name}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'points',
      header: 'Poin',
      className: 'w-16',
      render: (row) => <span>{row.points}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => {
        const groupStatus = groupById.get(row.group?.id)?.status;
        return <Badge tone={groupStatusTone(groupStatus)}>{groupStatusLabel(groupStatus)}</Badge>;
      },
    },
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
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Manajemen Soal"
        description="Kelola bank soal dan siapkan materi penilaian yang berkualitas."
        actions={
          <>
            <Button variant="secondary" onClick={downloadTemplate} loading={downloading}>
              <Icon name="download" size={17} />
              Template Soal
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Icon name="upload" size={17} />
              Import Soal
            </Button>
            <Button onClick={() => router.push('/questions/new')}>+ Tambah Soal</Button>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Input
          label="Cari pertanyaan"
          placeholder="Kata kunci pertanyaan"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          maxLength={LIMITS.search}
          trailing={<Icon name="search" size={18} />}
        />
        <div className="flex min-w-0 flex-col gap-[7px]">
          <span className="text-[13px] font-semibold text-ink">Mapel</span>
          <div className="flex items-center gap-2">
            <select
              value={subjectId}
              onChange={(event) => {
                setSubjectId(event.target.value);
                setGroupId('');
                setPage(1);
              }}
              className="min-h-[46px] min-w-0 flex-1 rounded-field border border-line bg-surface px-3 py-[11px] text-[13px] text-ink transition-colors focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
            >
              <option value="">Semua mapel</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              className="h-[46px] shrink-0"
              title="Buat mata pelajaran baru"
              onClick={() => {
                setSubjectError(null);
                setSubjectDialogOpen(true);
              }}
            >
              + Mapel
            </Button>
          </div>
        </div>
        <Select
          label="Kelompok soal"
          value={groupId}
          onChange={(event) => {
            setGroupId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua kelompok</option>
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
                  <Link href="/questions/new">
                    <Button>+ Tambah Soal</Button>
                  </Link>
                }
              />
            }
          />
          {meta ? <Pagination meta={meta} onPage={setPage} /> : null}
          <p className="text-xs text-muted">
            {meta?.total ?? visibleRows.length} soal
            {groupId ? ` · ${groupById.get(Number(groupId))?.title ?? ''}` : ''}
            {meta?.activeCount !== undefined && meta?.draftCount !== undefined
              ? ` · ${meta.activeCount} aktif · ${meta.draftCount} draft`
              : ''}
          </p>
        </div>
      )}

      <ImportQuestionsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        groups={groups}
        onImported={() => void load()}
      />
      <QuestionDetailModal questionId={detailId} onClose={() => setDetailId(null)} />

      <Modal
        open={subjectDialogOpen}
        onClose={() => setSubjectDialogOpen(false)}
        title="Buat Mata Pelajaran"
        description="Mapel dipakai untuk mengelompokkan bank soal dan jenis ujian."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSubjectDialogOpen(false)} disabled={savingSubject}>
              Batal
            </Button>
            <Button onClick={createSubject} loading={savingSubject}>
              Simpan Mapel
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            label="Nama mata pelajaran"
            value={newSubjectName}
            onChange={(event) => {
              setNewSubjectName(event.target.value);
              setSubjectError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void createSubject();
            }}
            placeholder="mis. Matematika, Bahasa Indonesia"
            maxLength={LIMITS.subjectName}
            error={subjectError ?? undefined}
          />
          <p className="text-xs text-muted">
            Setelah dibuat, pilih mapel ini saat membuat kelompok soal baru atau impor soal agar
            ujian otomatis terkelompok per mata pelajaran.
          </p>
        </div>
      </Modal>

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
