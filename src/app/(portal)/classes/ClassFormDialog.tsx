'use client';

/**
 * Dialog Tambah/Edit Kelas — slicing Figma 5:2030 (dialog "Tambah kelas":
 * satu isian teks + dua dropdown + catatan) dan 5:2305 ("Edit kelas").
 * Kontrak: POST /api/classes {name, academicYearId} atau batch
 * { classes: [{name, academicYearId}] }; PATCH /api/classes/{id}
 * {name?, status?}.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { ApiRequestError, api } from '@/lib/api-client';

export interface ClassRow {
  id: number;
  name: string;
  status: string;
  academicYear: { id: number; name: string };
  studentCount: number;
}

export interface AcademicYear {
  id: number;
  name: string;
  isActive: boolean;
  classCount: number;
}

const BATCH_SIZES = [1, 2, 3, 4, 5, 6];

export function ClassFormDialog({
  open,
  onClose,
  editing,
  years,
  defaultYearId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: ClassRow | null;
  years: AcademicYear[];
  defaultYearId: number | null;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [yearId, setYearId] = useState('');
  const [batch, setBatch] = useState('1');
  const [status, setStatus] = useState('active');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    setName(editing?.name ?? '');
    setYearId(editing ? String(editing.academicYear.id) : defaultYearId ? String(defaultYearId) : '');
    setBatch('1');
    setStatus(editing?.status ?? 'active');
  }, [open, editing, defaultYearId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/api/classes/${editing.id}`, { name, status });
      } else {
        const academicYearId = Number(yearId);
        const count = Number(batch);
        if (count > 1) {
          const base = name.trim().replace(/\s+\d+$/, '');
          await api.post('/api/classes', {
            classes: BATCH_SIZES.slice(0, count).map((i) => ({ name: `${base} ${i}`, academicYearId })),
          });
        } else {
          await api.post('/api/classes', { name, academicYearId });
        }
      }
      onSaved();
      onClose();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.body.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setFormError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Kelas' : 'Tambah Kelas'}
      description={
        editing
          ? 'Perbarui nama atau status kelas.'
          : 'Buat satu kelas atau beberapa rombel sekaligus dalam satu tahun ajaran.'
      }
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="class-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="class-form" onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <Input
          label="Nama Kelas *"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name ?? fieldErrors['classes.0.name']}
          maxLength={LIMITS.className}
          placeholder="contoh: X IPA 1"
          hint={
            !editing && Number(batch) > 1
              ? 'Angka di akhir diabaikan; rombel dibuat berurutan (nama 1, nama 2, …).'
              : undefined
          }
          required
        />

        {editing ? null : (
          <Select
            label="Tahun Ajaran *"
            value={yearId}
            onChange={(e) => setYearId(e.target.value)}
            error={fieldErrors.academicYearId}
            required
          >
            <option value="">Pilih tahun ajaran</option>
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name}
                {year.isActive ? ' (aktif)' : ''}
              </option>
            ))}
          </Select>
        )}

        {editing ? (
          <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </Select>
        ) : (
          <Select
            label="Jumlah Rombel"
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            hint="Pilih lebih dari 1 untuk membuat kelas berurutan sekaligus (batch)."
          >
            {BATCH_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} kelas
              </option>
            ))}
          </Select>
        )}

        {formError ? (
          <p className="rounded-field bg-danger-soft px-4 py-3 text-[13px] text-danger" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="flex items-start gap-3 overflow-clip rounded-field bg-canvas p-4">
          <MaskIcon src="/icons/info.svg" size={20} className="mt-0.5 text-muted" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm leading-[1.45] font-semibold text-muted">Kelas baru</p>
            <p className="text-[13px] leading-[1.45] text-ink">
              Kelas dibuat berstatus aktif dan langsung dapat diisi siswa dari halaman detail kelas.
            </p>
          </div>
        </div>
      </form>
    </Modal>
  );
}
