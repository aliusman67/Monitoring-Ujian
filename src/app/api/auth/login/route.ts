import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { verifyPassword } from '@/lib/crypto';
import { loginSchema } from '@/lib/validators/auth';
import { createSession } from '@/lib/session';
import { rateLimit, resetRateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/login - jalur session (aplikasi web).
 *
 * Menyetel cookie httpOnly `exam_session` dan mengembalikan `csrfToken` yang
 * harus dikirim balik lewat header `x-csrf-token` pada setiap request yang
 * mengubah data. Klien mobile memakai POST /api/auth/token.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, loginSchema);
  const ip = clientIp(request) ?? 'unknown';

  // Batasi per IP dan per akun: menahan credential stuffing sekaligus
  // penguncian akun orang lain secara sengaja.
  rateLimit(`login:ip:${ip}`, 20, 300);
  rateLimit(`login:email:${body.email}`, 8, 300);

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

  // Pesan error disamakan agar tidak membocorkan email mana yang terdaftar.
  const invalid = ApiError.unauthorized('Email atau password salah');
  if (!user) throw invalid;

  const passwordValid = await verifyPassword(body.password, user.passwordHash);
  if (!passwordValid) {
    writeAudit({
      actorId: user.id,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user.id,
      metadata: { strategy: 'session' },
      request,
    });
    throw invalid;
  }

  if (!user.isActive) {
    throw ApiError.forbidden('Akun Anda telah dinonaktifkan. Hubungi administrator');
  }

  const session = await createSession({
    userId: user.id,
    userAgent: userAgent(request),
    ipAddress: ip,
  });

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  resetRateLimit(`login:email:${body.email}`);
  writeAudit({
    actorId: user.id,
    action: 'auth.login',
    entityType: 'session',
    entityId: session.sessionId,
    metadata: { strategy: 'session' },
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
    session: {
      expiresAt: session.expiresAt,
      csrfToken: session.csrfToken,
    },
  });
});
