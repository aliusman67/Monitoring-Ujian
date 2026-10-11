import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, noContent, ok, parseBody } from '@/lib/http';
import { requireAdmin, invalidateUserCache } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import { updateUserSchema } from '@/lib/validators/user';
import { revokeAllAuthSessions, revokeAllSessions } from '@/lib/session';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** GET /api/users/{id} - detail pengguna (admin). */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  await requireAdmin(request);
  const { id } = await context.params;
  const userId = assertId(id);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      name: true,
      email: true,
      phone: true,
      gender: true,
      avatarUrl: true,
      status: true,
      mustChangePw: true,
      lastLoginAt: true,
      deactivatedAt: true,
      createdAt: true,
      role: { select: { name: true } },
      siswa: {
        select: {
          nis: true,
          agama: true,
          studentClasses: {
            select: { class: { select: { id: true, name: true, academicYearId: true } } },
          },
        },
      },
      guru: { select: { nip: true } },
    },
  });
  if (!user) throw ApiError.notFound();

  const { role, siswa, guru, ...rest } = user;
  return ok({
    ...rest,
    role: role.name,
    nis: siswa?.nis ?? null,
    nip: guru?.nip ?? null,
    agama: siswa?.agama ?? null,
    classes: siswa?.studentClasses.map((entry) => entry.class) ?? [],
  });
});

/** PATCH /api/users/{id} - perbarui profil / status (admin). */
export const PATCH = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const userId = assertId(id);
  const body = await parseBody(request, updateUserSchema);

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true, siswa: { select: { id: true } } },
  });
  if (!existing) throw ApiError.notFound();

  if (body.status === 'inactive' && auth.user.id === userId) {
    throw ApiError.unprocessable('Anda tidak dapat menonaktifkan akun sendiri');
  }

  const { classId, nis, nip, agama, status, password, ...profile } = body;

  await prisma.$transaction(async (tx) => {
    const data: Record<string, unknown> = { ...profile };
    if (status) {
      data.status = status;
      data.deactivatedAt = status === 'inactive' ? new Date() : null;
    }
    if (password) data.passwordHash = await hashPassword(password);
    await tx.user.update({ where: { id: userId }, data });

    if ((nis || agama !== undefined) && existing.siswa) {
      await tx.siswa.update({
        where: { userId },
        data: { ...(nis ? { nis } : {}), ...(agama !== undefined ? { agama } : {}) },
      });
    }
    if (nip) {
      await tx.guru.update({ where: { userId }, data: { nip } });
    }
    if (classId !== undefined && existing.siswa) {
      await tx.studentClass.deleteMany({ where: { studentId: existing.siswa.id } });
      if (classId !== null) {
        await tx.studentClass.create({ data: { studentId: existing.siswa.id, classId } });
      }
    }
  });

  if (status === 'inactive') {
    await Promise.all([revokeAllSessions(userId), revokeAllAuthSessions(userId)]);
  }
  invalidateUserCache(userId);

  writeAudit({
    actorId: auth.user.id,
    action: status === 'inactive' ? 'user.deactivate' : 'user.update',
    entityType: 'user',
    entityId: userId,
    request,
  });

  return ok({ message: 'Pengguna diperbarui' });
});

/**
 * DELETE /api/users/{id} - penonaktifan (soft delete) sesuai kebijakan:
 * penghapusan baris merusak jejak hasil ujian & audit. `?hard=true` hanya
 * boleh bila pengguna belum pernah punya riwayat ujian/quiz.
 */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const userId = assertId(id);
  const hard = new URL(request.url).searchParams.get('hard') === 'true';

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true },
  });
  if (!existing) throw ApiError.notFound();
  if (auth.user.id === userId) {
    throw ApiError.unprocessable('Anda tidak dapat menghapus akun sendiri');
  }

  if (hard) {
    const [participations, ownedQuizzes, ownedGroups] = await prisma.$transaction([
      prisma.quizParticipant.count({ where: { userId } }),
      prisma.quiz.count({ where: { createdBy: userId } }),
      prisma.questionGroup.count({ where: { createdBy: userId } }),
    ]);
    if (participations > 0 || ownedQuizzes > 0 || ownedGroups > 0) {
      throw ApiError.conflict(
        'Pengguna memiliki riwayat ujian atau konten; gunakan penonaktifan (soft delete)',
      );
    }
    await prisma.user.delete({ where: { id: userId } });
  } else {
    await prisma.user.update({
      where: { id: userId },
      data: { status: 'inactive', deactivatedAt: new Date() },
    });
    await Promise.all([revokeAllSessions(userId), revokeAllAuthSessions(userId)]);
  }

  invalidateUserCache(userId);
  writeAudit({
    actorId: auth.user.id,
    action: hard ? 'user.hard_delete' : 'user.deactivate',
    entityType: 'user',
    entityId: userId,
    request,
  });

  return noContent();
});
