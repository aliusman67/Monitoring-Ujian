import { PrismaClient } from '@prisma/client';
import { env } from './env';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Debug mode (lihat env.ts): logging longgar hanya saat DEBUG_MODE aktif;
    // di produksi env.debug dipaksa false sehingga log tetap minimal.
    log: env.debug ? ['warn', 'error'] : ['error'],
  });

// Hindari membuat koneksi baru setiap hot-reload di dev
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
