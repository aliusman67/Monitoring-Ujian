import { Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { invalidateUserCache, requireAdmin, requireStaff } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';
import { uuidSchema } from '@/lib/validators/common';
import { updateUserSchema } from '@/lib/validators/user';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** Field aman untuk dikirim ke klien - sengaja tanpa passwordHash. */
const userSelect = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  nis: true,
  nip: true,
  phone: true,
  gender: true,
  avatarUrl: true,
  isActive: true,
  mustChangePw: true,
  lastLoginAt: true,
  deactivatedAt: true,
  createdAt: true,
  updatedAt: true,
  enrollments: {
    select: { classroom: { select: { id: true, name: true, gradeLevel: true, academicYear: true } } },
  },
} satisfies Prisma.UserSelect;

/** GET /api/users/{id} - detail pengguna beserta ringkasan aktivitas sesuai peran. */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  await requireStaff(request);
  const { id } = await params;
  uuidSchema.parse(id);

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      ...userSelect,
      _count: { select: { createdQuizzes: true, createdQuestions: true, participations: true } },
    },
  });
  if (!user) throw ApiError.notFound('Pengguna tidak ditemukan');

  const { enrollments, _count, ...rest } = user;

  // Guru diukur dari produksinya, siswa dari partisipasinya.
  const summary =
    rest.role === Role.TEACHER
      ? { createdQuizzes: _count.createdQuizzes, createdQuestions: _count.createdQuestions }
      : rest.role === Role.STUDENT
        ? { joinedQuizzes: _count.participations }
        : {};

  return ok({
    ...rest,
    classrooms: enrollments.map((e) => e.classroom),
    summary,
  });
});

/**
 * PATCH /api/users/{id} - perbarui pengguna (admin).
 *
 * Mengganti password atau menonaktifkan akun langsung mencabut seluruh sesi dan
 * refresh token milik pengguna, sehingga kredensial lama tidak bisa dipakai lagi.
 */
export const PATCH = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  uuidSchema.parse(id);
  const body = await parseBody(request, updateUserSchema);

  const existing = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
  if (!existing) throw ApiError.notFound('Pengguna tidak ditemukan');

  // Konsistensi identitas-role, sejajar dengan skema create: NIS milik siswa,
  // NIP milik guru/admin. Tanpa ini PATCH bisa memasang NIP ke akun siswa atau
  // menanggalkan identifier login yang dipakai pembangkit password default.
  if (body.nis !== undefined && existing.role !== Role.STUDENT) {
    throw ApiError.unprocessable('NIS hanya dapat dipasang pada akun siswa');
  }
  if (body.nip !== undefined && existing.role === Role.STUDENT) {
    throw ApiError.unprocessable('NIP tidak dapat dipasang pada akun siswa');
  }

  // Validasi keunikan dengan pesan jelas sebelum menyentuh database.
  if (body.email || body.nis || body.nip) {
    const [emailClash, nisClash, nipClash] = await Promise.all([
      body.email
        ? prisma.user.findFirst({ where: { email: body.email, id: { not: id } }, select: { id: true } })
        : null,
      body.nis
        ? prisma.user.findFirst({ where: { nis: body.nis, id: { not: id } }, select: { id: true } })
        : null,
      body.nip
        ? prisma.user.findFirst({ where: { nip: body.nip, id: { not: id } }, select: { id: true } })
        : null,
    ]);
    if (emailClash) throw ApiError.conflict('Email sudah terdaftar');
    if (nisClash) throw ApiError.conflict('NIS sudah terdaftar');
    if (nipClash) throw ApiError.conflict('NIP sudah terdaftar');
  }

  const now = new Date();
  const data: Prisma.UserUpdateInput = {};
  if (body.email !== undefined) data.email = body.email;
  if (body.fullName !== undefined) data.fullName = body.fullName;
  if (body.phone !== undefined) data.phone = body.phone;
  if (body.gender !== undefined) data.gender = body.gender;
  if (body.avatarUrl !== undefined) data.avatarUrl = body.avatarUrl;
  if (body.nis !== undefined) data.nis = body.nis;
  if (body.nip !== undefined) data.nip = body.nip;

  if (body.isActive !== undefined) {
    data.isActive = body.isActive;
    data.deactivatedAt = body.isActive ? null : now;
  }

  const passwordChanged = body.password !== undefined;
  if (passwordChanged) data.passwordHash = await hashPassword(body.password!);

  // Cabut akses saat kredensial berubah atau akun dinonaktifkan.
  const revokeAccess = passwordChanged || body.isActive === false;

  // Sinkronisasi kelas hanya untuk siswa; null berarti keluarkan dari semua kelas.
  const syncEnrollment = existing.role === Role.STUDENT && body.classroomId !== undefined;
  if (syncEnrollment && body.classroomId) {
    const classroom = await prisma.classroom.findUnique({ where: { id: body.classroomId }, select: { id: true } });
    if (!classroom) throw ApiError.notFound('Kelas tidak ditemukan');
  }

  const ops: Prisma.PrismaPromise<unknown>[] = [prisma.user.update({ where: { id }, data })];

  if (syncEnrollment) {
    // Hapus enrollment lama lalu buat yang baru (model satu-kelas per siswa).
    ops.push(prisma.classEnrollment.deleteMany({ where: { studentId: id } }));
    if (body.classroomId) {
      ops.push(prisma.classEnrollment.create({ data: { studentId: id, classroomId: body.classroomId } }));
    }
  }

  if (revokeAccess) {
    ops.push(
      prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } }),
      prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } }),
    );
  }

  await prisma.$transaction(ops);

  // Profil/aktivasi berubah -> buang cache bearer untuk user ini seketika.
  invalidateUserCache(id);

  writeAudit({
    actorId: auth.user.id,
    action: 'user.update',
    entityType: 'user',
    entityId: id,
    metadata: { fields: Object.keys(body), revokeAccess },
    request,
  });

  const updated = await prisma.user.findUniqueOrThrow({ where: { id }, select: userSelect });
  const { enrollments, ...rest } = updated;
  return ok({
    ...rest,
    classrooms: rest.role === Role.STUDENT ? enrollments.map((e) => e.classroom) : undefined,
  });
});

/**
 * DELETE /api/users/{id} - nonaktifkan pengguna (soft delete).
 *
 * Data historis ujian wajib tetap utuh untuk audit, jadi pengguna dinonaktifkan,
 * bukan dihapus. Admin tidak boleh menonaktifkan dirinya sendiri agar sistem
 * tidak terkunci tanpa administrator.
 */
export const DELETE = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireAdmin(request);
  const { id } = await params;
  uuidSchema.parse(id);

  if (auth.user.id === id) {
    throw ApiError.unprocessable('Anda tidak dapat menonaktifkan akun Anda sendiri');
  }

  const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!user) throw ApiError.notFound('Pengguna tidak ditemukan');

  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { isActive: false, deactivatedAt: now } }),
    prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } }),
    prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } }),
  ]);

  invalidateUserCache(id);

  writeAudit({
    actorId: auth.user.id,
    action: 'user.deactivate',
    entityType: 'user',
    entityId: id,
    request,
  });

  return ok({ message: 'Pengguna berhasil dinonaktifkan' });
});
