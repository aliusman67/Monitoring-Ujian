/**
 * Klien fetch untuk portal web. Semua halaman bicara ke Route Handlers milik
 * aplikasi ini sendiri (same-origin): cookie session ikut otomatis, dan setiap
 * mutasi wajib membawa header CSRF dari cookie `exam_csrf` (double-submit).
 *
 * Envelope API: sukses { success: true, data, meta? } / gagal
 * { success: false, error: { code, message, details? } }.
 */

export interface PageMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  /** GET /api/quizzes: jumlah quiz per status (baris ringkasan daftar). */
  statusCounts?: Record<string, number>;
  /** GET /api/questions: jumlah soal kelompok aktif pada filter saat ini. */
  activeCount?: number;
  /** GET /api/questions: total - activeCount (kelompok arsip/nonaktif). */
  draftCount?: number;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, string> | unknown;
}

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiRequestError';
  }

  /** Pesan per-field dari zod (VALIDATION_ERROR) bila ada. */
  get fieldErrors(): Record<string, string> {
    if (this.body.code !== 'VALIDATION_ERROR') return {};
    return (this.body.details as Record<string, string> | undefined) ?? {};
  }
}

export const CSRF_COOKIE = 'exam_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((pair) => pair.startsWith(`${CSRF_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(CSRF_COOKIE.length + 1)) : null;
}

export interface ApiResult<T> {
  data: T;
  meta?: PageMeta;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Untuk unggahan berkas (FormData) - jangan set content-type sendiri. */
  formData?: FormData;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<ApiResult<T>> {
  const url = new URL(path, window.location.origin);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }

  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.formData) {
    // boundary di-set browser
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (method !== 'GET') {
    const csrf = readCsrfToken();
    if (csrf) headers[CSRF_HEADER] = csrf;
  }

  const response = await fetch(url.toString(), {
    method,
    headers,
    credentials: 'same-origin',
    body: options.formData ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    signal: options.signal,
  });

  // 204/205 = sukses TANPA body (DELETE memakai noContent()). Tanpa guard ini,
  // response.json() gagal -> payload null -> dikira "Respons tidak valid",
  // padahal hapusan di server berhasil (bug: "Gagal memuat soal —
  // Respons tidak valid (HTTP 204)" setelah hapus soal).
  if (response.status === 204 || response.status === 205) {
    return { data: undefined as T };
  }

  let payload: { success: boolean; data?: T; meta?: PageMeta; error?: ApiErrorBody } | null = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success !== true) {
    const error: ApiErrorBody =
      payload?.error ??
      ({ code: 'INTERNAL_ERROR', message: `Respons tidak valid (HTTP ${response.status})` } as ApiErrorBody);
    throw new ApiRequestError(response.status, error);
  }

  return { data: payload.data as T, meta: payload.meta };
}

export const api = {
  get: <T>(path: string, query?: ApiOptions['query'], signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'GET', query, signal }),
  post: <T>(path: string, body?: unknown, query?: ApiOptions['query']) =>
    apiRequest<T>(path, { method: 'POST', body, query }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  delete: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'DELETE', body }),
  upload: <T>(path: string, formData: FormData, query?: ApiOptions['query'], signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'POST', formData, query, signal }),
};

/** Unduh blob (export xlsx/csv, template) dengan cookie + CSRF. */
export async function apiDownload(path: string, query?: ApiOptions['query']): Promise<Blob> {
  const url = new URL(path, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, String(value));
  }
  const headers: Record<string, string> = {};
  const csrf = readCsrfToken();
  if (csrf) headers[CSRF_HEADER] = csrf;
  const response = await fetch(url.toString(), { headers, credentials: 'same-origin' });
  if (!response.ok) {
    throw new ApiRequestError(response.status, {
      code: 'INTERNAL_ERROR',
      message: `Gagal mengunduh (HTTP ${response.status})`,
    });
  }
  return response.blob();
}

/** Simpan blob sebagai berkas unduhan di browser. */
export function saveBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}
