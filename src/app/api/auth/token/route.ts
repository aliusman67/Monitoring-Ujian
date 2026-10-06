import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { generateToken, hashToken, verifyPassword } from '@/lib/crypto';
import { signAccessToken, signRefreshToken } from '@/lib/jwt';
import { loginSchema } from '@/lib/validators/auth';
import { env } from '@/lib/env';
import { rateLimit, rateLimitIp, resetRateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/token - jalur JWT (klien API / aplikasi mobile).
 *
 * Mengembalikan pasangan access + refresh token. Access token dipakai sebagai
 * `Authorization: Bearer <token>`; refresh token ditukar di /api/auth/refresh.
 * Tidak ada cookie yang disetel di jalur ini.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, loginSchema);
  const ip = clientIp(request) ?? 'unknown';

  await rateLimitIp('token', ip === 'unknown' ? undefined : ip, 20, 2_000, 300);
  await rateLimit(`token:email:${body.email}`, 8, 300);

  const user = await prisma.user.findUnique({
    where: { email: body.email },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      passwordHash: true,
      isActive: true,
      mustChangePw: true,
      avatarUrl: true,
    },
  });

  // Samakan durasi dengan menjalankan bcrypt walau email tak dikenal (hash dummy)
  // agar side-channel waktu tidak membocorkan email yang terdaftar.
  const invalid = ApiError.unauthorized('Email atau password salah');
  const passwordValid = await verifyPassword(body.password, user?.passwordHash);
  if (!user || !passwordValid) {
    if (user) {
      writeAudit({
        actorId: user.id,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user.id,
        metadata: { strategy: 'jwt' },
        request,
      });
    }
    throw invalid;
  }

  if (!user.isActive) {
    throw ApiError.forbidden('Akun Anda telah dinonaktifkan. Hubungi administrator');
  }

  const rawRefresh = generateToken(48);
  const expiresAt = new Date(Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000);

  const refreshRecord = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawRefresh),
      expiresAt,
      userAgent: userAgent(request),
      ipAddress: ip,
      deviceId: body.deviceId,
    },
    select: { id: true },
  });

  // Refresh token yang dikirim ke klien adalah JWT yang membungkus id baris di
  // atas (jti). Nilai opaque-nya disimpan terenkripsi di dalam JWT sehingga
  // pencabutan tetap bisa dilakukan lewat database.
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken({
      userId: user.id,
      role: user.role,
      email: user.email,
      name: user.fullName,
    }),
    signRefreshToken({ userId: user.id, tokenId: `${refreshRecord.id}.${rawRefresh}` }),
  ]);

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await resetRateLimit(`token:email:${body.email}`);
  writeAudit({
    actorId: user.id,
    action: 'auth.login',
    entityType: 'refresh_token',
    entityId: refreshRecord.id,
    metadata: { strategy: 'jwt', deviceId: body.deviceId },
    request,
  });

  return ok({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      avatarUrl: user.avatarUrl,
      mustChangePassword: user.mustChangePw,
    },
    tokens: {
      tokenType: 'Bearer',
      accessToken,
      refreshToken,
      expiresIn: env.accessTtlMinutes * 60,
      refreshExpiresAt: expiresAt,
    },
  });
});
