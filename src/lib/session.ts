import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { env } from './env';
import { generateToken, hashToken, safeEqual } from './crypto';
import { ApiError } from './http';
import { RoleName, isRoleName } from './roles';

/**
 * Auth jalur-1: session berbasis cookie untuk aplikasi web.
 *
 * Token session bersifat opaque (bukan JWT) dan state-nya hidup di tabel
 * `sessions`, sehingga admin dapat mencabut akses seketika - berbeda dengan JWT
 * yang tetap valid sampai kedaluwarsa. Jalur mobile/API memakai `auth_sessions`.
 */

export const SESSION_COOKIE = 'exam_session';
export const CSRF_COOKIE = 'exam_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export interface SessionUser {
  id: number;
  username: string;
  name: string;
  role: RoleName;
  avatarUrl: string | null;
}

export interface ResolvedSession {
  sessionId: string;
  user: SessionUser;
  csrfTokenHash: string;
  expiresAt: Date;
}

function cookieBaseOptions() {
  return {
    httpOnly: true,
    // `Secure` default nyala hanya di production. Browser menolak cookie
    // Secure lewat http://<ip-LAN> (berbeda dari http://localhost yang
    // dianggap secure context) — jika produksi dipublikasikan via HTTP di
    // jaringan sekolah, set COOKIE_SECURE=false di .env.production atau
    // pasang TLS di depan (lihat getter env.cookieSecure).
    secure: env.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
  };
}

/** Buat session baru + set cookie. Mengembalikan token CSRF untuk dipakai klien. */
export async function createSession(params: {
  userId: number;
  userAgent?: string;
  ipAddress?: string;
}): Promise<{ sessionId: string; expiresAt: Date; csrfToken: string }> {
  const sessionToken = generateToken(32);
  const csrfToken = generateToken(24);
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000);

  const session = await prisma.session.create({
    data: {
      userId: params.userId,
      tokenHash: hashToken(sessionToken),
      csrfTokenHash: hashToken(csrfToken),
      expiresAt,
      userAgent: params.userAgent,
      ipAddress: params.ipAddress,
    },
    select: { id: true },
  });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionToken, { ...cookieBaseOptions(), expires: expiresAt });
  // CSRF cookie sengaja tidak httpOnly: klien web membacanya lalu mengirim balik
  // lewat header (pola double-submit cookie).
  jar.set(CSRF_COOKIE, csrfToken, { ...cookieBaseOptions(), httpOnly: false, expires: expiresAt });

  return { sessionId: session.id, expiresAt, csrfToken };
}

function toSessionUser(user: {
  id: number;
  username: string;
  name: string;
  avatarUrl: string | null;
  role: { name: string };
}): SessionUser | null {
  if (!isRoleName(user.role.name)) return null;
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role.name,
    avatarUrl: user.avatarUrl,
  };
}

/** Baca session dari cookie request. Mengembalikan null jika tidak valid. */
export async function resolveSession(): Promise<ResolvedSession | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      lastActivityAt: true,
      csrfTokenHash: true,
      user: {
        select: {
          id: true,
          username: true,
          name: true,
          avatarUrl: true,
          status: true,
          role: { select: { name: true } },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  if (session.user.status !== 'active') return null;

  // Jalur cookie = aplikasi web. Siswa tidak dilayani di web (login mereka
  // hanya lewat POST /api/auth/token pada aplikasi mobile), jadi sesi cookie
  // siswa dicabut di tempat — yang sudah terlanjur masuk tidak bisa lanjut.
  if (session.user.role.name === RoleName.STUDENT) {
    await prisma.session
      .update({ where: { id: session.id }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
    return null;
  }

  // Idle timeout: session menganggur terlalu lama dianggap mati.
  const idleLimitMs = env.sessionIdleTimeoutMinutes * 60 * 1000;
  if (Date.now() - session.lastActivityAt.getTime() > idleLimitMs) {
    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  // Perbarui lastActivityAt paling sering 1x per menit agar tidak menulis
  // ke database pada setiap request.
  if (Date.now() - session.lastActivityAt.getTime() > 60_000) {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastActivityAt: new Date() } })
      .catch(() => undefined);
  }

  const user = toSessionUser(session.user);
  if (!user) return null;

  return {
    sessionId: session.id,
    csrfTokenHash: session.csrfTokenHash,
    expiresAt: session.expiresAt,
    user,
  };
}

export async function destroySession(sessionId?: string): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;

  if (sessionId) {
    await prisma.session
      .updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
  } else if (token) {
    await prisma.session
      .updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
  }

  jar.delete(SESSION_COOKIE);
  jar.delete(CSRF_COOKIE);
}

/** Cabut semua session web milik user - dipakai saat reset password / nonaktif. */
export async function revokeAllSessions(userId: number): Promise<void> {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Cabut semua refresh token mobile/API milik user (tabel auth_sessions). */
export async function revokeAllAuthSessions(userId: number): Promise<void> {
  await prisma.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Verifikasi CSRF untuk request yang mengubah data ketika auth memakai session
 * cookie. Request ber-Bearer token tidak perlu ini (tidak dikirim otomatis
 * oleh browser).
 */
export function assertCsrf(request: Request, session: ResolvedSession): void {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  const headerToken = request.headers.get(CSRF_HEADER);
  if (!headerToken || !safeEqual(hashToken(headerToken), session.csrfTokenHash)) {
    throw ApiError.forbidden('Token CSRF tidak valid atau tidak dikirim');
  }
}
