import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { requireStaff } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/subjects - daftar mata pelajaran (read-only; data master diisi
 * seeder). Dipakai pilihan mapel pada kelompok soal.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);

  const subjects = await prisma.subject.findMany({
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  return ok(subjects);
});
