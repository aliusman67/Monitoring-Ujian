import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { createSubjectSchema, listSubjectsSchema } from '@/lib/validators/master';
import { skipTake } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

// Batasi kolom pengurutan agar sortBy sembarang dari klien tidak menembus ke query.
const SORTABLE = new Set(['code', 'name', 'createdAt', 'updatedAt']);

/**
 * GET /api/subjects - daftar mata pelajaran untuk staf (admin & guru).
 *
 * Cukup requireStaff karena guru butuh daftar ini saat menyusun soal/quiz.
 * Pencarian menyasar kode maupun nama supaya mapel cepat ditemukan.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listSubjectsSchema);

  const where: Prisma.SubjectWhereInput = {};
  if (query.isActive !== undefined) where.isActive = query.isActive;
  if (query.search) {
    where.OR = [
      { code: { contains: query.search, mode: 'insensitive' } },
      { name: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const sortBy = query.sortBy && SORTABLE.has(query.sortBy) ? query.sortBy : 'createdAt';
  // cast: key pengurutan dinamis tidak bisa diketik statis.
  const orderBy = { [sortBy]: query.sortDir } as unknown as Prisma.SubjectOrderByWithRelationInput;

  const [items, total] = await Promise.all([
    prisma.subject.findMany({
      where,
      orderBy,
      ...skipTake(query),
      // Sertakan jumlah soal & quiz agar admin paham dampak sebelum menonaktifkan.
      include: { _count: { select: { questions: true, quizzes: true } } },
    }),
    prisma.subject.count({ where }),
  ]);

  return paginated(items, buildPageMeta(query.page, query.perPage, total));
});

/** POST /api/subjects - buat mata pelajaran baru. Hanya admin (master data). */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const body = await parseBody(request, createSubjectSchema);

  const subject = await prisma.subject.create({
    data: { code: body.code, name: body.name },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'subject.create',
    entityType: 'subject',
    entityId: subject.id,
    metadata: { code: subject.code },
    request,
  });

  return created(subject);
});
