'use client';

/**
 * Isi dialog "Import Soal" (Figma 5:5046): unduh template, dropzone .xlsx/.csv,
 * pilih grup tujuan, lalu POST /api/questions/import (multipart file+groupId).
 * Dipakai oleh ImportQuestionsModal dan halaman /questions/import.
 */

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { QuestionGroup } from './types';

const MAX_FILE_BYTES = 5 * 1024 * 1024; // maks 5 MB sesuai desain

export interface ImportQuestionsFormProps {
  groups: QuestionGroup[];
  onCancel: () => void;
  onImported?: () => void;
  /** Tombol aksi sejajar (halaman) alih-alih kolom penuh (dialog). */
  compactActions?: boolean;
}

export function ImportQuestionsForm({
  groups,
  onCancel,
  onImported,
  compactActions = false,
}: ImportQuestionsFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [groupId, setGroupId] = useState<number>(groups[0]?.id ?? 0);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function acceptFile(candidate: File | undefined | null) {
    setError(null);
    if (!candidate) return;
    if (!/\.(xlsx|csv)$/i.test(candidate.name)) {
      setError('Format berkas harus .xlsx atau .csv.');
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setError('Ukuran berkas maksimal 5 MB.');
      return;
    }
    setFile(candidate);
    setDone(null);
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

  async function runImport() {
    setError(null);
    if (!file) {
      setError('Pilih berkas terlebih dahulu.');
      return;
    }
    if (!groupId) {
      setError('Pilih kategori / mapel tujuan.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('groupId', String(groupId));
      const { data } = await api.upload<{ imported?: number; message?: string }>(
        '/api/questions/import',
        form,
      );
      setDone(
        data?.message ??
          (typeof data?.imported === 'number'
            ? `${data.imported} soal berhasil diimpor.`
            : 'Berkas berhasil diimpor.'),
      );
      setFile(null);
      onImported?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengimpor berkas.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className={cn('flex', compactActions ? 'justify-end' : '')}>
        <Button variant="secondary" size="sm" onClick={downloadTemplate} loading={downloading}>
          <Icon name="download" size={17} />
          Unduh Template Soal
        </Button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv,text/csv"
        hidden
        onChange={(event) => {
          acceptFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          acceptFile(event.dataTransfer.files?.[0]);
        }}
        className={cn(
          'flex h-[140px] w-full flex-col items-center justify-center gap-2.5 rounded-card border-2 border-dashed bg-canvas transition-colors',
          dragOver ? 'border-primary bg-primary-soft' : 'border-primary/60',
        )}
      >
        <Icon name="cloud-upload" size={32} />
        <span className="text-sm font-semibold text-ink">Pilih atau tarik berkas .xlsx / .csv</span>
        <span className="text-xs text-muted">Maksimal 5 MB · 500 soal per unggahan</span>
      </button>

      {file ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm font-semibold text-ink">
            {file.name}
            <span className="ml-2 font-normal text-muted">
              · {Math.max(1, Math.round(file.size / 1024))} KB
            </span>
          </p>
          <button
            type="button"
            onClick={() => setFile(null)}
            className="text-muted hover:text-danger"
            aria-label="Hapus berkas"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      ) : null}

      <Select
        label="Kategori / Mapel tujuan *"
        value={groupId || ''}
        onChange={(event) => setGroupId(Number(event.target.value))}
      >
        <option value="" disabled>
          Pilih kategori tujuan
        </option>
        {groups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.title}
          </option>
        ))}
      </Select>

      {done ? (
        <div className="flex items-start gap-3 rounded-field bg-primary-soft p-4">
          <Icon name="circle-check" size={20} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm font-semibold text-primary-strong">Berkas berhasil diimpor</p>
            <p className="text-[13px] text-ink">{done}</p>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className={cn('flex gap-3', compactActions ? 'justify-start' : 'justify-end')}>
        <Button variant="secondary" onClick={onCancel}>
          Batal
        </Button>
        <Button onClick={runImport} loading={busy} disabled={!file || !groupId}>
          {busy ? 'Mengimpor…' : 'Impor'}
        </Button>
      </div>
    </div>
  );
}
