import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { generateToken, hashToken, safeEqual } from '@/lib/crypto';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '@/lib/jwt';
import { refreshSchema } from '@/lib/validators/auth';
import { env } from '@/lib/env';
import { rateLimit, rateLimitIp } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';
import { REVOKE_RESET } from '@/lib/services/student-session';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/refresh - tukar refresh token dengan access token baru.
 *
 * Memakai rotasi: setiap refresh menghasilkan baris auth_sessions baru dan
 * mencabut yang lama (replaced_by_id). Jika token yang sudah dicabut dipakai
 * lagi, itu indikasi token dicuri, maka seluruh sesi milik user ikut dicabut.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, refreshSchema);
  const ip = clientIp(request) ?? 'unknown';

  // Rotasi refresh adalah endpoint "tukar kredensial panjang-umur dengan akses
  // baru"; tanpa batas laju ia bisa disweep untuk menebak token atau untuk
  // memicu pencabutan massal (reuse detection) milik user lain.
  await rateLimitIp('refresh', ip === 'unknown' ? undefined : ip, 30, 3_000, 300);

  const claims = await verifyRefreshToken(body.refreshToken);
  if (!claims) throw ApiError.unauthorized('Refresh token tidak valid atau kedaluwarsa');

  // Batas per-user lebih ketat setelah identitas diketahui.
  await rateLimit(`refresh:user:${claims.sub}`, 20, 300);

  const separator = claims.jti.indexOf('.');
  if (separator < 0) throw ApiError.unauthorized('Refresh token tidak valid');

  const sessionId = Number.parseInt(claims.jti.slice(0, separator), 10);
  const rawToken = claims.jti.slice(separator + 1);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    throw ApiError.unauthorized('Refresh token tidak valid');
  }

  const stored = await prisma.authSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      userId: true,
      refreshTokenHash: true,
      expiresAt: true,
      revokedAt: true,
      revokeReason: true,
      deviceId: true,
      user: {
        select: {
          id: true,
          username: true,
          name: true,
          status: true,
          role: { select: { name: true } },
        },
      },
    },
  });

  if (!stored || !safeEqual(hashToken(rawToken), stored.refreshTokenHash)) {
    throw ApiError.unauthorized('Refresh token tidak valid');
  }

  if (stored.revokedAt && stored.revokeReason) {
    // Dicabut karena sesi siswa diganti perangkat lain / direset guru-admin.
    // Bukan indikasi pencurian: JANGAN cabut sesi lain (sesi baru yang sah).
    throw new ApiError(
      'UNAUTHORIZED',
      stored.revokeReason === REVOKE_RESET
        ? 'Sesi Anda telah direset oleh guru/admin. Silakan login kembali'
        : 'Sesi berakhir karena akun ini login di perangkat lain. Silakan login kembali',
      { reason: stored.revokeReason },
    );
  }

  if (stored.revokedAt) {
    // Deteksi penggunaan ulang: cabut seluruh sesi JWT user demi keamanan.
    await prisma.authSession.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    writeAudit({
      actorId: stored.userId,
      action: 'auth.refresh_reuse_detected',
      entityType: 'auth_session',
      entityId: stored.id,
      request,
    });
    throw ApiError.unauthorized('Sesi tidak valid. Silakan login kembali');
  }

  if (stored.expiresAt <= new Date()) {
    throw ApiError.unauthorized('Refresh token kedaluwarsa. Silakan login kembali');
  }

  if (stored.user.status !== 'active') {
    throw ApiError.forbidden('Akun Anda telah dinonaktifkan');
  }

  const rawNext = generateToken(48);
  const expiresAt = new Date(Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000);

  const next = await prisma.$transaction(async (tx) => {
    const created = await tx.authSession.create({
      data: {
        userId: stored.userId,
        refreshTokenHash: hashToken(rawNext),
        expiresAt,
        userAgent: userAgent(request),
        ipAddress: clientIp(request),
        deviceId: stored.deviceId,
      },
      select: { id: true },
    });

    await tx.authSession.update({
      where: { id: stored.id },
      data: { revokedAt: new Date(), replacedById: created.id },
    });

    return created;
  });

  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken({
      userId: stored.user.id,
      role: stored.user.role.name,
      username: stored.user.username,
      name: stored.user.name,
      sessionId: next.id,
    }),
    signRefreshToken({ userId: stored.userId, tokenId: `${next.id}.${rawNext}` }),
  ]);

  return ok({
    tokens: {
      tokenType: 'Bearer',
      accessToken,
      refreshToken,
      expiresIn: env.accessTtlMinutes * 60,
      refreshExpiresAt: expiresAt,
    },
  });
});
