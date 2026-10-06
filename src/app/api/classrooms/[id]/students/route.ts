import { Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { enrollStudentsSchema } from '@/lib/validators/master';
import { uuidSchema } from '@/lib/validators/common';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

// Body DELETE sederhana: daftar siswa yang dikeluarkan dari kelas.
const removeStudentsSchema = z.object({
  studentIds: z.array(uuidSchema).min(1, 'Pilih minimal satu siswa').max(200),
});

/** Ambil roster siswa suatu kelas, diurutkan berdasar nama. */
async function classRoster(classroomId: string) {
  const enrollments = await prisma.classEnrollment.findMany({
    where: { classroomId },
    orderBy: { student: { fullName: 'asc' } },
    select: {
      createdAt: true,
      student: { select: { id: true, fullName: true, nis: true, email: true, isActive: true } },
    },
  });
  return enrollments.map((e) => ({ ...e.student, enrolledAt: e.createdAt }));
}

/** GET - daftar siswa di kelas. */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  await requireStaff(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);

  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    select: { id: true },
  });
  if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');

  return ok({ students: await classRoster(classroomId) });
});

/**
 * POST - daftarkan siswa ke kelas. Hanya admin.
 *
 * Bila replaceExisting true, siswa dikeluarkan lebih dulu dari kelas lain pada
 * tahun ajaran yang sama - seorang siswa hanya boleh berada di satu kelas per
 * tahun ajaran. Seluruh langkah dibungkus transaksi agar konsisten.
 */
export const POST = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);
  const body = await parseBody(request, enrollStudentsSchema);

  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    select: { id: true, academicYear: true },
  });
  if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');

  const studentIds = [...new Set(body.studentIds)];

  // Pastikan semua ID benar-benar siswa sebelum didaftarkan (bukan guru/admin).
  const validCount = await prisma.user.count({
    where: { id: { in: studentIds }, role: Role.STUDENT },
  });
  if (validCount !== studentIds.length) {
    throw ApiError.unprocessable('Sebagian ID bukan siswa yang valid atau tidak ditemukan');
  }

  await prisma.$transaction(async (tx) => {
    if (body.replaceExisting) {
      await tx.classEnrollment.deleteMany({
        where: {
          studentId: { in: studentIds },
          classroomId: { not: classroomId },
          classroom: { academicYear: classroom.academicYear },
        },
      });
    }
    await tx.classEnrollment.createMany({
      data: studentIds.map((studentId) => ({ studentId, classroomId })),
      skipDuplicates: true,
    });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'classroom.enroll_students',
    entityType: 'classroom',
    entityId: classroomId,
    metadata: { count: studentIds.length, replaceExisting: body.replaceExisting },
    request,
  });

  return ok({ message: 'Siswa berhasil didaftarkan', students: await classRoster(classroomId) });
});

/** DELETE - keluarkan siswa dari kelas. Hanya admin. */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  const classroomId = uuidSchema.parse(id);
  const body = await parseBody(request, removeStudentsSchema);

  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    select: { id: true },
  });
  if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');

  const result = await prisma.classEnrollment.deleteMany({
    where: { classroomId, studentId: { in: body.studentIds } },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'classroom.remove_students',
    entityType: 'classroom',
    entityId: classroomId,
    metadata: { removed: result.count },
    request,
  });

  return ok({ message: 'Siswa berhasil dikeluarkan dari kelas', removed: result.count });
});
