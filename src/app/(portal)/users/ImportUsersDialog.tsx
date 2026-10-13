'use client';

/**
 * Dialog Impor Pengguna — slicing Figma 5:1715 (layar "Impor pengguna —
 * pravalidasi"). Unduh template per role (GET /api/users/template), unggah
 * berkas xlsx (POST /api/users/import?role=), lalu tampilkan hasil.
 *
 * Server mewajibkan field multipart `defaultPassword` (password awal semua
 * akun yang dibuat — min. 8 karakter, huruf + angka) dan menerima query
 * `upsert` untuk memperbarui akun dengan NIS/NIP yang sudah ada.
 */

import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PasswordInput, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ApiRequestError, apiDownload, api, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { LIMITS } from '@/lib/form-limits';

const ROLE_OPTIONS = [
  { value: 'siswa', label: 'Siswa' },
  { value: 'guru', label: 'Guru' },
  { value: 'admin', label: 'Admin' },
];

interface RowError {
  row: number;
  message: string;
  data?: Record<string, string>;
}

interface ImportResult {
  totalRows: number;
  successRows: number;
  failedRows: number;
  errors: RowError[];
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Cermin passwordSchema server: min 8 karakter, memuat huruf dan angka. */
function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password minimal 8 karakter';
  if (!/[A-Za-z]/.test(password)) return 'Password harus memuat huruf';
  if (!/[0-9]/.test(password)) return 'Password harus memuat angka';
  return null;
}

export function ImportUsersDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [role, setRole] = useState('siswa');
  const [file, setFile] = useState<File | null>(null);
  const [defaultPassword, setDefaultPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [upsert, setUpsert] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setDefaultPassword('');
    setPasswordError(null);
    setUpsert(false);
    setError(null);
    setResult(null);
    setBusy(false);
  }, [open]);

  async function downloadTemplate() {
    setBusy(true);
    setError(null);
    try {
      const blob = await apiDownload('/api/users/template', { role });
      saveBlob(blob, `template-pengguna-${role}.xlsx`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template.');
    } finally {
      setBusy(false);
    }
  }

  function pickFile(candidate: File | undefined) {
    if (!candidate) return;
    setFile(candidate);
    setResult(null);
    setError(null);
  }

  async function submitImport() {
    if (!file) {
      setError('Pilih berkas Excel terlebih dahulu.');
      return;
    }
    const pwdIssue = validatePassword(defaultPassword);
    if (pwdIssue) {
      setPasswordError(pwdIssue);
      setError('Perbaiki password awal sebelum mengimpor.');
      return;
    }
    setBusy(true);
    setError(null);
    setPasswordError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      // Wajib: dipakai server sebagai password awal setiap akun baru.
      form.append('defaultPassword', defaultPassword);
      const { data } = await api.upload<ImportResult>('/api/users/import', form, {
        role,
        upsert: upsert ? 'true' : 'false',
      });
      setResult(data);
      if (data.successRows > 0) onDone();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.body.message);
        const details = err.body.details as Partial<ImportResult> | undefined;
        if (details && Array.isArray(details.errors)) {
          setResult({
            totalRows: details.totalRows ?? 0,
            successRows: details.successRows ?? 0,
            failedRows: details.failedRows ?? 0,
            errors: details.errors,
          });
        }
      } else {
        setError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor Pengguna"
      description="Unduh template, isi data, lalu unggah kembali. Baris yang tidak valid akan dilaporkan sebelum disimpan."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button type="button" onClick={submitImport} loading={busy} disabled={!file}>
            Impor sekarang
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="max-w-[260px]">
          <Select label="Role yang diimpor" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <Button type="button" variant="secondary" onClick={downloadTemplate} disabled={busy}>
          <img src="/icons/download.svg" alt="" width={17} height={17} />
          Unduh Template Excel
        </Button>

        {/* Area unggah */}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pickFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'flex w-full flex-col items-center gap-2 overflow-clip rounded-card border border-dashed bg-surface-soft px-6 py-10 text-center transition-colors',
            dragging ? 'border-primary bg-primary-soft' : 'border-line-strong',
          )}
        >
          <img src="/icons/cloud-upload.svg" alt="" width={32} height={32} />
          <p className="text-sm font-semibold text-ink">Seret berkas Excel ke sini</p>
          <p className="text-[13px] text-muted">atau klik untuk memilih berkas .xlsx / .csv</p>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0])}
        />

        {/* Berkas terunggah */}
        {file ? (
          <div className="flex w-full items-center gap-3 overflow-clip rounded-field border border-line bg-surface px-4 py-3">
            <img src="/icons/file-spreadsheet.svg" alt="" width={20} height={20} className="shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="truncate text-[13px] font-semibold text-ink">{file.name}</p>
              <p className="text-xs text-muted">{formatSize(file.size)}</p>
            </div>
            <Badge tone="primary">Siap diimpor</Badge>
          </div>
        ) : null}

        {/* Password awal akun baru — wajib dikirim ke server */}
        <PasswordInput
          label="Password awal untuk akun baru"
          value={defaultPassword}
          onChange={(e) => {
            setDefaultPassword(e.target.value);
            setPasswordError(null);
          }}
          placeholder="Min. 8 karakter, kombinasi huruf & angka"
          maxLength={LIMITS.password}
          error={passwordError ?? undefined}
          hint="Setiap pengguna baru dari impor ini memakai password awal ini dan wajib menggantinya saat pertama login."
        />

        {/* Perilaku duplikat */}
        <label className="flex cursor-pointer items-start gap-3 rounded-field border border-line bg-surface-soft p-4">
          <input
            type="checkbox"
            checked={upsert}
            onChange={(e) => setUpsert(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--color-primary)]"
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold text-ink">Perbarui akun yang sudah ada</span>
            <span className="text-[13px] text-muted">
              Bila {role === 'siswa' ? 'NIS' : 'NIP'} sudah terdaftar, data nama/email/kelas akan
              diperbarui. Tanpa opsi ini, baris duplikat dilewati dan dilaporkan.
            </span>
          </span>
        </label>

        {/* Hasil */}
        {result ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{result.totalRows} baris</Badge>
              <Badge tone="primary">{result.successRows} berhasil</Badge>
              {result.failedRows > 0 ? <Badge tone="danger">{result.failedRows} gagal</Badge> : null}
            </div>
            {result.errors.length > 0 ? (
              <div className="max-h-48 overflow-y-auto rounded-field border border-line">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 bg-surface-soft text-xs text-muted">
                    <tr>
                      <th className="w-16 px-3 py-2 font-semibold">Baris</th>
                      <th className="px-3 py-2 font-semibold">Kesalahan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {result.errors.map((rowError, index) => (
                      <tr key={`${rowError.row}-${index}`} className="bg-danger-soft/40">
                        <td className="px-3 py-2 font-semibold text-ink">{rowError.row}</td>
                        <td className="px-3 py-2 text-danger">{rowError.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p className="rounded-field bg-danger-soft px-4 py-3 text-[13px] text-danger" role="alert">
            {error}
          </p>
        ) : null}

        {/* Pemberitahuan */}
        <div className="flex items-start gap-3 overflow-clip rounded-field bg-warning-soft p-4">
          <img src="/icons/triangle-alert.svg" alt="" width={20} height={20} className="mt-0.5 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm leading-[1.45] font-semibold text-warning">Periksa sebelum menyimpan</p>
            <p className="text-[13px] leading-[1.45] text-ink">
              Pastikan role pada template sesuai. Akun baru langsung ditambahkan saat impor berhasil;
              baris yang tidak valid dilewati dan dilaporkan di atas.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
