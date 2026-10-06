/**
 * Util format tanggal/waktu lokal Indonesia (toLocaleString('id-ID')) dan
 * konversi nilai input datetime-local ↔ ISO. Dipakai halaman quiz, soal,
 * dan riwayat.
 */

export function toDate(value?: string | number | Date | null): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value?: string | Date | null): string {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(value?: string | Date | null): string {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTime(value?: string | Date | null): string {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/** Selisih menit antara dua waktu; null bila tidak valid. */
export function durationMinutes(start?: string | Date | null, end?: string | Date | null): number | null {
  const a = toDate(start);
  const b = toDate(end);
  if (!a || !b) return null;
  const mins = Math.round((b.getTime() - a.getTime()) / 60000);
  return mins > 0 ? mins : null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** ISO → nilai <input type="datetime-local"> dalam zona waktu browser. */
export function toLocalInputValue(iso?: string | Date | null): string {
  const date = toDate(iso);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Nilai datetime-local (waktu lokal) → ISO UTC untuk API. */
export function fromLocalInputValue(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function initialsOf(name?: string | null): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + second).toUpperCase() || '?';
}
