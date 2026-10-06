import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody } from '@/lib/http';
import { hashPassword, hashToken } from '@/lib/crypto';
import { resetPasswordSchema } from '@/lib/validators/auth';
import { rateLimit, rateLimitIp } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/reset-password - pakai token dari email untuk menyetel password baru.
 *
 * Setelah berhasil, seluruh session web dan auth_sessions milik user dicabut:
 * reset password biasanya dilakukan karena akun diduga disusupi, jadi perangkat
 * lain tidak boleh tetap login.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, resetPasswordSchema);

  // Batasi tebakan token: 32 byte acak praktis tak bisa ditebak, tapi batas
  // laju menahan brute-force buta dan membatasi beban lookup tokenHash.
  const ip = clientIp(request) ?? 'unknown';
  await rateLimitIp('reset', ip === 'unknown' ? undefined : ip, 20, 500, 900);

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(body.token) },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    throw ApiError.unprocessable('Token reset tidak valid atau sudah kedaluwarsa');
  }

  const passwordHash = await hashPassword(body.newPassword);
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
    prisma.authSession.updateMany({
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
