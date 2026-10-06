import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { createClassroomSchema, listClassroomsSchema } from '@/lib/validators/master';
import { skipTake } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const SORTABLE = new Set(['name', 'gradeLevel', 'academicYear', 'createdAt', 'updatedAt']);

/**
 * Pastikan calon wali kelas benar-benar guru. Dipakai saat buat/ubah kelas agar
 * relasi wali kelas tidak menunjuk ke admin atau siswa.
 */
async function assertHomeroomIsTeacher(homeroomId: string): Promise<void> {
  const teacher = await prisma.user.findUnique({
    where: { id: homeroomId },
    select: { role: true },
  });
  if (!teacher || teacher.role !== Role.TEACHER) {
    throw ApiError.unprocessable('Wali kelas harus pengguna dengan role guru');
  }
}

/**
 * GET /api/classrooms - daftar kelas. Sertakan jumlah siswa (_count.enrollments)
 * dan data wali kelas untuk ditampilkan langsung di tabel manajemen.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, listClassroomsSchema);

  const where: Prisma.ClassroomWhereInput = {};
  if (query.gradeLevel !== undefined) where.gradeLevel = query.gradeLevel;
  if (query.academicYear) where.academicYear = query.academicYear;
  if (query.isActive !== undefined) where.isActive = query.isActive;
  if (query.search) where.name = { contains: query.search, mode: 'insensitive' };

  const sortBy = query.sortBy && SORTABLE.has(query.sortBy) ? query.sortBy : 'createdAt';
  // cast: key pengurutan dinamis tidak bisa diketik statis.
  const orderBy = { [sortBy]: query.sortDir } as unknown as Prisma.ClassroomOrderByWithRelationInput;

  const [items, total] = await Promise.all([
    prisma.classroom.findMany({
      where,
      orderBy,
      ...skipTake(query),
      include: {
        homeroomTeacher: { select: { id: true, fullName: true, email: true } },
        _count: { select: { enrollments: true } },
      },
    }),
    prisma.classroom.count({ where }),
  ]);

  return paginated(items, buildPageMeta(query.page, query.perPage, total));
});

/**
 * POST /api/classrooms - buat kelas baru. Hanya admin. homeroomId (bila diisi)
 * wajib mengarah ke user berperan guru.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const body = await parseBody(request, createClassroomSchema);

  if (body.homeroomId) await assertHomeroomIsTeacher(body.homeroomId);

  const classroom = await prisma.classroom.create({
    data: {
      name: body.name,
      gradeLevel: body.gradeLevel,
      academicYear: body.academicYear,
      homeroomId: body.homeroomId ?? null,
    },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'classroom.create',
    entityType: 'classroom',
    entityId: classroom.id,
    metadata: { name: classroom.name, academicYear: classroom.academicYear },
    request,
  });

  return created(classroom);
});
