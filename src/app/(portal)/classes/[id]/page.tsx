'use client';

/**
 * Detail Kelas — slicing Figma 5:2467: panel metadata (4 blok informasi),
 * daftar siswa + pencarian, aksi tambah/keluarkan siswa, dan edit kelas
 * (dialog 5:2305). Kontrak: GET/POST/DELETE /api/classes/{id}/students.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/portal/ConfirmModal';
import { ErrorPanel, LoadingPanel } from '@/components/portal/Feedback';
import { PageHeader } from '@/components/portal/PageHeader';
import { api } from '@/lib/api-client';
import { ClassFormDialog, type AcademicYear, type ClassRow } from '../ClassFormDialog';

interface RosterStudent {
  siswaId: number;
  userId: number;
  nis: string;
  name: string;
  gender: string | null;
}

interface Candidate {
  id: number;
  name: string;
  nis: string | null;
}

const GENDER_LABEL: Record<string, string> = { male: 'Laki-laki', female: 'Perempuan', L: 'Laki-laki', P: 'Perempuan' };

function genderLabel(gender: string | null): string {
  if (!gender) return '—';
  return GENDER_LABEL[gender] ?? gender;
}

export default function ClassDetailPage() {
  const params = useParams<{ id: string }>();
  const classId = Number(params?.id);

  const [klass, setKlass] = useState<ClassRow | null>(null);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [students, setStudents] = useState<RosterStudent[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [candidateBusy, setCandidateBusy] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<RosterStudent | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Tidak ada GET /api/classes/{id}; ambil dari daftar lalu cari lokal.
      const [classesRes, rosterRes] = await Promise.all([
        api.get<ClassRow[]>('/api/classes', { perPage: 100 }),
        api.get<RosterStudent[]>(`/api/classes/${classId}/students`),
      ]);
      setKlass(classesRes.data.find((row) => row.id === classId) ?? null);
      setStudents(rosterRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail kelas.');
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    if (Number.isFinite(classId)) void load();
  }, [classId, load]);

  useEffect(() => {
    api
      .get<AcademicYear[]>('/api/academic-years')
      .then(({ data }) => setYears(data))
      .catch(() => setYears([]));
  }, []);

  async function openAddDialog() {
    setAddOpen(true);
    setAddError(null);
    setSelected(new Set());
    setCandidateSearch('');
    setCandidateBusy(true);
    try {
      const { data } = await api.get<Candidate[]>('/api/users', { role: 'siswa', perPage: 100 });
      setCandidates(data);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Gagal memuat daftar siswa.');
      setCandidates([]);
    } finally {
      setCandidateBusy(false);
    }
  }

  async function addSelected() {
    if (selected.size === 0) return;
    setAddBusy(true);
    setAddError(null);
    try {
      await api.post(`/api/classes/${classId}/students`, { studentIds: [...selected] });
      setAddOpen(false);
      await load();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Gagal menambah siswa ke kelas.');
    } finally {
      setAddBusy(false);
    }
  }

  async function removeStudent() {
    if (!removing) return;
    setRemoveBusy(true);
    try {
      await api.delete(`/api/classes/${classId}/students?studentId=${removing.siswaId}`);
      setRemoving(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengeluarkan siswa.');
      setRemoving(null);
    } finally {
      setRemoveBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.name.toLowerCase().includes(q) || (s.nis ?? '').toLowerCase().includes(q));
  }, [students, search]);

  const availableCandidates = useMemo(() => {
    const enrolled = new Set(students.map((s) => s.userId));
    const q = candidateSearch.trim().toLowerCase();
    return candidates.filter(
      (c) =>
        !enrolled.has(c.id) &&
        (!q || c.name.toLowerCase().includes(q) || (c.nis ?? '').toLowerCase().includes(q)),
    );
  }, [candidates, students, candidateSearch]);

  const columns: Array<Column<RosterStudent>> = [
    {
      key: 'name',
      header: 'Nama Siswa',
      render: (row) => <p className="text-[13px] font-semibold text-ink">{row.name}</p>,
    },
    {
      key: 'nis',
      header: 'NIS',
      className: 'w-[151px]',
      render: (row) => <span className="text-[13px] text-ink">{row.nis || '—'}</span>,
    },
    {
      key: 'gender',
      header: 'Jenis Kelamin',
      className: 'w-[130px]',
      render: (row) => <Badge tone="neutral">{genderLabel(row.gender)}</Badge>,
    },
    {
      key: 'actions',
      header: 'Aksi',
      className: 'w-[120px]',
      render: (row) => (
        <button
          type="button"
          onClick={() => setRemoving(row)}
          className="text-xs font-semibold text-danger hover:underline"
        >
          Keluarkan
        </button>
      ),
    },
  ];

  const maleCount = students.filter((s) => /male|^L$/i.test(s.gender ?? '')).length;
  const femaleCount = students.filter((s) => /female|^P$/i.test(s.gender ?? '')).length;

  return (
    <div className="flex w-full flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={klass?.name ?? 'Detail Kelas'}
        description={
          <span className="inline-flex items-center gap-2">
            <Link href="/classes" className="text-primary hover:underline">
              ← Manajemen Kelas
            </Link>
            <span>· Daftar siswa dan metadata kelas</span>
          </span>
        }
        actions={
          <Button variant="secondary" onClick={() => setEditOpen(true)} disabled={!klass}>
            <img src="/icons/pencil.svg" alt="" width={16} height={16} />
            Edit Kelas
          </Button>
        }
      />

      {loading ? <LoadingPanel /> : null}
      {!loading && error ? <ErrorPanel message={error} onRetry={load} /> : null}

      {!loading && !error && klass ? (
        <>
          <Card className="grid w-full grid-cols-2 gap-6 p-6 max-md:grid-cols-1">
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Status</p>
              {klass.status === 'active' ? <Badge tone="primary">Aktif</Badge> : <Badge tone="neutral">Nonaktif</Badge>}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Tahun Ajaran</p>
              <p className="text-[13px] font-semibold text-ink">{klass.academicYear?.name ?? '—'}</p>
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Jumlah Siswa</p>
              <p className="text-[13px] font-semibold text-ink">{students.length}</p>
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Komposisi</p>
              <p className="text-[13px] font-semibold text-ink">
                {maleCount} laki-laki · {femaleCount} perempuan
              </p>
            </div>
          </Card>

          <div className="flex w-full flex-col gap-4 overflow-clip">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="w-[360px] max-w-full">
                <Input
                  label="Pencarian siswa"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nama atau NIS"
                  trailing={<img src="/icons/search.svg" alt="" width={18} height={18} className="shrink-0" />}
                />
              </div>
              <Button onClick={() => void openAddDialog()}>+ Tambah Siswa</Button>
            </div>
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(row) => row.siswaId}
              empty={
                <EmptyState
                  title="Belum ada siswa di kelas ini"
                  description="Tambahkan siswa aktif dari daftar akun sekolah."
                  action={<Button onClick={() => void openAddDialog()}>+ Tambah Siswa</Button>}
                />
              }
            />
            <p className="text-xs text-muted">
              Menampilkan {filtered.length} dari {students.length} siswa.
            </p>
          </div>
        </>
      ) : null}

      {!loading && !error && !klass ? (
        <EmptyState
          title="Kelas tidak ditemukan"
          description="Kelas mungkin telah dihapus. Kembali ke daftar kelas."
          action={
            <Link href="/classes">
              <Button variant="secondary">Kembali ke Manajemen Kelas</Button>
            </Link>
          }
        />
      ) : null}

      <ClassFormDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        editing={klass}
        years={years}
        defaultYearId={klass?.academicYear?.id ?? null}
        onSaved={load}
      />

      <ConfirmModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => void removeStudent()}
        busy={removeBusy}
        title="Keluarkan siswa?"
        description={removing ? `"${removing.name}" akan dikeluarkan dari kelas ini; akun siswa tetap ada.` : ''}
        confirmLabel="Keluarkan"
      />

      {/* Dialog tambah siswa (multi-pilih) */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah Siswa ke Kelas"
        description="Pilih satu atau beberapa siswa aktif untuk ditambahkan."
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)} disabled={addBusy}>
              Batal
            </Button>
            <Button type="button" onClick={() => void addSelected()} loading={addBusy} disabled={selected.size === 0}>
              Tambah ({selected.size})
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input
            label="Cari siswa"
            value={candidateSearch}
            onChange={(e) => setCandidateSearch(e.target.value)}
            placeholder="Nama atau NIS"
            trailing={<img src="/icons/search.svg" alt="" width={18} height={18} className="shrink-0" />}
          />
          {candidateBusy ? <LoadingPanel label="Memuat daftar siswa…" /> : null}
          {!candidateBusy && availableCandidates.length === 0 ? (
            <p className="text-[13px] text-muted">Tidak ada siswa yang tersedia (semua sudah masuk kelas ini).</p>
          ) : null}
          {!candidateBusy && availableCandidates.length > 0 ? (
            <ul className="flex max-h-[40vh] flex-col gap-1 overflow-y-auto">
              {availableCandidates.map((candidate) => {
                const checked = selected.has(candidate.id);
                return (
                  <li key={candidate.id}>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-field border px-4 py-2.5 text-[13px] transition-colors ${
                        checked ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-soft'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (next.has(candidate.id)) next.delete(candidate.id);
                            else next.add(candidate.id);
                            return next;
                          });
                        }}
                        className="size-4 accent-primary"
                      />
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink">{candidate.name}</span>
                      <span className="text-muted">{candidate.nis ?? '—'}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {addError ? <p className="rounded-field bg-danger-soft px-4 py-3 text-[13px] text-danger">{addError}</p> : null}
        </div>
      </Modal>
    </div>
  );
}
