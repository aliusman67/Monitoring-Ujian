'use client';

/**
 * Manajemen Kelas — slicing Figma 5:1899 / 5:2030. Daftar kelas dengan
 * pencarian + filter tahun ajaran, panel tahun ajaran (tambah & aktifkan),
 * dan dialog tambah (tunggal/batch) / edit kelas.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { ErrorPanel, LoadingPanel } from '@/components/portal/Feedback';
import { PageHeader } from '@/components/portal/PageHeader';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { ClassFormDialog, type AcademicYear, type ClassRow } from './ClassFormDialog';

const PER_PAGE = 10;

export default function ClassesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [meta, setMeta] = useState({ page: 1, perPage: PER_PAGE, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClassRow | null>(null);
  const [newYearName, setNewYearName] = useState('');
  const [yearBusy, setYearBusy] = useState(false);
  const [yearError, setYearError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<ClassRow[]>('/api/classes', {
        page,
        perPage: PER_PAGE,
        search: search || undefined,
        academicYearId: yearFilter || undefined,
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
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar kelas.');
    } finally {
      setLoading(false);
    }
  }, [page, search, yearFilter]);

  const loadYears = useCallback(async () => {
    try {
      const { data } = await api.get<AcademicYear[]>('/api/academic-years');
      setYears(data);
    } catch {
      setYears([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadYears();
  }, [loadYears]);

  function onSearchChange(value: string) {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearch(value);
      setPage(1);
    }, 350);
  }

  async function addYear(event: React.FormEvent) {
    event.preventDefault();
    setYearBusy(true);
    setYearError(null);
    try {
      await api.post('/api/academic-years', { name: newYearName.trim() });
      setNewYearName('');
      await loadYears();
    } catch (err) {
      setYearError(err instanceof Error ? err.message : 'Gagal menambah tahun ajaran.');
    } finally {
      setYearBusy(false);
    }
  }

  async function activateYear(id: number) {
    setYearBusy(true);
    setYearError(null);
    try {
      await api.patch(`/api/academic-years/${id}/activate`, {});
      await Promise.all([loadYears(), load()]);
    } catch (err) {
      setYearError(err instanceof Error ? err.message : 'Gagal mengaktifkan tahun ajaran.');
    } finally {
      setYearBusy(false);
    }
  }

  const columns: Array<Column<ClassRow>> = [
    {
      key: 'name',
      header: 'Nama Kelas',
      className: 'w-[220px]',
      render: (row) => (
        <div className="flex flex-col">
          <p className="text-[13px] font-semibold text-ink">{row.name}</p>
          <p className="text-xs text-muted">Detail &amp; roster siswa</p>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Siswa',
      className: 'w-[90px]',
      render: (row) => <span className="text-[13px] text-ink">{row.studentCount}</span>,
    },
    {
      key: 'year',
      header: 'Tahun Ajaran',
      className: 'w-[150px]',
      render: (row) => <span className="text-[13px] text-ink">{row.academicYear?.name ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      className: 'w-[110px]',
      render: (row) =>
        row.status === 'active' ? <Badge tone="primary">Aktif</Badge> : <Badge tone="neutral">Nonaktif</Badge>,
    },
    {
      key: 'actions',
      header: 'Aksi',
      className: 'w-[154px]',
      render: (row) => (
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditing(row);
              setFormOpen(true);
            }}
            className="font-semibold text-primary hover:underline"
          >
            Edit
          </button>
          <span className="text-muted">·</span>
          <Link
            href={`/classes/${row.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-semibold text-primary hover:underline"
          >
            Detail
          </Link>
        </div>
      ),
    },
  ];

  const activeYear = years.find((year) => year.isActive) ?? null;

  return (
    <div className="flex w-full flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Manajemen Kelas"
        description="Kelola rombel dan tahun ajaran untuk seluruh kegiatan ujian."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            + Tambah Kelas
          </Button>
        }
      />

      {/* Filter */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-[360px] max-w-full">
          <Input
            label="Cari kelas"
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="contoh: X IPA"
            maxLength={LIMITS.search}
            trailing={<img src="/icons/search.svg" alt="" width={18} height={18} className="shrink-0" />}
          />
        </div>
        <div className="w-[240px] max-w-full">
          <Select label="Tahun ajaran" value={yearFilter} onChange={(e) => { setYearFilter(e.target.value); setPage(1); }}>
            <option value="">Semua tahun ajaran</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
              </option>
            ))}
          </Select>
        </div>
        <p className="pb-3 text-[13px] text-muted">
          {meta.total} kelas{activeYear ? ` · Tahun ajaran aktif: ${activeYear.name}` : ''}
        </p>
      </div>

      {loading ? <LoadingPanel /> : null}
      {!loading && error ? <ErrorPanel message={error} onRetry={load} /> : null}

      {!loading && !error ? (
        <div className="flex w-full items-start gap-6 max-lg:flex-col">
          <div className="flex min-w-0 flex-[2_1_0] flex-col gap-4">
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              onRowClick={(row) => router.push(`/classes/${row.id}`)}
              empty={
                <EmptyState
                  title="Belum ada kelas"
                  description="Buat kelas satu per satu atau sekaligus (batch) untuk satu tahun ajaran."
                  action={<Button onClick={() => { setEditing(null); setFormOpen(true); }}>+ Tambah Kelas</Button>}
                />
              }
            />
            <Pagination meta={meta} onPage={setPage} />
          </div>

          {/* Panel tahun ajaran */}
          <Card className="w-[340px] max-w-full shrink-0 max-lg:w-full">
            <CardHeader title="Tahun Ajaran" description="Aktifkan satu tahun ajaran untuk ujian berjalan." />
            <div className="flex flex-col gap-4 p-5">
              <form onSubmit={addYear} className="flex flex-col gap-3">
                <Input
                  label="Tahun ajaran baru"
                  value={newYearName}
                  onChange={(e) => setNewYearName(e.target.value)}
                  placeholder="contoh: 2027/2028"
                  maxLength={LIMITS.academicYearName}
                  required
                />
                <Button type="submit" size="sm" variant="secondary" loading={yearBusy} disabled={!newYearName.trim()}>
                  Tambah
                </Button>
              </form>
              {yearError ? <p className="text-xs text-danger">{yearError}</p> : null}
              <ul className="flex flex-col gap-2">
                {years.length === 0 ? <li className="text-[13px] text-muted">Belum ada tahun ajaran.</li> : null}
                {years.map((year) => (
                  <li
                    key={year.id}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-field border border-line bg-surface-soft px-4 py-3',
                      year.isActive && 'border-primary bg-primary-soft',
                    )}
                  >
                    <div className="flex min-w-0 flex-col">
                      <p className="truncate text-[13px] font-semibold text-ink">{year.name}</p>
                      <p className="text-xs text-muted">{year.classCount} kelas</p>
                    </div>
                    {year.isActive ? (
                      <Badge tone="primary">Aktif</Badge>
                    ) : (
                      <Button size="sm" variant="secondary" disabled={yearBusy} onClick={() => void activateYear(year.id)}>
                        Aktifkan
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </div>
      ) : null}

      <ClassFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        years={years}
        defaultYearId={activeYear?.id ?? years[0]?.id ?? null}
        onSaved={() => {
          void load();
          void loadYears();
        }}
      />
    </div>
  );
}
