import { prisma } from '@/lib/prisma';
import { ApiError, created, handle, ok, parseBody } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { createSubjectSchema } from '@/lib/validators/subject';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * GET /api/subjects - daftar mata pelajaran. Dipakai pilihan mapel pada
 * kelompok soal, filter bank soal, dan pengelompokan ujian.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);

  const subjects = await prisma.subject.findMany({
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  return ok(subjects);
});

/**
 * POST /api/subjects - buat mata pelajaran baru (guru/admin) agar bank soal
 * dan ujian dapat dikelompokkan per mapel tanpa menunggu seeder.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireStaff(request);
  const body = await parseBody(request, createSubjectSchema);

  // Nama unik di DB; cek case-insensitive agar "mtk" vs "MTK" tidak lolos
  // lalu tumbang sebagai 409 generik dari constraint.
  const duplicate = await prisma.subject.findFirst({
    where: { name: { equals: body.name, mode: 'insensitive' } },
    select: { id: true, name: true },
  });
  if (duplicate) {
    throw ApiError.unprocessable(`Mata pelajaran "${duplicate.name}" sudah ada`, {
      name: 'Sudah terdaftar',
    });
  }

  const subject = await prisma.subject.create({
    data: { name: body.name },
    select: { id: true, name: true },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'subject.create',
    entityType: 'subject',
    entityId: subject.id,
    metadata: { name: subject.name },
    request,
  });

  return created(subject);
});
