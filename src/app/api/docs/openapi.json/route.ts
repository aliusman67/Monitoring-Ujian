import { NextResponse } from 'next/server';
import { openApiSpec } from '@/lib/openapi';

export const dynamic = 'force-static';

/**
 * GET /api/docs/openapi.json - dokumen OpenAPI 3.0 mentah.
 * Sengaja TANPA selubung { success, data }: konsumen (Swagger UI, curl, codegen)
 * mengharapkan spesifikasi standar. Diserve statis - tidak menyentuh database,
 * tidak membocorkan informasi runtime.
 */
export function GET() {
  return NextResponse.json(openApiSpec, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
