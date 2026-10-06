import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { redisConfigured, redisReady } from '@/lib/redis';

export const dynamic = 'force-dynamic';

/**
 * GET /api/health - cek liveness API, konektivitas database, dan backend cache
 * (untuk Docker healthcheck). `cache` dilaporkan tanpa round-trip ping:
 * 'redis' bila koneksi sudah ready, 'memory' selain itu.
 */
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
    cache: redisReady() ? 'redis' : 'memory',
    cacheConfigured: redisConfigured(),
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  });
});
