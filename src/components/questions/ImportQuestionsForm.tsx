'use client';

/**
 * Isi dialog "Import bank soal" (mockup impor valid/invalid): pilih kelompok
 * soal, unduh template, unggah CSV/Excel lalu pratinjau validasi per baris
 * dari server (POST /api/questions/import/preview) sebelum impor sungguhan.
 * Baris tidak valid dilewati; tombol impor menyebut jumlah baris valid.
 * Dipakai oleh ImportQuestionsModal dan halaman /questions/import.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { ImportOutcome, ImportPreview, QuestionGroup } from './types';

const MAX_FILE_BYTES = 5 * 1024 * 1024; // maks 5 MB sesuai desain

export interface ImportQuestionsFormProps {
  groups: QuestionGroup[];
  onCancel: () => void;
  onImported?: () => void;
  /** Tombol aksi sejajar (halaman) alih-alih kolom penuh (dialog). */
  compactActions?: boolean;
  /** Judul ujian tujuan yang sudah terpilih (halaman grup); fallback grup pertama. */
  initialGroupId?: number;
}

function formatPoints(points: number): string {
  return Number.isInteger(points)
    ? String(points)
    : points.toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

export function ImportQuestionsForm({
  groups,
  onCancel,
  onImported,
  compactActions = false,
  initialGroupId,
}: ImportQuestionsFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [groupId, setGroupId] = useState<number>(initialGroupId ?? groups[0]?.id ?? 0);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ success: boolean; message: string; errors: ImportOutcome['errors'] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previewAbort = useRef<AbortController | null>(null);

  useEffect(() => () => previewAbort.current?.abort(), []);

  /** Kelompok difilter per mapel untuk <optgroup>; legacy tanpa mapel sendiri. */
  const groupsBySubject = useMemo(() => {
    const buckets = new Map<string, QuestionGroup[]>();
    for (const group of groups) {
      const key = group.subject?.name ?? 'Tanpa Mapel';
      const bucket = buckets.get(key);
      if (bucket) bucket.push(group);
      else buckets.set(key, [group]);
    }
    return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [groups]);

  async function requestPreview(candidate: File, targetGroupId: number) {
    previewAbort.current?.abort();
    const controller = new AbortController();
    previewAbort.current = controller;
    setPreviewing(true);
    setPreview(null);
    setPreviewError(null);
    setOutcome(null);
    try {
      const form = new FormData();
      form.append('file', candidate);
      if (targetGroupId) form.append('groupId', String(targetGroupId));
      const { data } = await api.upload<ImportPreview>(
        '/api/questions/import/preview',
        form,
        undefined,
        controller.signal,
      );
      setPreview(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPreviewError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal memeriksa berkas. Coba lagi.',
      );
    } finally {
      if (previewAbort.current === controller) setPreviewing(false);
    }
  }

  function acceptFile(candidate: File | undefined | null) {
    setFileError(null);
    setOutcome(null);
    if (!candidate) return;
    if (!/\.(xlsx|xls|csv)$/i.test(candidate.name)) {
      setFile(null);
      setPreview(null);
      setFileError('Format berkas harus .xlsx, .xls, atau .csv.');
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setFile(null);
      setPreview(null);
      setFileError('Ukuran berkas maksimal 5 MB.');
      return;
    }
    setFile(candidate);
    void requestPreview(candidate, groupId);
  }

  function changeGroupId(next: number) {
    setGroupId(next);
    setOutcome(null);
    if (file) void requestPreview(file, next);
  }

  async function downloadTemplate() {
    setDownloading(true);
    setFileError(null);
    try {
      const blob = await apiDownload('/api/questions/template');
      saveBlob(blob, 'template-soal.xlsx');
    } catch (err) {
      setFileError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengunduh template.');
    } finally {
      setDownloading(false);
    }
  }

  async function runImport() {
    setOutcome(null);
    if (!file) {
      setFileError('Pilih berkas terlebih dahulu.');
      return;
    }
    if (!groupId) {
      setFileError('Pilih judul ujian tujuan.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('groupId', String(groupId));
      const { data } = await api.upload<ImportOutcome>('/api/questions/import', form);
      setOutcome({
        success: true,
        message:
          data.failedRows > 0
            ? `${data.successRows} soal diimpor · ${data.failedRows} baris dilewati`
            : `${data.successRows} soal diimpor`,
        errors: data.errors,
      });
      setFile(null);
      setPreview(null);
      onImported?.();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        const details = err.body.details as Partial<ImportOutcome> | undefined;
        setOutcome({
          success: false,
          message: err.body.message,
          errors: details?.errors ?? [],
        });
      } else {
        setOutcome({ success: false, message: 'Gagal mengimpor berkas.', errors: [] });
      }
    } finally {
      setBusy(false);
    }
  }

  const firstInvalidMessage = preview?.rows.find((row) => !row.valid)?.message ?? '';
  const fileKb = file ? Math.max(1, Math.round(file.size / 1024)) : 0;

  return (
    <div className="flex flex-col gap-5">
      <Select
        label="Judul ujian"
        value={groupId || ''}
        onChange={(event) => changeGroupId(Number(event.target.value))}
        disabled={groups.length === 0}
      >
        {groupsBySubject.map(([subject, bucket]) => (
          <optgroup key={subject} label={subject}>
            {bucket.map((group) => (
              <option key={group.id} value={group.id}>
                {group.subject ? `${group.subject.name} / ${group.title}` : `Tanpa Mapel / ${group.title}`}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>

      <div className={cn('flex', compactActions ? 'justify-end' : '')}>
        <Button variant="secondary" size="sm" onClick={downloadTemplate} loading={downloading}>
          <Icon name="download" size={17} />
          Unduh template soal
        </Button>
      </div>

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
          'flex flex-col items-center gap-2 rounded-field border border-dashed p-8 text-center transition-colors',
          dragOver ? 'border-primary bg-primary-soft' : 'border-line-strong bg-primary-soft/40 hover:border-primary',
        )}
      >
        <Icon name="cloud-upload" size={28} className="opacity-70" />
        <span className="text-sm font-semibold text-ink">Tarik file atau pilih CSV/Excel</span>
        <span className="text-xs text-muted">
          {file && preview
            ? `${file.name} · ${fileKb} KB · ${preview.totalRows} baris`
            : 'Maksimal 5 MB · 5000 baris'}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv,text/csv"
        hidden
        onChange={(event) => {
          acceptFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      {fileError ? (
        <Callout tone="danger">{fileError}</Callout>
      ) : null}
      {previewing ? <p className="text-xs text-muted">Memeriksa berkas…</p> : null}
      {previewError ? <Callout tone="danger">{previewError}</Callout> : null}

      {preview ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Badge tone="primary">{preview.validCount} soal valid</Badge>
            {preview.invalidCount === 0 ? (
              <Badge tone="primary">0 kesalahan</Badge>
            ) : (
              <Badge tone="danger">{preview.invalidCount} soal tidak valid</Badge>
            )}
          </div>

          {/* overflow-x-auto (bukan hidden): tabel pratinjau validasi bisa
              digeser di layar sempit alih-alih terpotong tanpa akses. */}
          <div className="overflow-x-auto rounded-field border border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-soft text-xs text-muted">
                <tr>
                  <th className="w-16 px-4 py-2.5 font-semibold">Baris</th>
                  <th className="px-4 py-2.5 font-semibold">Judul soal</th>
                  <th className="px-4 py-2.5 font-semibold">Validasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.rows.map((row) => (
                  <tr key={row.rowNumber} className={cn(!row.valid ? 'bg-danger-soft/40' : '')}>
                    <td className="px-4 py-3 font-semibold text-ink">{row.rowNumber}</td>
                    <td className="px-4 py-3 text-ink">{row.title}</td>
                    <td className={cn('px-4 py-3', row.valid ? 'text-ink' : 'text-danger')}>
                      {row.valid ? `Valid · ${formatPoints(row.points)} poin` : row.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.truncated ? (
            <p className="text-xs text-muted">
              Menampilkan 500 baris pertama — {preview.totalRows} baris total.
            </p>
          ) : null}

          {preview.invalidCount > 0 ? (
            <Callout tone="warning" title={`Perbaiki baris ${preview.firstInvalidRow}`}>
              {firstInvalidMessage} Baris tidak valid akan dilewati.
            </Callout>
          ) : (
            <Callout tone="success" title="Berkas siap diimport">
              Semua baris lolos validasi dan akan disimpan ke judul ujian terpilih.
            </Callout>
          )}
        </>
      ) : null}

      {outcome ? (
        <Callout tone={outcome.success ? 'success' : 'danger'} title={outcome.message}>
          {outcome.errors.length > 0 ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {outcome.errors.map((error) => (
                <li key={error.row}>
                  Baris {error.row}: {error.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Callout>
      ) : null}

      <div className={cn('flex gap-3', compactActions ? 'justify-end' : 'justify-end')}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Batal
        </Button>
        <Button
          onClick={runImport}
          loading={busy}
          disabled={!preview || preview.validCount === 0 || previewing}
        >
          Import {preview?.validCount ?? 0} soal valid
        </Button>
      </div>
    </div>
  );
}
