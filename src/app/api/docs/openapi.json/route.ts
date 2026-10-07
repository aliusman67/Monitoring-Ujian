import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { handle } from '@/lib/http';
import { openApiSpec } from '@/lib/openapi';

export const dynamic = 'force-dynamic';

/**
 * GET /api/docs/openapi.json - dokumen OpenAPI 3.0 mentah.
 *
 * KHUSUS ADMIN. Sebelumnya route ini statis & publik; kini speks API
 * (permukaan endpoint, skema request/response) dianggap informasi internal
 * dan hanya boleh dibaca oleh admin — jalur cookie web (`exam_session`)
 * maupun Bearer JWT dari klien API/mobile. Anonim -> 401, role lain -> 403.
 *
 * Sengaja TANPA selubung { success, data }: konsumen (Swagger UI, curl,
 * codegen) mengharapkan spesifikasi standar.
 */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  return NextResponse.json(openApiSpec, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
});
