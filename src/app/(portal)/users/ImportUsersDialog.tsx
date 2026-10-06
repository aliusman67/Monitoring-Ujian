'use client';

/**
 * Dialog Impor Pengguna — slicing Figma 5:1715 (layar "Impor pengguna —
 * pravalidasi"). Unduh template per role (GET /api/users/template), unggah
 * berkas xlsx (POST /api/users/import?role=), lalu tampilkan hasil.
 */

import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ApiRequestError, apiDownload, api, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const ROLE_OPTIONS = [
  { value: 'siswa', label: 'Siswa' },
  { value: 'guru', label: 'Guru' },
  { value: 'admin', label: 'Admin' },
];

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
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
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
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
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.upload<Record<string, unknown>>('/api/users/import', form, { role });
      setResult(data ?? {});
      onDone();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.body.message);
        const details = err.body.details;
        if (details && typeof details === 'object') setResult(details as Record<string, unknown>);
      } else {
        setError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setBusy(false);
    }
  }

  const resultPills = result
    ? Object.entries(result).filter(([, value]) => typeof value === 'number')
    : [];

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

        {/* Hasil */}
        {resultPills.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {resultPills.map(([key, value]) => (
              <Badge key={key} tone={/fail|error|invalid|tolak/i.test(key) ? 'danger' : 'primary'}>
                {String(value)} {key}
              </Badge>
            ))}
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
              Impor menimpa akun dengan NIS/NIP yang sama. Pastikan role pada template sesuai.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
