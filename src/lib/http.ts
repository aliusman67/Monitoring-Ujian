import { NextResponse } from 'next/server';
import { ZodError, type TypeOf, type ZodTypeAny } from 'zod';
import { Prisma } from '@prisma/client';
import { env } from './env';

/**
 * Bentuk respons seragam untuk seluruh endpoint:
 *   sukses -> { success: true, data, meta? }
 *   gagal  -> { success: false, error: { code, message, details? } }
 */

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNPROCESSABLE'
  | 'RATE_LIMITED'
  | 'SIGNATURE_INVALID'
  | 'PAYLOAD_TOO_LARGE'
  | 'SESSION_ACTIVE'
  | 'INTERNAL_ERROR';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  SIGNATURE_INVALID: 401,
  PAYLOAD_TOO_LARGE: 413,
  SESSION_ACTIVE: 409,
  INTERNAL_ERROR: 500,
};

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get status() {
    return STATUS_BY_CODE[this.code];
  }

  static unauthorized(message = 'Autentikasi diperlukan') {
    return new ApiError('UNAUTHORIZED', message);
  }
  static forbidden(message = 'Anda tidak memiliki akses ke sumber daya ini') {
    return new ApiError('FORBIDDEN', message);
  }
  static notFound(message = 'Data tidak ditemukan') {
    return new ApiError('NOT_FOUND', message);
  }
  static conflict(message: string, details?: unknown) {
    return new ApiError('CONFLICT', message, details);
  }
  static unprocessable(message: string, details?: unknown) {
    return new ApiError('UNPROCESSABLE', message, details);
  }
  static signatureInvalid(message = 'Tanda tangan request tidak valid, kedaluwarsa, atau merupakan replay') {
    return new ApiError('SIGNATURE_INVALID', message);
  }
  static payloadTooLarge(message = 'Ukuran body melebihi batas') {
    return new ApiError('PAYLOAD_TOO_LARGE', message);
  }
  /** Login siswa kedua ditolak karena masih ada sesi aktif di perangkat lain. */
  static sessionActive(details?: { retryAfterSeconds: number; device?: string; lastActiveAt?: string }) {
    return new ApiError(
      'SESSION_ACTIVE',
      'Akun ini sedang aktif di perangkat lain. Keluar dari perangkat tersebut, tunggu beberapa menit, atau minta guru/admin mereset sesi, lalu coba lagi.',
      details,
    );
  }
}

/**
 * Batas keras ukuran body JSON yang di-parse `parseBody`. Tanpa ini, klien
 * (atau skrip jahat yang sudah punya token valid) bisa mengirim payload
 * puluhan MB yang di-buffer penuh sebelum zod sempat menolak.
 */
export const MAX_JSON_BODY_BYTES = 1_048_576; // 1 MB

export interface PageMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

/**
 * NextResponse.json melempar TypeError untuk BigInt (id `violations` dan
 * `quiz_answers`) dan mengirim Decimal sebagai objek internal decimal.js.
 * Konversi rekursif BigInt/Decimal -> number menjaga seluruh envelope aman
 * dikirim ke klien tanpa setiap route harus mengingatnya.
 */
function serializePayload(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Prisma.Decimal) return Number(value);
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(serializePayload);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = serializePayload(item);
    return out;
  }
  return value;
}

export function ok<T>(data: T, meta?: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json(serializePayload({ success: true, data, ...(meta ? { meta } : {}) }), init);
}

export function created<T>(data: T, meta?: Record<string, unknown>) {
  return ok(data, meta, { status: 201 });
}

export function noContent() {
  return new NextResponse(null, { status: 204 });
}

export function paginated<T>(items: T[], meta: PageMeta) {
  return NextResponse.json(serializePayload({ success: true, data: items, meta }));
}

export function errorResponse(code: ApiErrorCode, message: string, details?: unknown) {
  return NextResponse.json(
    serializePayload({ success: false, error: { code, message, ...(details ? { details } : {}) } }),
    { status: STATUS_BY_CODE[code] },
  );
}

/** Ubah ZodError menjadi map field -> pesan agar mudah dipakai form di frontend. */
function zodDetails(error: ZodError) {
  const details: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_';
    if (!details[path]) details[path] = issue.message;
  }
  return details;
}

/**
 * Bungkus setiap route handler: menerjemahkan exception menjadi respons API
 * yang konsisten, dan mencegah detail internal bocor ke klien.
 */
export function handle<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof ApiError) {
        return errorResponse(error.code, error.message, error.details);
      }
      if (error instanceof ZodError) {
        return errorResponse('VALIDATION_ERROR', 'Data yang dikirim tidak valid', zodDetails(error));
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          const fields = (error.meta?.target as string[] | undefined)?.join(', ') ?? 'data';
          return errorResponse('CONFLICT', `Nilai pada ${fields} sudah digunakan`);
        }
        if (error.code === 'P2025') {
          return errorResponse('NOT_FOUND', 'Data tidak ditemukan');
        }
        if (error.code === 'P2003') {
          return errorResponse('CONFLICT', 'Data masih direferensikan oleh entitas lain');
        }
      }
      console.error('[api] unhandled error:', error);
      return errorResponse('INTERNAL_ERROR', 'Terjadi kesalahan pada server');
    }
  };
}

/**
 * Parse + validasi JSON body. Melempar ZodError yang ditangkap oleh handle().
 *
 * Generic-nya mengikat ke skema, bukan ke tipe hasil, supaya `.default()` dan
 * `.transform()` tetap bekerja - tipe masukan dan keluaran skema memang berbeda
 * dalam kasus itu.
 */
export async function parseBody<S extends ZodTypeAny>(
  request: Request,
  schema: S,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): Promise<TypeOf<S>> {
  // Tolak berdasarkan header sebelum body di-buffer; bila header absen
  // (chunked) ukuran diperiksa setelah terbaca.
  const declared = Number.parseInt(request.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw ApiError.payloadTooLarge(`Body maksimal ${Math.floor(maxBytes / 1024)} KB`);
  }

  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > maxBytes) {
      throw ApiError.payloadTooLarge(`Body maksimal ${Math.floor(maxBytes / 1024)} KB`);
    }
    raw = JSON.parse(text);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('VALIDATION_ERROR', 'Body harus berupa JSON yang valid');
  }
  return schema.parse(raw);
}

/** Parse + validasi query string. */
export function parseQuery<S extends ZodTypeAny>(request: Request, schema: S): TypeOf<S> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  return schema.parse(params);
}

export function buildPageMeta(page: number, perPage: number, total: number): PageMeta {
  return { page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)) };
}

/**
 * IP pengirim. `x-forwarded-for` HANYA dipercaya bila TRUST_PROXY aktif
 * (API berada di belakang reverse proxy yang menimpa header tersebut).
 * Tanpa proxy, header itu bisa dipalsukan per-request sehingga pembatasan
 * laju per-IP menjadi hiasan belaka.
 */
export function clientIp(request: Request): string | undefined {
  if (env.trustProxy) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      // Ambil hop TERAKHIR yang ditambahkan proxy kita sendiri, bukan nilai
      // pertama yang sepenuhnya dikendalikan klien.
      const hops = forwarded.split(',').map((hop) => hop.trim()).filter(Boolean);
      const last = hops[hops.length - 1];
      if (last) return last;
    }
    const realIp = request.headers.get('x-real-ip');
    if (realIp) return realIp;
  }
  return undefined;
}

export function userAgent(request: Request): string | undefined {
  return request.headers.get('user-agent')?.slice(0, 500) ?? undefined;
}

const ID_RE = /^[1-9][0-9]{0,14}$/;

/**
 * Validasi parameter dinamis route (`{id}`, `{participantId}`) sebelum masuk
 * ke Prisma. Tanpa ini, nilai bukan-angka memicu P2023 yang berakhir sebagai
 * 500 - membanjiri log dan mudah dipakai untuk noise. Bentuk 404 dipilih agar
 * tidak memberi sinyal berbeda dari ID yang memang tidak ada.
 */
export function assertId(value: string, message = 'Data tidak ditemukan'): number {
  if (!ID_RE.test(value)) throw ApiError.notFound(message);
  return Number(value);
}
