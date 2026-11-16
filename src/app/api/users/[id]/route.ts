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
 * DELETE /api/users/{id} - kebijakan default tetap soft delete: penghapusan
 * baris merusak jejak hasil ujian & audit.
 * - `?hard=true`          : hapus baris hanya bila belum ada riwayat/konten.
 * - `?hard=true&cascade=true` : hapus baris BESERTA riwayat ujian & konten
 *   buatan pengguna (dipakai untuk membersihkan data testing). Quiz yang
 *   masih `ongoing` tetap ditolak — akhiri dulu.
 */
export const DELETE = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const userId = assertId(id);
  const search = new URL(request.url).searchParams;
  const hard = search.get('hard') === 'true';
  const cascade = search.get('cascade') === 'true';

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true },
  });
  if (!existing) throw ApiError.notFound();
  if (auth.user.id === userId) {
    throw ApiError.unprocessable('Anda tidak dapat menghapus akun sendiri');
  }

  let auditAction = 'user.deactivate';
  let auditMetadata: Record<string, unknown> | undefined;

  if (hard && cascade) {
    const ongoing = await prisma.quiz.count({ where: { createdBy: userId, status: 'ongoing' } });
    if (ongoing > 0) {
      throw ApiError.conflict(
        'Pengguna memiliki quiz yang sedang berlangsung. Akhiri quiz terlebih dahulu.',
      );
    }
    // Urutan wajib mengikuti FK Restrict (lihat DELETE /api/quizzes/{id}):
    // jawaban & pelanggaran → peserta → target/kelas → soal/kelompok → quiz → user.
    // Session, AuthSession, PasswordResetToken, ImportJob ikut terhapus via
    // cascade DB; AuditLog.actor ter-set NULL.
    auditMetadata = await prisma.$transaction(async (tx) => {
      const ownedQuizzes = await tx.quiz.findMany({
        where: { createdBy: userId },
        select: { id: true },
      });
      const ownedGroups = await tx.questionGroup.findMany({
        where: { createdBy: userId },
        select: { id: true },
      });
      const quizIds = ownedQuizzes.map((quiz) => quiz.id);
      const groupIds = ownedGroups.map((group) => group.id);
      // Peserta milik pengguna ini + peserta di quiz buatannya (riwayat siswa
      // lain di quiz milik guru ini ikut terhapus — konsekuensi cascade).
      const participantFilter = { OR: [{ userId }, { quizId: { in: quizIds } }] };

      const violations = await tx.violation.deleteMany({ where: { participant: participantFilter } });
      const answers = await tx.quizAnswer.deleteMany({ where: { participant: participantFilter } });
      const participants = await tx.quizParticipant.deleteMany({ where: participantFilter });
      const targets = await tx.quizTarget.deleteMany({
        where: { OR: [{ student: { userId } }, { quizId: { in: quizIds } }] },
      });
      const classEnrollments = await tx.studentClass.deleteMany({ where: { student: { userId } } });
      const questions = await tx.question.deleteMany({ where: { questionGroupId: { in: groupIds } } });
      await tx.questionGroup.deleteMany({ where: { createdBy: userId } });
      await tx.quiz.deleteMany({ where: { createdBy: userId } });
      await tx.user.delete({ where: { id: userId } });

      return {
        cascade: true,
        participantsDeleted: participants.count,
        answersDeleted: answers.count,
        violationsDeleted: violations.count,
        quizzesDeleted: quizIds.length,
        groupsDeleted: groupIds.length,
        questionsDeleted: questions.count,
        targetsDeleted: targets.count,
        classEnrollmentsDeleted: classEnrollments.count,
      };
    });
    auditAction = 'user.hard_delete_cascade';
  } else if (hard) {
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
    auditAction = 'user.hard_delete';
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
    action: auditAction,
    entityType: 'user',
    entityId: userId,
    metadata: auditMetadata,
    request,
  });

  return noContent();
});
