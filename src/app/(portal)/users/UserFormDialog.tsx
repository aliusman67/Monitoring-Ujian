'use client';

/**
 * Dialog Tambah/Edit Pengguna — slicing Figma 5:695 (Admin), 5:1002 (Guru),
 * 5:1191 (Siswa). Field dibedakan per role: siswa → NIS + Kelas,
 * guru/admin → NIP/NIK.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, PasswordInput, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { LIMITS } from '@/lib/form-limits';
import {
  AGAMA_VALUES,
  NIP_MESSAGE,
  NIP_PATTERN,
  NIS_MESSAGE,
  NIS_PATTERN,
  PASSWORD_HINT,
  validatePasswordPolicy,
} from '@/lib/validators/common';

export type UserRole = 'admin' | 'guru' | 'siswa';

export interface UserPayload {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: UserRole;
  status: string;
  nis?: string | null;
  nip?: string | null;
  classes?: Array<{ id: number; name: string }>;
  createdAt?: string;
}

const ROLES: Array<{ value: UserRole; label: string }> = [
  { value: 'admin', label: 'Admin' },
  { value: 'guru', label: 'Guru' },
  { value: 'siswa', label: 'Siswa' },
];

const ROLE_NOTE: Record<UserRole, { title: string; body: string }> = {
  admin: {
    title: 'Akses administrator',
    body: 'Admin dapat mengelola pengguna dan kelas sekolah.',
  },
  guru: {
    title: 'Akses portal guru',
    body: 'Guru dapat mengelola soal, kuis, dan hasil ujiannya.',
  },
  siswa: {
    title: 'Akses aplikasi siswa',
    body: 'Siswa hanya melihat kuis yang ditugaskan ke kelas atau akunnya.',
  },
};

interface ClassOption {
  id: number;
  name: string;
}

export function UserFormDialog({
  open,
  onClose,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: UserPayload | null;
  onSaved: () => void;
}) {
  const [role, setRole] = useState<UserRole>('admin');
  const [name, setName] = useState('');
  const [nip, setNip] = useState('');
  const [nis, setNis] = useState('');
  const [classId, setClassId] = useState('');
  const [agama, setAgama] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [classes, setClasses] = useState<ClassOption[]>([]);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    setRole(editing?.role ?? 'admin');
    setName(editing?.name ?? '');
    setNip(editing?.nip ?? '');
    setNis(editing?.nis ?? '');
    setClassId('');
    setAgama('');
    setPassword('');
  }, [open, editing]);

  // Baris list sengaja tidak memuat agama (data sensitif) — prefill form edit
  // diambil dari detail pengguna yang memang mengembalikannya.
  useEffect(() => {
    if (!open || !editing || editing.role !== 'siswa') return;
    const controller = new AbortController();
    api
      .get<{ agama?: string | null }>(`/api/users/${editing.id}`, undefined, controller.signal)
      .then(({ data }) => setAgama(data.agama ?? ''))
      .catch(() => setAgama(''));
    return () => controller.abort();
  }, [open, editing]);

  useEffect(() => {
    if (!open || role !== 'siswa') return;
    const controller = new AbortController();
    api
      .get<ClassOption[]>('/api/classes', { perPage: 100, status: 'active' }, controller.signal)
      .then(({ data }) => setClasses(data))
      .catch(() => setClasses([]));
    return () => controller.abort();
  }, [open, role]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    // Pengecekan klien dulu (NIS 4–10 digit, password policy) agar user tahu
    // pelanggaran tanpa round-trip 422; server tetap sumber kebenaran
    // (createUserSchema/updateUserSchema + passwordSchema).
    const localErrors: Record<string, string> = {};
    const nisValue = nis.trim();
    if (role === 'siswa' && (editing ? nisValue : true) && !NIS_PATTERN.test(nisValue)) {
      localErrors.nis = nisValue ? NIS_MESSAGE : 'NIS wajib untuk siswa';
    }
    const nipValue = nip.trim();
    if (role !== 'siswa' && (editing ? nipValue : true) && !NIP_PATTERN.test(nipValue)) {
      localErrors.nip = nipValue ? NIP_MESSAGE : 'NIP wajib untuk guru/admin';
    }
    if (password) {
      const pwdIssue = validatePasswordPolicy(password);
      if (pwdIssue) localErrors.password = pwdIssue;
    } else if (!editing) {
      localErrors.password = 'Password wajib diisi';
    }
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const body: Record<string, unknown> = { name };
        if (role === 'siswa') {
          if (nis) body.nis = nis;
          if (classId) body.classId = Number(classId);
          body.agama = agama || null;
        } else if (nip) {
          body.nip = nip;
        }
        if (password) body.password = password;
        await api.patch(`/api/users/${editing.id}`, body);
      } else {
        const body: Record<string, unknown> = { role, name, password };
        if (role === 'siswa') {
          body.nis = nis;
          if (classId) body.classId = Number(classId);
          body.agama = agama || null;
        } else if (nip) {
          body.nip = nip;
        }
        await api.post('/api/users', body);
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

  const note = ROLE_NOTE[role];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Pengguna' : 'Tambah Pengguna Baru'}
      description="Atur peran dan identitas pengguna. Semua kolom bertanda * wajib diisi."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="user-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {/* Pilihan role */}
        <div className="flex items-start gap-2">
          {ROLES.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={Boolean(editing)}
              onClick={() => setRole(option.value)}
              className={cn(
                'overflow-clip rounded-field px-4 py-2.5 text-[13px] leading-[1.45] font-semibold transition-colors',
                role === option.value ? 'bg-primary-soft text-primary-strong' : 'bg-surface text-muted hover:bg-surface-soft',
                Boolean(editing) && 'cursor-not-allowed opacity-60',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <Input
          label="Nama Lengkap *"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name}
          placeholder="contoh: Dewi Kartika"
          maxLength={LIMITS.name}
          required
        />

        {role === 'siswa' ? (
          <>
            <div className="flex items-start gap-4 max-sm:flex-col">
              <div className="min-w-0 flex-1">
                <Input
                  label="NIS *"
                  value={nis}
                  onChange={(e) => setNis(e.target.value.replace(/\D/g, '').slice(0, LIMITS.nis))}
                  error={fieldErrors.nis}
                  hint="Hanya angka, 4–10 digit."
                  placeholder="contoh: 20251001"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={LIMITS.nis}
                  required
                />
              </div>
              <div className="min-w-0 flex-1">
                <Select
                  label="Kelas *"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  error={fieldErrors.classId}
                  required
                >
                  <option value="">Pilih kelas</option>
                  {classes.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <Select
              label="Agama"
              value={agama}
              onChange={(e) => setAgama(e.target.value)}
              error={fieldErrors.agama}
              hint="Dipakai memisahkan peserta ujian per agama. Biarkan kosong bila belum diketahui."
            >
              <option value="">Belum diisi</option>
              {AGAMA_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </>
        ) : (
          <Input
            label={role === 'guru' ? 'NIP atau NIK' : 'NIK atau NIP'}
            value={nip}
            onChange={(e) => setNip(e.target.value.replace(/\D/g, '').slice(0, LIMITS.nip))}
            error={fieldErrors.nip}
            hint="Hanya angka, 8–18 digit. Username otomatis mengikuti NIP/NIK bila dibiarkan kosong."
            placeholder={role === 'guru' ? 'contoh: 198705142010012003' : 'opsional'}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={LIMITS.nip}
          />
        )}

        <PasswordInput
          label={editing ? 'Password baru' : 'Password *'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
          hint={
            editing
              ? `Kosongkan bila password tidak diubah. ${PASSWORD_HINT}`
              : PASSWORD_HINT
          }
          maxLength={LIMITS.password}
          required={!editing}
          autoComplete="new-password"
        />

        {formError ? (
          <p className="rounded-field bg-danger-soft px-4 py-3 text-[13px] text-danger" role="alert">
            {formError}
          </p>
        ) : null}

        {/* Pemberitahuan akses per role */}
        <div className="flex items-start gap-3 overflow-clip rounded-field bg-canvas p-4">
          <MaskIcon src="/icons/info.svg" size={20} className="mt-0.5 text-muted" />
          <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-clip">
            <p className="text-sm leading-[1.45] font-semibold text-muted">{note.title}</p>
            <p className="text-[13px] leading-[1.45] text-ink">{note.body}</p>
          </div>
        </div>
      </form>
    </Modal>
  );
}
