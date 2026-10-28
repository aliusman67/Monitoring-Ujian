'use client';

/**
 * Detail "judul ujian" (QuestionGroup): header ringkasan + aksi kelola
 * (Tambah Soal dengan kelompok terpilih, Import ke kelompok ini, Ubah,
 * Arsipkan/Aktifkan, Hapus — gated pembuat/admin) dan badan list soal dalam
 * kelompok (AllQuestionsPanel lockedGroupId).
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmModal } from '@/components/portal/ConfirmModal';
import { Icon } from '@/components/quiz/Icon';
import { PageHeader } from '@/components/quiz/PageHeader';
import { AllQuestionsPanel } from '@/components/questions/AllQuestionsPanel';
import { GroupFormModal } from '@/components/questions/GroupFormModal';
import { ImportQuestionsModal } from '@/components/questions/ImportQuestionsModal';
import type { QuestionGroup } from '@/components/questions/types';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';

interface Me {
  id: number;
  role: string;
}

export default function QuestionGroupPage() {
  const router = useRouter();
  const params = useParams<{ groupId: string }>();
  const groupId = Number(params?.groupId);

  const [group, setGroup] = useState<QuestionGroup | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [optionGroups, setOptionGroups] = useState<QuestionGroup[]>([]);
  const [me, setMe] = useState<Me | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importToken, setImportToken] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadGroup = useCallback(async () => {
    if (!Number.isFinite(groupId)) return;
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<QuestionGroup>(`/api/question-groups/${groupId}`);
      setGroup(data);
      setNotFound(false);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setNotFound(true);
      } else {
        setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat judul ujian.');
      }
    } finally {
      setLoading(false);
    }
  }, [groupId]);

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
    void loadGroup();
    return () => {
      cancelled = true;
    };
  }, [loadGroup]);

  if (!Number.isFinite(groupId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Judul ujian tidak ditemukan" description="Tautan tidak valid." />
      </div>
    );
  }

  const canManage =
    !!me && !!group && (me.role === 'admin' || group.creator?.id === me.id);

  async function toggleStatus() {
    if (!group) return;
    setTogglingStatus(true);
    setActionError(null);
    try {
      const { data } = await api.patch<QuestionGroup>(`/api/question-groups/${group.id}`, {
        status: group.status === 'active' ? 'archived' : 'active',
      });
      setGroup({ ...group, ...data });
    } catch (err) {
      setActionError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal mengubah status judul ujian.',
      );
    } finally {
      setTogglingStatus(false);
    }
  }

  async function confirmDeleteGroup() {
    if (!group) return;
    setDeleting(true);
    setActionError(null);
    try {
      await api.delete(`/api/question-groups/${group.id}`);
      router.push('/questions');
    } catch (err) {
      // Server menolak 409 bila masih berisi soal — arahkan arsipkan/hapus soalnya.
      setActionError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal menghapus judul ujian.',
      );
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  async function downloadTemplate() {
    setDownloading(true);
    try {
      const blob = await apiDownload('/api/questions/template');
      saveBlob(blob, 'template-soal.xlsx');
    } catch (err) {
      setActionError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengunduh template.');
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="p-6 lg:p-8">
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat judul ujian…
        </div>
      </div>
    );
  }

  if (notFound || !group) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <EmptyState
          title={notFound ? 'Judul ujian tidak ditemukan' : 'Gagal memuat judul ujian'}
          description={notFound ? 'Judul ujian mungkin sudah dihapus.' : (error ?? 'Coba lagi nanti.')}
          action={
            notFound ? (
              <Link href="/questions">
                <Button variant="secondary">Kembali ke Bank Soal</Button>
              </Link>
            ) : (
              <Button variant="secondary" onClick={() => void loadGroup()}>
                Coba lagi
              </Button>
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title={group.title}
        description={
          <Link href="/questions" className="hover:underline">
            Bank Soal
          </Link>
        }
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
            <Button onClick={() => router.push(`/questions/new?groupId=${group.id}`)}>
              + Tambah Soal
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone="neutral">{group.subject?.name ?? 'Tanpa Mapel'}</Badge>
        <Badge tone={group.status === 'active' ? 'primary' : 'neutral'}>
          {group.status === 'active' ? 'Aktif' : 'Arsip'}
        </Badge>
        <Badge tone="info">{group.questionCount ?? 0} soal</Badge>
        {group.creator ? <span>Dibuat oleh {group.creator.name}</span> : null}
        {canManage ? (
          <span className="ml-auto flex flex-wrap items-center gap-1 text-xs font-semibold text-primary">
            <button
              type="button"
              className="hover:underline"
              onClick={() => setEditOpen(true)}
            >
              Ubah
            </button>
            <span className="text-muted">·</span>
            <button
              type="button"
              className="hover:underline disabled:opacity-50"
              disabled={togglingStatus}
              onClick={() => void toggleStatus()}
            >
              {group.status === 'active' ? 'Arsipkan' : 'Aktifkan'}
            </button>
            <span className="text-muted">·</span>
            <button
              type="button"
              className="text-danger hover:underline"
              onClick={() => {
                setActionError(null);
                setDeleteOpen(true);
              }}
            >
              Hapus
            </button>
          </span>
        ) : null}
      </div>

      {group.description ? (
        <p className="max-w-2xl text-[13px] text-muted">{group.description}</p>
      ) : null}

      {actionError ? <Callout tone="warning">{actionError}</Callout> : null}

      <AllQuestionsPanel
        groups={optionGroups}
        subjects={subjects}
        lockedGroupId={group.id}
        reloadToken={importToken}
        onMutated={loadGroup}
      />

      <ImportQuestionsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        groups={optionGroups.length ? optionGroups : [group]}
        initialGroupId={group.id}
        onImported={() => {
          setImportToken((token) => token + 1);
          void loadGroup();
        }}
      />
      <GroupFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        subjects={subjects}
        group={group}
        onSaved={(updated) => {
          setEditOpen(false);
          setGroup({ ...group, ...updated });
        }}
      />
      <ConfirmModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={confirmDeleteGroup}
        title="Hapus Judul Ujian"
        description={`"${group.title}" akan dihapus. Hanya judul ujian kosong yang dapat dihapus — jika masih berisi soal, arsipkan sebagai gantinya. Lanjutkan?`}
        confirmLabel="Hapus"
        busy={deleting}
      />
    </div>
  );
}
