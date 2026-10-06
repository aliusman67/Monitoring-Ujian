import { Role } from '@prisma/client';
import { prisma } from './prisma';
import { ApiError } from './http';
import { verifyAccessToken } from './jwt';
import { assertCsrf, resolveSession, type SessionUser } from './session';

/**
 * Resolver auth terpadu untuk kedua jalur:
 *   1. `Authorization: Bearer <access JWT>`  -> klien API / mobile
 *   2. cookie `exam_session`                 -> aplikasi web
 *
 * Bearer diperiksa lebih dulu: jika klien mengirim token secara eksplisit,
 * itulah identitas yang dimaksud, bukan cookie yang kebetulan menempel.
 */

export type AuthStrategy = 'jwt' | 'session';

export interface AuthContext {
  user: SessionUser;
  strategy: AuthStrategy;
  sessionId?: string;
}

const STAFF_ROLES: Role[] = [Role.ADMIN, Role.TEACHER];

async function fromBearer(request: Request): Promise<AuthContext | null> {
  const header = request.headers.get('authorization');
  if (!header?.toLowerCase().startsWith('bearer ')) return null;

  const token = header.slice(7).trim();
  if (!token) return null;

  const claims = await verifyAccessToken(token);
  if (!claims) return null;

  // JWT bersifat stateless, jadi status aktif user tetap harus dicek ke DB -
  // kalau tidak, user yang baru dinonaktifkan masih bisa memakai token lamanya.
  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: { id: true, email: true, fullName: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) return null;

  return {
    strategy: 'jwt',
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
  };
}

/** Mengembalikan konteks auth, atau null jika request anonim. */
export async function getAuth(request: Request): Promise<AuthContext | null> {
  const bearer = await fromBearer(request);
  if (bearer) return bearer;

  const session = await resolveSession();
  if (!session) return null;

  // Jalur cookie rawan CSRF, jadi request yang mengubah data wajib menyertakan
  // header x-csrf-token.
  assertCsrf(request, session);

  return { strategy: 'session', user: session.user, sessionId: session.sessionId };
}

export async function requireAuth(request: Request): Promise<AuthContext> {
  const auth = await getAuth(request);
  if (!auth) throw ApiError.unauthorized();
  return auth;
}

export async function requireRole(request: Request, ...roles: Role[]): Promise<AuthContext> {
  const auth = await requireAuth(request);
  if (!roles.includes(auth.user.role)) {
    throw ApiError.forbidden(`Endpoint ini hanya untuk role: ${roles.join(', ')}`);
  }
  return auth;
}

/** Admin saja - manajemen pengguna, hapus/nonaktifkan, master data. */
export function requireAdmin(request: Request): Promise<AuthContext> {
  return requireRole(request, Role.ADMIN);
}

/** Admin atau guru - bank soal, quiz, monitoring. */
export function requireStaff(request: Request): Promise<AuthContext> {
  return requireRole(request, ...STAFF_ROLES);
}

/** Siswa saja - endpoint pengerjaan quiz. */
export function requireStudent(request: Request): Promise<AuthContext> {
  return requireRole(request, Role.STUDENT);
}

export function isAdmin(auth: AuthContext): boolean {
  return auth.user.role === Role.ADMIN;
}

/**
 * Guru hanya boleh menyentuh miliknya sendiri; admin bebas.
 * Dipakai pada quiz dan bank soal.
 */
export function assertOwnerOrAdmin(auth: AuthContext, ownerId: string): void {
  if (isAdmin(auth)) return;
  if (auth.user.id !== ownerId) {
    throw ApiError.forbidden('Anda hanya dapat mengelola data yang Anda buat sendiri');
  }
}
