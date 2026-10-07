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
 * Mengembalikan pasangan access + refresh token; refresh token disimpan sebagai
 * hash di tabel `auth_sessions`. Tidak ada cookie yang disetel di jalur ini.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, loginSchema);
  const ip = clientIp(request) ?? 'unknown';
  const identifier = body.identifier;
  const identifierKey = identifier.toLowerCase();

  await rateLimitIp('token', ip === 'unknown' ? undefined : ip, 20, 2_000, 300);
  await rateLimit(`token:id:${identifierKey}`, 8, 300);

  // Username untuk semua role; NIP khusus guru (lihat docs/API.md).
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: identifier }, { guru: { nip: identifier } }] },
    select: {
      id: true,
      username: true,
      name: true,
      email: true,
      passwordHash: true,
      status: true,
      mustChangePw: true,
      avatarUrl: true,
      role: { select: { name: true } },
    },
  });

  // Samakan durasi dengan menjalankan bcrypt walau identifier tak dikenal
  // (hash dummy) agar side-channel waktu tidak membocorkan akun terdaftar.
  const invalid = ApiError.unauthorized('Username/NIP atau password salah');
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

  if (user.status !== 'active') {
    throw ApiError.forbidden('Akun Anda telah dinonaktifkan. Hubungi administrator');
  }

  const rawRefresh = generateToken(48);
  const expiresAt = new Date(Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000);

  const authSession = await prisma.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: hashToken(rawRefresh),
      expiresAt,
      userAgent: userAgent(request),
      ipAddress: ip,
      deviceId: body.deviceId,
    },
    select: { id: true },
  });

  // Refresh token yang dikirim ke klien adalah JWT yang membungkus id baris di
  // atas (jti) beserta nilai opaque-nya, sehingga pencabutan tetap bisa
  // dilakukan lewat database.
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken({
      userId: user.id,
      role: user.role.name,
      username: user.username,
      name: user.name,
    }),
    signRefreshToken({ userId: user.id, tokenId: `${authSession.id}.${rawRefresh}` }),
  ]);

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await resetRateLimit(`token:id:${identifierKey}`);
  writeAudit({
    actorId: user.id,
    action: 'auth.login',
    entityType: 'auth_session',
    entityId: authSession.id,
    metadata: { strategy: 'jwt', deviceId: body.deviceId },
    request,
  });

  return ok({
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role.name,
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
