import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok, parseBody, parseQuery } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { enrollStudentsSchema } from '@/lib/validators/master';
import { z } from 'zod';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const ROSTER_SELECT = {
  id: true,
  student: {
    select: {
      id: true,
      nis: true,
      user: { select: { id: true, name: true, gender: true, username: true } },
    },
  },
} as const;

type RosterEntry = {
  id: number;
  student: { id: number; nis: string; user: { id: number; name: string; gender: string | null; username: string } };
};

function rosterDto(entry: RosterEntry) {
  return {
    siswaId: entry.student.id,
    userId: entry.student.user.id,
    nis: entry.student.nis,
    name: entry.student.user.name,
    username: entry.student.user.username,
    gender: entry.student.user.gender,
  };
}

/** GET /api/classes/{id}/students - roster kelas. */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  await requireStaff(request);
  const { id } = await context.params;
  const classId = assertId(id);

  const entries = await prisma.studentClass.findMany({
    where: { classId },
    select: ROSTER_SELECT,
    orderBy: { student: { user: { name: 'asc' } } },
  });

  return ok(entries.map(rosterDto));
});

/** POST /api/classes/{id}/students - daftarkan siswa ke kelas. */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const classId = assertId(id);
  const body = await parseBody(request, enrollStudentsSchema);

  const kelas = await prisma.class.findUnique({
    where: { id: classId },
    select: { id: true, academicYearId: true },
  });
  if (!kelas) throw ApiError.notFound();

  const siswaRows = await prisma.siswa.findMany({
    where: { id: { in: body.studentIds } },
    select: { id: true },
  });
  if (siswaRows.length !== body.studentIds.length) {
    throw ApiError.unprocessable('Sebagian id siswa tidak ditemukan');
  }

  await prisma.$transaction(async (tx) => {
    if (body.replaceExisting) {
      // Siswa hanya punya satu kelas per tahun ajaran yang sama.
      await tx.studentClass.deleteMany({
        where: {
          studentId: { in: body.studentIds },
          class: { academicYearId: kelas.academicYearId },
        },
      });
    }
    await tx.studentClass.createMany({
      data: body.studentIds.map((studentId) => ({ studentId, classId })),
      skipDuplicates: true,
    });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'class.enroll',
    entityType: 'class',
    entityId: classId,
    metadata: { count: body.studentIds.length },
    request,
  });

  const entries = await prisma.studentClass.findMany({ where: { classId }, select: ROSTER_SELECT });
  return ok(entries.map(rosterDto));
});

/** DELETE /api/classes/{id}/students?studentId= - keluarkan siswa dari kelas. */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const classId = assertId(id);
  const query = parseQuery(request, z.object({ studentId: z.coerce.number().int().min(1) }));

  await prisma.studentClass.deleteMany({ where: { classId, studentId: query.studentId } });

  writeAudit({
    actorId: auth.user.id,
    action: 'class.remove_student',
    entityType: 'class',
    entityId: classId,
    metadata: { studentId: query.studentId },
    request,
  });

  return ok({ message: 'Siswa dikeluarkan dari kelas' });
});
