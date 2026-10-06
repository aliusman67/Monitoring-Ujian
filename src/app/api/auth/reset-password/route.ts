import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseBody } from '@/lib/http';
import { hashPassword, hashToken } from '@/lib/crypto';
import { resetPasswordSchema } from '@/lib/validators/auth';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/reset-password - pakai token dari email untuk menyetel password baru.
 *
 * Setelah berhasil, seluruh session dan refresh token milik user dicabut:
 * reset password biasanya dilakukan karena akun diduga disusupi, jadi perangkat
 * lain tidak boleh tetap login.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, resetPasswordSchema);

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(body.token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    throw ApiError.unprocessable('Token reset tidak valid atau sudah kedaluwarsa');
  }

  const passwordHash = await hashPassword(body.password);
  const now = new Date();

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash, mustChangePw: false },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: now },
    }),
    prisma.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);

  writeAudit({
    actorId: record.userId,
    action: 'auth.password_reset',
    entityType: 'user',
    entityId: record.userId,
    request,
  });

  return ok({ message: 'Password berhasil diperbarui. Silakan login kembali' });
});
