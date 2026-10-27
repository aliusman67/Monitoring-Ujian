'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { PageMeta } from '@/lib/api-client';

export interface Column<T> {
  key: string;
  header: ReactNode;
  className?: string;
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
}: {
  columns: Array<Column<T>>;
  rows: T[];
  rowKey: (row: T) => string | number;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
}) {
  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-panel">
      <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
        <thead>
          <tr className="bg-surface-soft">
            {columns.map((column) => (
              <th
                key={column.key}
                className={cn('px-4 py-3 text-xs font-semibold tracking-wide text-muted uppercase', column.className)}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn('border-t border-line', onRowClick && 'cursor-pointer hover:bg-surface-soft')}
            >
              {columns.map((column) => (
                <td key={column.key} className={cn('px-4 py-3 align-middle text-ink', column.className)}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  meta,
  onPage,
}: {
  meta: PageMeta;
  onPage: (page: number) => void;
}) {
  if (meta.totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted">
      <span>
        Halaman {meta.page} dari {meta.totalPages} · {meta.total} data
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={meta.page <= 1}
          onClick={() => onPage(meta.page - 1)}
          className="rounded-field border border-line-strong bg-surface px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
        >
          Sebelumnya
        </button>
        <button
          type="button"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPage(meta.page + 1)}
          className="rounded-field border border-line-strong bg-surface px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
        >
          Berikutnya
        </button>
      </div>
    </div>
  );
}
