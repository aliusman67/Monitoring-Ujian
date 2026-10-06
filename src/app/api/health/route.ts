import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';

export const dynamic = 'force-dynamic';

/** GET /api/health - cek liveness API dan konektivitas database (untuk Docker healthcheck). */
export const GET = handle(async () => {
  const startedAt = Date.now();
  let database: 'up' | 'down' = 'up';

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }

  return ok({
    status: database === 'up' ? 'healthy' : 'degraded',
    database,
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  });
});
