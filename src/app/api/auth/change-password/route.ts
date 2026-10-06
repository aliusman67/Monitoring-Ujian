import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { hashPassword, verifyPassword } from '@/lib/crypto';
import { changePasswordSchema } from '@/lib/validators/auth';
import { requireAuth } from '@/lib/auth';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/change-password - ganti password sendiri.
 *
 * Session web dan auth_sessions aktif lain dicabut, tapi kredensial yang sedang
 * dipakai untuk request ini dibiarkan hidup agar pengguna tidak terlempar
 * keluar seketika.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireAuth(request);
  const body = await parseBody(request, changePasswordSchema);

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.user.id },
    select: { passwordHash: true },
  });

  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw ApiError.unprocessable('Password saat ini salah', {
      currentPassword: 'Password saat ini salah',
    });
  }

  if (await verifyPassword(body.newPassword, user.passwordHash)) {
    throw ApiError.unprocessable('Password baru harus berbeda dari password lama', {
      newPassword: 'Password baru harus berbeda dari password lama',
    });
  }

  const passwordHash = await hashPassword(body.newPassword);
  const now = new Date();

  await prisma.$transaction([
    prisma.user.update({
      where: { id: auth.user.id },
      data: { passwordHash, mustChangePw: false },
    }),
    prisma.session.updateMany({
      where: {
        userId: auth.user.id,
        revokedAt: null,
        ...(auth.sessionId ? { id: { not: auth.sessionId } } : {}),
      },
      data: { revokedAt: now },
    }),
    prisma.authSession.updateMany({
      where: { userId: auth.user.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  writeAudit({
    actorId: auth.user.id,
    action: 'auth.password_changed',
    entityType: 'user',
    entityId: auth.user.id,
    request,
  });

  return ok({ message: 'Password berhasil diubah' });
});
