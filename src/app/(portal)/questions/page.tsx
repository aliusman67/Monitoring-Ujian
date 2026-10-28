'use client';

/**
 * Bank Soal — group-first: tab utama "Judul Ujian" berisi daftar kelompok soal
 * (klik judul → halaman soal dalam kelompok itu); tab "Semua Soal" menjaga list
 * datar lama (pencarian lintas kelompok). Pembuatan/ubah/arsip/hapus judul
 * ujian memakai POST/PATCH/DELETE /api/question-groups (Ubah/Hapus hanya untuk
 * pembuatnya atau admin).
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { ConfirmModal } from '@/components/portal/ConfirmModal';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { AllQuestionsPanel } from '@/components/questions/AllQuestionsPanel';
import { GroupFormModal } from '@/components/questions/GroupFormModal';
import { ImportQuestionsModal } from '@/components/questions/ImportQuestionsModal';
import { SubjectCreateModal } from '@/components/questions/SubjectCreateModal';
import type { QuestionGroup } from '@/components/questions/types';
import { ApiRequestError, api, apiDownload, saveBlob, type PageMeta } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const PER_PAGE = 10;

const TABS: Array<{ key: string; label: string }> = [
  { key: 'groups', label: 'Judul Ujian' },
  { key: 'questions', label: 'Semua Soal' },
];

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

interface Me {
  id: number;
  role: string;
}

function QuestionsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = searchParams.get('view') === 'questions' ? 'questions' : 'groups';

  const [rows, setRows] = useState<QuestionGroup[]>([]);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  /** Opsi filter/impor (list penuh, bukan halaman tabel). */
  const [optionGroups, setOptionGroups] = useState<QuestionGroup[]>([]);
  const [me, setMe] = useState<Me | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importToken, setImportToken] = useState(0);
  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false);
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<QuestionGroup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionGroup | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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
        const [subjectsResult, optionGroupsResult, meResult] = await Promise.all([
          api.get<Array<{ id: number; name: string }>>('/api/subjects'),
          api.get<QuestionGroup[]>('/api/question-groups', { page: 1, perPage: 100 }),
          api.get<Me>('/api/auth/me'),
        ]);
        if (cancelled) return;
        setSubjects(Array.isArray(subjectsResult.data) ? subjectsResult.data : []);
        setOptionGroups(Array.isArray(optionGroupsResult.data) ? optionGroupsResult.data : []);
        setMe({ id: meResult.data.id, role: meResult.data.role });
      } catch {
        if (!cancelled) {
          setSubjects([]);
          setOptionGroups([]);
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
      const result = await api.get<QuestionGroup[]>('/api/question-groups', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        subjectId: subjectId || undefined,
        status: status || undefined,
      });
      setRows(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta ?? null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat daftar judul ujian.');
    } finally {
      setLoading(false);
    }
  }, [page, search, subjectId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function canManage(group: QuestionGroup): boolean {
    if (!me) return false;
    return me.role === 'admin' || group.creator?.id === me.id;
  }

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

  async function confirmDeleteGroup() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/api/question-groups/${deleteTarget.id}`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      // Server menolak 409 bila kelompok masih berisi soal — arahkan ke arsip.
      setDeleteError(
        err instanceof ApiRequestError
          ? err.body.message
          : 'Gagal menghapus judul ujian. Coba lagi.',
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const columns: Array<Column<QuestionGroup>> = useMemo(
    () => [
      {
        key: 'no',
        header: 'No',
        className: 'w-12',
        render: (row) => (
          <span>{rows.indexOf(row) + 1 + ((meta?.page ?? page) - 1) * PER_PAGE}</span>
        ),
      },
      {
        key: 'title',
        header: 'Judul Ujian',
        render: (row) => (
          <div className="flex max-w-[420px] flex-col">
            <span className="text-[13px] font-semibold text-ink">{row.title}</span>
            {row.description ? (
              <span className="truncate text-xs text-muted">{row.description}</span>
            ) : null}
          </div>
        ),
      },
      {
        key: 'subject',
        header: 'Mapel',
        render: (row) => <span>{row.subject?.name ?? 'Tanpa Mapel'}</span>,
      },
      {
        key: 'count',
        header: 'Jumlah Soal',
        className: 'w-28',
        render: (row) => <span>{row.questionCount ?? 0} soal</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <Badge tone={groupStatusTone(row.status)}>{groupStatusLabel(row.status)}</Badge>,
      },
      {
        key: 'actions',
        header: 'Aksi',
        render: (row) => (
          <div
            className="flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-primary"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="hover:underline"
              onClick={() => router.push(`/questions/group/${row.id}`)}
            >
              Buka
            </button>
            {canManage(row) ? (
              <>
                <span className="text-muted">·</span>
                <button
                  type="button"
                  className="hover:underline"
                  onClick={() => {
                    setEditingGroup(row);
                    setGroupFormOpen(true);
                  }}
                >
                  Ubah
                </button>
                <span className="text-muted">·</span>
                <button
                  type="button"
                  className="text-danger hover:underline"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(row);
                  }}
                >
                  Hapus
                </button>
              </>
            ) : null}
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, meta, page, me, router],
  );

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Bank Soal"
        description="Kelola soal per judul ujian — saat membuat ujian, cukup pilih judulnya."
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
            {view === 'questions' ? (
              <Button onClick={() => router.push('/questions/new')}>+ Tambah Soal</Button>
            ) : (
              <Button
                onClick={() => {
                  setEditingGroup(null);
                  setGroupFormOpen(true);
                }}
              >
                + Buat Judul Ujian
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tampilan bank soal">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={view === tab.key}
            onClick={() =>
              router.replace(tab.key === 'questions' ? '/questions?view=questions' : '/questions')
            }
            className={cn(
              'rounded-field px-4 py-2.5 text-[13px] font-semibold transition-colors',
              view === tab.key
                ? 'bg-primary-soft text-primary-strong'
                : 'border border-line bg-surface text-muted hover:bg-surface-soft',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {view === 'questions' ? (
        <AllQuestionsPanel
          groups={optionGroups}
          subjects={subjects}
          reloadToken={importToken}
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_260px_200px]">
            <Input
              label="Cari judul ujian"
              placeholder="Kata kunci judul"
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
                  onClick={() => setSubjectDialogOpen(true)}
                >
                  + Mapel
                </Button>
              </div>
            </div>
            <Select
              label="Status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Semua status</option>
              <option value="active">Aktif</option>
              <option value="archived">Arsip</option>
            </Select>
          </div>

          {deleteError ? <Callout tone="warning">{deleteError}</Callout> : null}

          {error ? (
            <EmptyState
              title="Gagal memuat judul ujian"
              description={error}
              action={
                <Button variant="secondary" onClick={() => void load()}>
                  Coba lagi
                </Button>
              }
            />
          ) : loading ? (
            <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
              Memuat judul ujian…
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <DataTable
                columns={columns}
                rows={rows}
                rowKey={(row) => row.id}
                onRowClick={(row) => router.push(`/questions/group/${row.id}`)}
                empty={
                  <EmptyState
                    title="Belum ada judul ujian"
                    description="Buat judul ujian terlebih dahulu, lalu tambahkan soal ke dalamnya."
                    action={
                      <Button
                        onClick={() => {
                          setEditingGroup(null);
                          setGroupFormOpen(true);
                        }}
                      >
                        + Buat Judul Ujian
                      </Button>
                    }
                  />
                }
              />
              {meta ? <Pagination meta={meta} onPage={setPage} /> : null}
              <p className="text-xs text-muted">{meta?.total ?? rows.length} judul ujian</p>
            </div>
          )}
        </>
      )}

      <ImportQuestionsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        groups={optionGroups}
        onImported={() => {
          setImportToken((token) => token + 1);
          if (view !== 'questions') void load();
        }}
      />
      <SubjectCreateModal
        open={subjectDialogOpen}
        onClose={() => setSubjectDialogOpen(false)}
        onCreated={(subject) =>
          setSubjects((current) =>
            current.some((item) => item.id === subject.id)
              ? current
              : [...current, subject].sort((a, b) => a.name.localeCompare(b.name, 'id')),
          )
        }
      />
      <GroupFormModal
        open={groupFormOpen}
        onClose={() => setGroupFormOpen(false)}
        subjects={subjects}
        group={editingGroup}
        onSaved={(group) => {
          setGroupFormOpen(false);
          if (editingGroup) {
            void load();
            setOptionGroups((current) =>
              current.map((item) => (item.id === group.id ? { ...item, ...group } : item)),
            );
          } else {
            router.push(`/questions/group/${group.id}`);
          }
        }}
      />
      <ConfirmModal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteGroup}
        title="Hapus Judul Ujian"
        description={
          deleteTarget
            ? `"${deleteTarget.title}" akan dihapus. Hanya judul ujian kosong yang dapat dihapus — jika masih berisi soal, arsipkan sebagai gantinya. Lanjutkan?`
            : ''
        }
        confirmLabel="Hapus"
        busy={deleting}
      />
    </div>
  );
}

export default function QuestionsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-sm text-muted">Memuat bank soal…</div>
      }
    >
      <QuestionsPageInner />
    </Suspense>
  );
}
