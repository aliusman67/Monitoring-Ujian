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

/**
 * Cache profil user jalur-Bearer.
 *
 * Setiap request terautentikasi (heartbeat tiap 15 detik dari 1200+ siswa,
 * autosave, violations) dulu selalu memukul `user.findUnique` hanya untuk
 * membaca baris yang sama berulang-ulang. Pada 1231 siswa itu ±80-100 query/s
 * HANYA untuk auth - separuh beban pool koneksi. TTL pendek (30 dtk, plus
 * cache negatif 10 dtk) menekan itu tanpa mengorbankan banyak hal:
 *
 *   - Token access memang baru kedaluwarsa setelah 30 MENIT, jadi jendela
 *     30 detik di belakang status nonaktif adalah kompromi yang sangat kecil
 *     dibanding umur token itu sendiri.
 *   - Pencabutan lewat PATCH /api/users/{id}, reset password, dan logout
 *     memanggil invalidateUserCache() - jalur-1 (cookie session) tidak di-cache
 *     karena jumlah penggunanya kecil (guru/admin) dan sudah dicek per request.
 *
 * Pada multi-instance cache bersifat per-proses: invalidasi lintas instance
 * menunggu TTL. Untuk skala ribuan siswa, ini trade-off yang benar.
 */
const USER_CACHE_TTL_MS = 30_000;
const USER_CACHE_NEGATIVE_TTL_MS = 10_000;
const USER_CACHE_MAX = 20_000;

interface CachedBearerUser {
  user: SessionUser | null;
  expiresAt: number;
}

const globalForUserCache = globalThis as unknown as { __bearerUserCache?: Map<string, CachedBearerUser> };
const bearerUserCache: Map<string, CachedBearerUser> = (globalForUserCache.__bearerUserCache ??= new Map());

/** Buang cache profil user - panggil setiap kali status akun berubah. */
export function invalidateUserCache(userId: string): void {
  bearerUserCache.delete(userId);
}

function cacheSweep() {
  if (bearerUserCache.size <= USER_CACHE_MAX) return;
  const now = Date.now();
  for (const [id, entry] of bearerUserCache) {
    if (entry.expiresAt <= now || bearerUserCache.size > USER_CACHE_MAX) bearerUserCache.delete(id);
  }
}

async function loadBearerUser(userId: string): Promise<SessionUser | null> {
  const hit = bearerUserCache.get(userId);
  if (hit && hit.expiresAt > Date.now()) return hit.user;

  // JWT bersifat stateless, jadi status aktif user tetap harus dicek ke DB -
  // kalau tidak, user yang baru dinonaktifkan masih bisa memakai token lamanya.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, role: true, isActive: true },
  });

  const value: SessionUser | null =
    user && user.isActive
      ? { id: user.id, email: user.email, fullName: user.fullName, role: user.role }
      : null;

  bearerUserCache.set(userId, {
    user: value,
    expiresAt: Date.now() + (value ? USER_CACHE_TTL_MS : USER_CACHE_NEGATIVE_TTL_MS),
  });
  cacheSweep();
  return value;
}

async function fromBearer(request: Request): Promise<AuthContext | null> {
  const header = request.headers.get('authorization');
  if (!header?.toLowerCase().startsWith('bearer ')) return null;

  const token = header.slice(7).trim();
  if (!token) return null;

  const claims = await verifyAccessToken(token);
  if (!claims) return null;

  const user = await loadBearerUser(claims.sub);
  if (!user) return null;

  return { strategy: 'jwt', user };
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
