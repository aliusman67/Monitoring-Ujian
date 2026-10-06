import { NextResponse } from 'next/server';
import { ZodError, type TypeOf, type ZodTypeAny } from 'zod';
import { Prisma } from '@prisma/client';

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
  | 'INTERNAL_ERROR';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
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
}

export interface PageMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export function ok<T>(data: T, meta?: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json({ success: true, data, ...(meta ? { meta } : {}) }, init);
}

export function created<T>(data: T, meta?: Record<string, unknown>) {
  return ok(data, meta, { status: 201 });
}

export function noContent() {
  return new NextResponse(null, { status: 204 });
}

export function paginated<T>(items: T[], meta: PageMeta) {
  return NextResponse.json({ success: true, data: items, meta });
}

export function errorResponse(code: ApiErrorCode, message: string, details?: unknown) {
  return NextResponse.json(
    { success: false, error: { code, message, ...(details ? { details } : {}) } },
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
): Promise<TypeOf<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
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

export function clientIp(request: Request): string | undefined {
  const headers = request.headers;
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim();
  return headers.get('x-real-ip') ?? undefined;
}

export function userAgent(request: Request): string | undefined {
  return request.headers.get('user-agent')?.slice(0, 500) ?? undefined;
}
