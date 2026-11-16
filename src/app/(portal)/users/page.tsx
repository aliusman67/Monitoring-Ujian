'use client';

/**
 * Manajemen Pengguna — slicing Figma 5:548. Daftar via GET /api/users dengan
 * pencarian, filter role, dan paginasi dari meta; dialog tambah/edit per role
 * serta dialog impor (5:1715).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { Button } from '@/components/ui/Button';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { ConfirmModal } from '@/components/portal/ConfirmModal';
import { ErrorPanel, LoadingPanel } from '@/components/portal/Feedback';
import { PageHeader } from '@/components/portal/PageHeader';
import { RoleBadge } from '@/components/portal/RoleBadge';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { ImportUsersDialog } from './ImportUsersDialog';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { UserFormDialog, type UserPayload } from './UserFormDialog';

const PER_PAGE = 10;

const ROLE_TABS = [
  { value: '', label: 'Semua' },
  { value: 'admin', label: 'Admin' },
  { value: 'guru', label: 'Guru' },
  { value: 'siswa', label: 'Siswa' },
];

export default function UsersPage() {
  const [rows, setRows] = useState<UserPayload[]>([]);
  const [meta, setMeta] = useState({ page: 1, perPage: PER_PAGE, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [role, setRole] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserPayload | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deactivating, setDeactivating] = useState<UserPayload | null>(null);
  const [deleting, setDeleting] = useState<UserPayload | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [resettingSession, setResettingSession] = useState<UserPayload | null>(null);
  const [exporting, setExporting] = useState(false);
  const [tempPasswordFor, setTempPasswordFor] = useState<UserPayload | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<UserPayload[]>('/api/users', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        role: role || undefined,
      });
      setRows(res.data);
      if (res.meta) {
        setMeta({
          page: res.meta.page,
          perPage: res.meta.perPage,
          total: res.meta.total,
          totalPages: res.meta.totalPages,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pengguna.');
    } finally {
      setLoading(false);
    }
  }, [page, role, search]);

  useEffect(() => {
    void load();
  }, [load]);

  function onSearchChange(value: string) {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearch(value);
      setPage(1);
    }, 350);
  }

  function openAdd() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(row: UserPayload) {
    setEditing(row);
    setFormOpen(true);
  }

  /** Satu sesi aktif per siswa: akhiri semua sesi agar siswa bisa login di perangkat lain. */
  async function resetSession(row: UserPayload) {
    setConfirmBusy(true);
    try {
      await api.post(`/api/users/${row.id}/reset-session`, {});
      setNotice(`Sesi login "${row.name}" telah direset.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset sesi login.');
    } finally {
      setConfirmBusy(false);
      setResettingSession(null);
    }
  }

  async function toggleStatus(row: UserPayload) {
    setConfirmBusy(true);
    try {
      if (row.status === 'active') {
        await api.delete(`/api/users/${row.id}`);
      } else {
        await api.patch(`/api/users/${row.id}`, { status: 'active' });
      }
      setDeactivating(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui status akun.');
      setDeactivating(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  /** Hapus permanen beserta riwayat ujian & kontennya (cascade — untuk data testing). */
  async function deleteUser(row: UserPayload) {
    setConfirmBusy(true);
    try {
      await api.delete(`/api/users/${row.id}?hard=true&cascade=true`);
      setNotice(`Pengguna "${row.name}" telah dihapus permanen.`);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal menghapus pengguna.');
      setDeleting(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  /**
   * Ekspor via server: SEMUA pengguna yang cocok filter aktif (role/tab &
   * pencarian), bukan hanya halaman yang tampil, dalam xlsx terhias.
   */
  async function exportUsers() {
    setExporting(true);
    setError(null);
    try {
      const blob = await apiDownload('/api/users/export', {
        role: role || undefined,
        search: search || undefined,
        format: 'xlsx',
      });
      saveBlob(blob, `pengguna-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengekspor data pengguna.');
    } finally {
      setExporting(false);
    }
  }

  const columns: Array<Column<UserPayload>> = [
    {
      key: 'name',
      header: 'Nama Lengkap',
      className: 'w-[165px]',
      render: (row) => (
        <div className="flex flex-col">
          <p className="text-[13px] font-semibold text-ink">{row.name}</p>
          <p className="text-xs text-muted">@{row.username}</p>
        </div>
      ),
    },
    {
      key: 'identity',
      header: 'NIP / NIS',
      className: 'w-[151px]',
      render: (row) => <span className="text-[13px] text-ink">{row.nip || row.nis || '—'}</span>,
    },
    {
      key: 'role',
      header: 'Role',
      className: 'w-[72px]',
      render: (row) => <RoleBadge role={row.role} />,
    },
    {
      key: 'email',
      header: 'Email',
      className: 'w-[204px]',
      render: (row) => <span className="text-[13px] text-ink">{row.email || '—'}</span>,
    },
    {
      key: 'classes',
      header: 'Kelas & Tahun Ajaran',
      className: 'w-[178px]',
      render: (row) => (
        <span className="text-[13px] text-ink">
          {row.classes && row.classes.length > 0 ? row.classes.map((c) => c.name).join(' · ') : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      className: 'w-[110px]',
      render: (row) =>
        row.status === 'active' ? <Badge tone="primary">Aktif</Badge> : <Badge tone="danger">Nonaktif</Badge>,
    },
    {
      key: 'actions',
      header: 'Aksi',
      className: 'w-[230px]',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <button type="button" onClick={() => openEdit(row)} className="font-semibold text-primary hover:underline">
            Edit
          </button>
          <span className="text-muted">·</span>
          {row.role === 'siswa' && row.status === 'active' ? (
            <>
              <button
                type="button"
                onClick={() => setResettingSession(row)}
                className="font-semibold text-primary hover:underline"
              >
                Reset sesi
              </button>
              <span className="text-muted">·</span>
            </>
          ) : null}
          {row.status === 'active' ? (
            <>
              <button
                type="button"
                onClick={() => setTempPasswordFor(row)}
                className="font-semibold text-primary hover:underline"
              >
                Password sementara
              </button>
              <span className="text-muted">·</span>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => setDeactivating(row)}
            className={cn('font-semibold hover:underline', row.status === 'active' ? 'text-danger' : 'text-primary')}
          >
            {row.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
          <span className="text-muted">·</span>
          <button
            type="button"
            onClick={() => setDeleting(row)}
            className="font-semibold text-danger hover:underline"
          >
            Hapus
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Manajemen Pengguna"
        description="Kelola akun dan akses seluruh warga sekolah."
        actions={
          <>
            <Button variant="secondary" onClick={() => void exportUsers()} loading={exporting}>
              <img src="/icons/download.svg" alt="" width={17} height={17} />
              Ekspor Excel
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <img src="/icons/upload.svg" alt="" width={17} height={17} />
              Impor
            </Button>
            <Button onClick={openAdd}>+ Tambah Pengguna Baru</Button>
          </>
        }
      />

      {/* Tab filter role — overflow-x-auto (bukan clip) agar tab terakhir
          tetap terjangkau dengan geser di layar sempit. */}
      <div className="flex items-start gap-2 overflow-x-auto pb-0.5">
        {ROLE_TABS.map((tab) => (
          <button
            key={tab.value || 'all'}
            type="button"
            onClick={() => {
              setRole(tab.value);
              setPage(1);
            }}
            className={cn(
              'overflow-clip rounded-field px-4 py-2.5 text-[13px] leading-[1.45] font-semibold transition-colors',
              role === tab.value ? 'bg-primary-soft text-primary-strong' : 'bg-surface text-muted hover:bg-surface-soft',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Pencarian + total */}
      <div className="flex flex-wrap items-end gap-6">
        <div className="w-[440px] max-w-full">
          <Input
            label="Cari pengguna"
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Nama, email, NIS, atau NIP"
            maxLength={LIMITS.search}
            trailing={<img src="/icons/search.svg" alt="" width={18} height={18} className="shrink-0" />}
          />
        </div>
        <p className="pb-3 text-[13px] leading-[1.45] whitespace-nowrap text-muted">
          {meta.total} pengguna
        </p>
      </div>

      {notice ? <p className="text-[13px] leading-[1.45] text-primary-strong">{notice}</p> : null}
      {loading ? <LoadingPanel /> : null}
      {!loading && error ? <ErrorPanel message={error} onRetry={load} /> : null}

      {!loading && !error ? (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            empty={
              <EmptyState
                title="Belum ada pengguna"
                description={search || role ? 'Ubah kata kunci atau filter role.' : 'Tambahkan pengguna baru atau impor dari Excel.'}
                action={<Button onClick={openAdd}>+ Tambah Pengguna Baru</Button>}
              />
            }
          />
          <Pagination meta={meta} onPage={setPage} />
          <p className="text-xs leading-[1.45] whitespace-nowrap text-muted">
            Akun nonaktif tidak dapat mengakses portal. Data ujian tetap tersimpan.
          </p>
        </>
      ) : null}

      <UserFormDialog open={formOpen} onClose={() => setFormOpen(false)} editing={editing} onSaved={load} />
      <ImportUsersDialog open={importOpen} onClose={() => setImportOpen(false)} onDone={load} />
      <TemporaryPasswordDialog user={tempPasswordFor} onClose={() => setTempPasswordFor(null)} />
      <ConfirmModal
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        onConfirm={() => deactivating && void toggleStatus(deactivating)}
        busy={confirmBusy}
        title={deactivating?.status === 'active' ? 'Nonaktifkan akun?' : 'Aktifkan akun?'}
        description={
          deactivating
            ? `Akun "${deactivating.name}" akan ${deactivating.status === 'active' ? 'dinonaktifkan dan tidak dapat masuk portal' : 'diaktifkan kembali'}. Data ujian tetap tersimpan.`
            : ''
        }
        confirmLabel={deactivating?.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
        confirmVariant={deactivating?.status === 'active' ? 'danger' : 'primary'}
      />
      <ConfirmModal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && void deleteUser(deleting)}
        busy={confirmBusy}
        title="Hapus pengguna beserta riwayatnya?"
        description={
          deleting
            ? `Akun "${deleting.name}" DIHAPUS PERMANEN bersama seluruh riwayatnya: nilai & riwayat ujian, dan untuk guru quiz serta kelompok soal buatannya (termasuk riwayat siswa lain di quiz tersebut). Tindakan ini tidak dapat dikembalikan.`
            : ''
        }
        confirmLabel="Hapus Permanen + Riwayat"
        confirmVariant="danger"
      />
      <ConfirmModal
        open={Boolean(resettingSession)}
        onClose={() => setResettingSession(null)}
        onConfirm={() => resettingSession && void resetSession(resettingSession)}
        busy={confirmBusy}
        title="Reset sesi login?"
        description={
          resettingSession
            ? `Semua sesi login "${resettingSession.name}" (web & aplikasi) akan diakhiri sehingga siswa dapat login kembali dari perangkat lain. Data ujian tidak berubah.`
            : ''
        }
        confirmLabel="Reset Sesi"
        confirmVariant="primary"
      />
    </div>
  );
}
