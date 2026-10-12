'use client';

/**
 * Pratinjau ekspor — satu halaman untuk tiga format (?format=xlsx|csv|pdf).
 *
 * Halaman ini merender `ExportDoc` apa adanya (GET .../export/preview), dan
 * tombol unduh memanggil GET .../export?format=… yang menserialisasi objek
 * YANG SAMA. Karena itu pratinjau dan berkas tidak bisa berbeda format:
 * keduanya turunan satu model dokumen (src/lib/services/quiz-export-doc.ts).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/quiz/Icon';
import { MaskIcon } from '@/components/portal/MaskIcon';
import type { ExportDocView } from '@/components/quiz/types';
import { ApiRequestError, api, apiDownload, saveBlob } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const FORMATS = ['xlsx', 'csv', 'pdf'] as const;
type ExportFormat = (typeof FORMATS)[number];

const FORMAT_META: Record<ExportFormat, { title: string; subtitle: string; ext: string }> = {
  xlsx: {
    title: 'Preview Export — XLSX / Excel',
    subtitle: 'Lembar kerja nilai dan aktivitas dengan ringkasan sel serta indikator sheet.',
    ext: 'xlsx',
  },
  csv: {
    title: 'Preview Export — CSV',
    subtitle: 'Data mentah peserta dalam kolom terstruktur, tanpa pemformatan dokumen.',
    ext: 'csv',
  },
  pdf: {
    title: 'Preview Export — PDF',
    subtitle: 'Laporan hasil quiz dalam tata letak portrait yang siap cetak.',
    ext: 'pdf',
  },
};

function columnLetter(index: number): string {
  let out = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export default function ExportPreviewPage() {
  const params = useParams<{ id: string }>();
  const quizId = Number(params?.id);
  // Format dibaca dari location.search SETELAH mount, bukan lewat
  // useSearchParams(): hook itu bernilai kosong saat SSR, sehingga render
  // server (xlsx) dan render klien (mis. csv) berbeda dan React melempar
  // hydration mismatch. Dengan state default + effect, render pertama identik.
  const [format, setFormat] = useState<ExportFormat>('xlsx');

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('format');
    if (value !== null && (FORMATS as readonly string[]).includes(value)) {
      setFormat(value as ExportFormat);
    }
  }, []);

  const [doc, setDoc] = useState<ExportDocView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [sheet, setSheet] = useState<'hasil' | 'ringkasan' | 'aktivitas'>('hasil');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<ExportDocView>(`/api/quizzes/${quizId}/export/preview`);
      setDoc(data);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat pratinjau.');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    if (Number.isFinite(quizId)) void load();
  }, [quizId, load]);

  async function download() {
    if (!doc) return;
    setDownloading(true);
    setError(null);
    try {
      const blob = await apiDownload(`/api/quizzes/${quizId}/export`, { format });
      saveBlob(blob, `${doc.fileNameBase}.${FORMAT_META[format].ext}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengunduh berkas.');
    } finally {
      setDownloading(false);
    }
  }

  const meta = FORMAT_META[format];

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-2 text-xs text-muted">
            <Link href="/riwayat" className="hover:underline">
              Riwayat Quiz
            </Link>
            {' / '}
            <Link href={`/quizzes/${quizId}/report`} className="hover:underline">
              Detail laporan
            </Link>
            {' / Pratinjau ekspor / '}
            <span className="font-semibold text-ink uppercase">{format}</span>
          </p>
          <h1 className="text-[28px] leading-[1.2] font-semibold text-brand">{meta.title}</h1>
          <p className="mt-1 text-sm text-muted">{meta.subtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <Link href={`/quizzes/${quizId}/report`}>
            <Button variant="secondary">
              <Icon name="arrow-right" size={16} className="rotate-180" />
              Kembali ke hasil
            </Button>
          </Link>
          <Button onClick={() => void download()} loading={downloading} disabled={!doc}>
            <Icon name="download" size={17} />
            Ekspor {format.toUpperCase()}
          </Button>
        </div>
      </div>

      {doc ? (
        <div className="flex items-start gap-3 rounded-field bg-info-soft p-4">
          <MaskIcon src="/icons/info.svg" size={20} className="mt-0.5 text-info" />
          <p className="text-[13px] text-ink">
            Pratinjau menampilkan seluruh {doc.csvRowCount} peserta dari data quiz ini. Berkas yang
            diunduh memakai tata letak yang sama persis dengan pratinjau di bawah.
          </p>
        </div>
      ) : null}

      {error ? (
        <EmptyState
          title="Gagal memuat pratinjau"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Coba lagi
            </Button>
          }
        />
      ) : loading && !doc ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat pratinjau…
        </div>
      ) : doc ? (
        <>
          {format === 'xlsx' ? <XlsxPreview doc={doc} sheet={sheet} onSheet={setSheet} /> : null}
          {format === 'csv' ? <CsvPreview doc={doc} /> : null}
          {format === 'pdf' ? <PdfPreview doc={doc} /> : null}
          <p className="text-center text-xs text-muted">
            Pratinjau dibangun dari data quiz ini · berkas unduhan identik dengan pratinjau.
          </p>
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

function XlsxPreview({
  doc,
  sheet,
  onSheet,
}: {
  doc: ExportDocView;
  sheet: 'hasil' | 'ringkasan' | 'aktivitas';
  onSheet: (sheet: 'hasil' | 'ringkasan' | 'aktivitas') => void;
}) {
  const grid = useMemo(() => {
    if (sheet === 'ringkasan') {
      return doc.ringkasan.map((pair) => [pair.bagian, pair.nilai] as Array<string | number | null>);
    }
    if (sheet === 'aktivitas') {
      return [doc.activityTable.header, ...doc.activityTable.rows] as Array<
        Array<string | number | null>
      >;
    }
    return doc.xlsxAoa;
  }, [doc, sheet]);

  const headerKey = JSON.stringify(doc.table.header);
  const width = Math.max(...grid.map((row) => row.length), 8);

  // Sel gabungan hanya berlaku untuk sheet "Hasil siswa" — sheet lain berupa
  // tabel dua kolom / tabel aktivitas tanpa merge.
  const mergeInfo = useMemo(() => {
    const spans = new Map<string, number>();
    const skip = new Set<string>();
    if (sheet !== 'hasil') return { spans, skip };
    for (const merge of doc.xlsxMerges) {
      spans.set(`${merge.r},${merge.c}`, merge.c2 - merge.c + 1);
      for (let c = merge.c + 1; c <= merge.c2; c += 1) skip.add(`${merge.r},${c}`);
      for (let r = merge.r + 1; r <= merge.r2; r += 1) {
        for (let c = merge.c; c <= merge.c2; c += 1) skip.add(`${r},${c}`);
      }
    }
    return { spans, skip };
  }, [doc, sheet]);

  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-panel">
      {/* Bar berkas */}
      <div className="flex items-center justify-between gap-3 bg-primary-strong px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold text-white">
          <Icon name="file-spreadsheet" size={16} />
          {doc.fileNameBase}_preview.xlsx
        </span>
        <span className="text-xs text-white/70">Quizkan · Workbook preview</span>
      </div>
      {/* Pita menu tiruan */}
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-4 py-2 text-[13px] text-muted">
        <span className="font-semibold text-primary-strong">Beranda</span>
        <span>Sisipkan</span>
        <span>Tata letak</span>
        <span>Rumus</span>
        <span>Data</span>
        <span>Tinjau</span>
        <span className="border-l border-line pl-4">Format angka: Umum</span>
      </div>
      {/* Kotak nama + fx */}
      <div className="flex items-stretch border-b border-line text-[13px]">
        <span className="flex w-24 items-center justify-center border-r border-line bg-surface-soft py-1.5 font-semibold text-ink">
          A1
        </span>
        <span className="flex items-center gap-2 px-3 py-1.5 text-muted">
          <span className="italic">fx</span>
          <span className="text-ink">{String(grid[0]?.[0] ?? '')}</span>
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr>
              <th className="w-10 border-b border-r border-line bg-surface-soft px-2 py-1" />
              {Array.from({ length: width }, (_, index) => (
                <th
                  key={index}
                  className="min-w-[90px] border-b border-r border-line bg-surface-soft px-2 py-1 text-center font-semibold text-muted"
                >
                  {columnLetter(index)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, rowIndex) => {
              const isTableHeader = JSON.stringify(row) === headerKey;
              const isTitle = rowIndex === 0 && sheet === 'hasil';
              const isAggregate = sheet === 'hasil' && (rowIndex === 4 || rowIndex === 5);
              const isEmpty = row.every((cell) => cell === null || cell === '');
              return (
                <tr key={rowIndex} className={cn(isEmpty ? 'h-5' : '')}>
                  <td className="border-b border-r border-line bg-surface-soft px-2 py-1 text-center text-muted">
                    {rowIndex + 1}
                  </td>
                  {Array.from({ length: width }, (_, colIndex) => {
                    const mergeKey = `${rowIndex},${colIndex}`;
                    if (mergeInfo.skip.has(mergeKey)) return null;
                    const cell = row[colIndex] ?? null;
                    return (
                      <td
                        key={colIndex}
                        colSpan={mergeInfo.spans.get(mergeKey) ?? 1}
                        className={cn(
                          'border-b border-r border-line px-2 py-1.5',
                          isTableHeader
                            ? 'bg-primary-strong font-semibold text-white'
                            : isTitle || isAggregate
                              ? 'bg-primary-soft/50 font-semibold text-ink'
                              : 'text-ink',
                          colIndex >= 5 && !isTableHeader && !isTitle && !isAggregate
                            ? 'text-right'
                            : '',
                        )}
                      >
                        {cell === null ? '' : String(cell)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Tab sheet */}
      <div className="flex items-center gap-1 border-t border-line bg-surface-soft px-2 py-1.5 text-[13px]">
        <span className="px-2 text-muted">‹ ›</span>
        {(
          [
            ['hasil', 'Hasil siswa'],
            ['ringkasan', 'Ringkasan'],
            ['aktivitas', 'Aktivitas'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onSheet(key)}
            className={cn(
              'rounded-t-field px-3 py-1.5 font-semibold',
              sheet === key
                ? 'border-b-2 border-primary bg-surface text-primary-strong'
                : 'text-muted hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
        <span className="px-2 text-muted">+</span>
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-1.5 text-xs text-muted">
        <span>
          Pratinjau · {doc.csvRowCount} peserta · sheet &quot;{sheet === 'hasil' ? 'Hasil siswa' : sheet === 'ringkasan' ? 'Ringkasan' : 'Aktivitas'}&quot;
        </span>
        <span>Normal · 100%</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function CsvPreview({ doc }: { doc: ExportDocView }) {
  const rawLines = doc.csvRaw.split('\n');
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-card border border-line bg-surface shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Icon name="file-spreadsheet" size={16} />
            {doc.fileNameBase}_preview.csv
          </span>
          <span className="text-xs text-muted">
            UTF-8 · Delimiter ; · {doc.csvColumnCount} kolom · {doc.csvRowCount} baris data
          </span>
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">{doc.identityLine}</p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[13px]">
          <span className="font-semibold text-ink">Agregat quiz · {doc.csvRowCount} peserta</span>
          <span className="text-muted">
            {doc.aggregates
              .map((aggregate) => `${aggregate.label.split(' · ')[0]} ${aggregate.value}`)
              .join('  |  ')}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-panel">
        <table className="w-full min-w-[900px] border-collapse text-left text-[12px]">
          <thead>
            <tr className="bg-primary-soft/60">
              {doc.csvHeader.map((head) => (
                <th key={head} className="border-b border-line px-3 py-2 font-semibold text-ink">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.table.rows.map((row, index) => (
              <tr key={index} className={cn(index % 2 === 1 ? 'bg-surface-soft/60' : '')}>
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={cn(
                      'border-b border-line px-3 py-2',
                      cellIndex >= 4 ? 'text-right text-ink' : 'text-ink',
                    )}
                  >
                    {String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          Akhir pratinjau · seluruh {doc.csvRowCount} peserta disertakan.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <LegendBlock
          title="Identifier & nilai"
          body="nis = identifier peserta; nama dan kelas sesuai data akun. nilai menggunakan skala 0–100."
        />
        <LegendBlock
          title="Metrik aktivitas"
          body="alih_tab, fullscreen, salin, tempel, klik_kanan, fokus = jumlah kejadian per kategori pelanggaran."
        />
        <LegendBlock
          title="Peringatan & status"
          body="peringatan = total per siswa. Status laporan: Selesai, Dihentikan, Tidak hadir, dan label tahap untuk peserta yang belum tuntas."
        />
      </div>

      <div className="overflow-hidden rounded-card border border-line bg-surface shadow-panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className="text-[13px] font-semibold text-ink">Teks mentah · pemisah titik koma</span>
          <span className="text-xs text-muted">Header + {doc.csvRowCount} baris</span>
        </div>
        <pre className="max-h-[260px] overflow-auto bg-surface-soft/60 px-4 py-3 text-[11px] leading-[1.7] text-primary-strong">
          {rawLines.slice(0, 12).join('\n')}
          {rawLines.length > 12 ? `\n… ${rawLines.length - 12} baris lagi` : ''}
        </pre>
      </div>
    </div>
  );
}

function LegendBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      <p className="text-xs leading-[1.6] text-muted">{body}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

function PdfPreview({ doc }: { doc: ExportDocView }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-panel">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Icon name="file-spreadsheet" size={16} />
          {doc.fileNameBase}_preview.pdf
        </span>
        <span className="text-xs text-muted">A4 · Portrait&nbsp;&nbsp;|&nbsp;&nbsp;100%&nbsp;&nbsp;|&nbsp;&nbsp;1 / 1</span>
      </div>

      <div className="mx-auto w-full max-w-[820px] bg-surface p-10 shadow-panel">
        {/* Kepala dokumen */}
        <div className="flex items-start justify-between gap-4 border-b-2 border-primary-strong pb-4">
          <span className="flex items-center gap-2 text-xl font-semibold text-brand">
            <MaskIcon src="/icons/school.svg" size={26} className="text-primary-strong" />
            Quizkan
          </span>
          <span className="text-right text-xs text-muted">
            LAPORAN HASIL QUIZ
            <br />
            ID quiz: {doc.reportId}
          </span>
        </div>

        <h2 className="mt-6 text-2xl font-semibold text-ink">{doc.identityLine.split(' · ')[0]}</h2>
        <p className="mt-1 text-[13px] text-muted">{doc.identityLine.split(' · ').slice(1).join(' · ')}</p>

        <div className="mt-5 grid gap-x-10 gap-y-2 text-[13px] sm:grid-cols-2">
          {doc.meta.map((pair) => (
            <div key={pair.label} className="flex gap-4">
              <span className="w-24 shrink-0 text-muted">{pair.label}</span>
              <span className="text-ink">{pair.value}</span>
            </div>
          ))}
        </div>

        <SectionTitle index="01" title={`Ringkasan hasil · ${doc.csvRowCount} peserta`} />
        <div className="grid grid-cols-2 divide-line rounded-field border border-line sm:grid-cols-4 sm:divide-x">
          {doc.aggregates.map((aggregate) => (
            <div key={aggregate.label} className="flex flex-col gap-1 p-4">
              <p className="text-xs text-muted">{aggregate.label}</p>
              <p className="text-2xl font-semibold text-ink">{aggregate.value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">{doc.aggregateNote}</p>

        <SectionTitle index="02" title="Peringkat & nilai peserta" />
        <p className="mb-2 text-xs text-muted">{doc.tableNote}</p>
        <PreviewTable header={doc.rankTable.header} rows={doc.rankTable.rows} />

        <SectionTitle index="03" title="Rincian aktivitas peserta" />
        <PreviewTable header={doc.activityTable.header} rows={doc.activityTable.rows} />
        <p className="mt-2 text-xs text-muted">{doc.activityNote}</p>

        {doc.selectedActivity ? (
          <div className="mt-4 border-l-2 border-line pl-4">
            <p className="text-[13px] font-semibold text-ink">{doc.selectedActivity.heading}</p>
            <p className="mt-1 text-xs text-muted">{doc.selectedActivity.summaryLine}</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted">
              {doc.selectedActivity.events.map((event, index) => (
                <li key={index}>{event}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-10 flex justify-end">
          <div className="text-center text-[13px]">
            <p className="text-muted">Guru pengampu</p>
            <p className="mt-10 font-semibold text-ink">{doc.signature[0]?.value ?? '—'}</p>
          </div>
        </div>

        <div className="mt-8 flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
          <span>{doc.footerLeft} · Pratinjau</span>
          <span>Halaman 1 dari 1</span>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ index, title }: { index: string; title: string }) {
  return (
    <p className="mt-7 mb-2 text-[13px] font-semibold text-primary-strong">
      {index}&nbsp;&nbsp;{title}
    </p>
  );
}

function PreviewTable({
  header,
  rows,
}: {
  header: string[];
  rows: Array<Array<string | number>>;
}) {
  return (
    <div className="overflow-x-auto rounded-field border border-line">
      <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
        <thead>
          <tr className="bg-surface-soft">
            {header.map((head) => (
              <th key={head} className="border-b border-line px-3 py-2 font-semibold text-ink">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="border-b border-line px-3 py-2 text-ink last:border-b-0">
                  {String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
