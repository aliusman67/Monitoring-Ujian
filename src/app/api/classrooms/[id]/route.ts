import { Prisma, QuizStatus, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { updateClassroomSchema } from '@/lib/validators/master';
import { uuidSchema } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Pastikan calon wali kelas benar-benar guru. */
async function assertHomeroomIsTeacher(homeroomId: string): Promise<void> {
  const teacher = await prisma.user.findUnique({
    where: { id: homeroomId },
    select: { role: true },
  });
  if (!teacher || teacher.role !== Role.TEACHER) {
    throw ApiError.unprocessable('Wali kelas harus pengguna dengan role guru');
  }
}

/** GET /api/classrooms/:id - detail kelas beserta daftar siswa. */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  await requireStaff(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);

  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    include: {
      homeroomTeacher: { select: { id: true, fullName: true, email: true } },
      enrollments: {
        orderBy: { student: { fullName: 'asc' } },
        select: {
          student: { select: { id: true, fullName: true, nis: true, email: true, isActive: true } },
        },
      },
      _count: { select: { enrollments: true } },
    },
  });
  if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');

  const { enrollments, ...rest } = classroom;
  return ok({ ...rest, students: enrollments.map((e) => e.student) });
});

/** PATCH /api/classrooms/:id - ubah sebagian field. Hanya admin. */
export const PATCH = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);
  const body = await parseBody(request, updateClassroomSchema);

  const data: Prisma.ClassroomUpdateInput = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.gradeLevel !== undefined) data.gradeLevel = body.gradeLevel;
  if (body.academicYear !== undefined) data.academicYear = body.academicYear;
  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (body.homeroomId !== undefined) {
    if (body.homeroomId) {
      await assertHomeroomIsTeacher(body.homeroomId);
      data.homeroomTeacher = { connect: { id: body.homeroomId } };
    } else {
      // null eksplisit berarti lepas wali kelas.
      data.homeroomTeacher = { disconnect: true };
    }
  }
  if (Object.keys(data).length === 0) {
    throw ApiError.unprocessable('Tidak ada perubahan yang dikirim');
  }

  const classroom = await prisma.classroom.update({ where: { id: classroomId }, data });

  writeAudit({
    actorId: auth.user.id,
    action: 'classroom.update',
    entityType: 'classroom',
    entityId: classroom.id,
    metadata: { fields: Object.keys(data) },
    request,
  });

  return ok(classroom);
});

/**
 * DELETE /api/classrooms/:id - soft delete (isActive:false).
 *
 * Ditolak bila kelas masih menjadi target quiz berstatus SCHEDULED/ONGOING:
 * menonaktifkan kelas saat ujian terjadwal/berlangsung akan membingungkan
 * peserta dan memutus relasi target.
 */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);

  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    select: { id: true },
  });
  if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');

  const blocking = await prisma.quizTarget.findFirst({
    where: {
      classroomId,
      quiz: { status: { in: [QuizStatus.SCHEDULED, QuizStatus.ONGOING] } },
    },
    select: { id: true },
  });
  if (blocking) {
    throw ApiError.conflict('Kelas masih menjadi target quiz terjadwal/berlangsung, tidak dapat dinonaktifkan');
  }

  await prisma.classroom.update({ where: { id: classroomId }, data: { isActive: false } });

  writeAudit({
    actorId: auth.user.id,
    action: 'classroom.deactivate',
    entityType: 'classroom',
    entityId: classroomId,
    request,
  });

  return ok({ message: 'Kelas berhasil dinonaktifkan', id: classroomId });
});
