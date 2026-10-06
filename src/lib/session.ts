import { cookies } from 'next/headers';
import type { Role } from '@prisma/client';
import { prisma } from './prisma';
import { env } from './env';
import { generateToken, hashToken, safeEqual } from './crypto';
import { ApiError } from './http';

/**
 * Auth jalur-1: session berbasis cookie untuk aplikasi web.
 *
 * Token session bersifat opaque (bukan JWT) dan state-nya hidup di tabel
 * `sessions`, sehingga admin dapat mencabut akses seketika - berbeda dengan JWT
 * yang tetap valid sampai kedaluwarsa.
 */

export const SESSION_COOKIE = 'exam_session';
export const CSRF_COOKIE = 'exam_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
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
    secure: env.isProduction,
    sameSite: 'lax' as const,
    path: '/',
  };
}

/** Buat session baru + set cookie. Mengembalikan token CSRF untuk dipakai klien. */
export async function createSession(params: {
  userId: string;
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
      user: { select: { id: true, email: true, fullName: true, role: true, isActive: true } },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  if (!session.user.isActive) return null;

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

  return {
    sessionId: session.id,
    csrfTokenHash: session.csrfTokenHash,
    expiresAt: session.expiresAt,
    user: {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      role: session.user.role,
    },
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

/** Cabut semua session milik user - dipakai saat reset password / nonaktifkan user. */
export async function revokeAllSessions(userId: string): Promise<void> {
  await prisma.session.updateMany({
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
