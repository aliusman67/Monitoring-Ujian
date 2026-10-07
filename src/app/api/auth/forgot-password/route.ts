import { prisma } from '@/lib/prisma';
import { clientIp, handle, ok, parseBody } from '@/lib/http';
import { generateToken, hashToken } from '@/lib/crypto';
import { forgotPasswordSchema } from '@/lib/validators/auth';
import { env } from '@/lib/env';
import { rateLimit, rateLimitIp } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/forgot-password - minta tautan reset password.
 *
 * Selalu membalas sukses, baik akun terdaftar maupun tidak, supaya endpoint
 * ini tidak bisa dipakai untuk memetakan akun yang ada (user enumeration).
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, forgotPasswordSchema);
  const ip = clientIp(request) ?? 'unknown';
  const identifierKey = body.identifier.toLowerCase();

  await rateLimitIp('forgot', ip === 'unknown' ? undefined : ip, 10, 300, 900);
  await rateLimit(`forgot:id:${identifierKey}`, 3, 900);

  const genericResponse = ok({
    message: 'Jika akun terdaftar, tautan reset password telah dikirim',
  });

  // Identifier sama dengan jalur login: username ATAU NIP guru.
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: body.identifier }, { guru: { nip: body.identifier } }] },
    select: { id: true, status: true },
  });

  if (!user || user.status !== 'active') return genericResponse;

  const rawToken = generateToken(32);
  const expiresAt = new Date(Date.now() + env.passwordResetTtlMinutes * 60 * 1000);

  await prisma.$transaction([
    // Batalkan permintaan sebelumnya agar hanya satu tautan yang aktif.
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt },
    }),
  ]);

  const resetUrl = `${env.appUrl}/reset-password?token=${rawToken}`;

  // TODO: kirim lewat layanan email. Selama development (DEBUG_MODE aktif),
  // token dicetak ke log server agar alur reset dapat diuji tanpa SMTP.
  // Di production debug dipaksa mati sehingga tautan tidak pernah bocor.
  if (env.debug) {
    console.info(`[auth] tautan reset password untuk ${body.identifier}: ${resetUrl}`);
  }

  writeAudit({
    actorId: user.id,
    action: 'auth.password_reset_requested',
    entityType: 'user',
    entityId: user.id,
    request,
  });

  return genericResponse;
});
