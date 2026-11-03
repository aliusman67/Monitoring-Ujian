import { prisma } from './prisma';
import { ApiError } from './http';
import { verifyAccessToken } from './jwt';
import { assertCsrf, resolveSession, type SessionUser } from './session';
import { assertSignedRequest } from './signature';
import { RoleName, STAFF_ROLES } from './roles';
import { touchStudentAuthSession } from './services/student-session';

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
  /** id auth_sessions penerbit access token (klaim `sid`), bila ada. */
  authSessionId?: number;
}

/**
 * Cache profil user jalur-Bearer.
 *
 * Setiap request terautentikasi (heartbeat tiap 15 detik dari 1200+ siswa,
 * autosave, violations) dulu selalu memukul `user.findUnique` hanya untuk
 * membaca baris yang sama berulang-ulang. TTL pendek (30 dtk, plus cache
 * negatif 10 dtk) menekan beban pool koneksi tanpa mengorbankan banyak hal:
 * token access baru kedaluwarsa setelah 30 menit, dan pencabutan eksplisit
 * tetap memanggil invalidateUserCache(). Jalur cookie tidak di-cache karena
 * jumlah penggunanya kecil dan sudah dicek per request.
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
export function invalidateUserCache(userId: number | string): void {
  bearerUserCache.delete(String(userId));
}

function cacheSweep() {
  if (bearerUserCache.size <= USER_CACHE_MAX) return;
  const now = Date.now();
  for (const [id, entry] of bearerUserCache) {
    if (entry.expiresAt <= now || bearerUserCache.size > USER_CACHE_MAX) bearerUserCache.delete(id);
  }
}

async function loadBearerUser(userId: number): Promise<SessionUser | null> {
  const key = String(userId);
  const hit = bearerUserCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.user;

  // JWT bersifat stateless, jadi status aktif user tetap harus dicek ke DB -
  // kalau tidak, user yang baru dinonaktifkan masih bisa memakai token lamanya.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      name: true,
      avatarUrl: true,
      status: true,
      role: { select: { name: true } },
    },
  });

  let value: SessionUser | null = null;
  if (user && user.status === 'active') {
    const role = user.role.name as SessionUser['role'];
    if (role === RoleName.ADMIN || role === RoleName.TEACHER || role === RoleName.STUDENT) {
      value = { id: user.id, username: user.username, name: user.name, role, avatarUrl: user.avatarUrl };
    }
  }

  bearerUserCache.set(key, {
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

  const userId = Number.parseInt(claims.sub, 10);
  if (!Number.isInteger(userId) || userId <= 0) return null;

  const user = await loadBearerUser(userId);
  if (!user) return null;

  // Satu sesi aktif per siswa: tiap request ber-`sid` menjadi heartbeat sesi,
  // dan token dari sesi yang dicabut (logout/reset/sesi ganda) langsung ditolak.
  const sid = typeof claims.sid === 'number' && Number.isInteger(claims.sid) ? claims.sid : undefined;
  if (sid !== undefined && user.role === RoleName.STUDENT) {
    if (!(await touchStudentAuthSession(sid, user.id))) return null;
  }

  return { strategy: 'jwt', user, authSessionId: sid };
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
  // Penegakan tanda tangan HMAC terpusat di sini (sebelumnya assertSignedRequest
  // tidak pernah dipanggil = SIGNATURE_ENFORCE kode mati). Mode `off` = no-op;
  // `warn` mencatat tanpa menolak; `jwt` mewajibkan HANYA jalur Bearer (mobile/
  // API) — jalur cookie web dibebaskan; `all` mewajibkan keduanya.
  await assertSignedRequest(request, auth);
  return auth;
}

export async function requireRole(request: Request, ...roles: RoleName[]): Promise<AuthContext> {
  const auth = await requireAuth(request);
  if (!roles.includes(auth.user.role)) {
    throw ApiError.forbidden(`Endpoint ini hanya untuk role: ${roles.join(', ')}`);
  }
  return auth;
}

/** Admin saja - manajemen pengguna, hapus/nonaktifkan, master data. */
export function requireAdmin(request: Request): Promise<AuthContext> {
  return requireRole(request, RoleName.ADMIN);
}

/** Admin atau guru - bank soal, quiz, monitoring. */
export function requireStaff(request: Request): Promise<AuthContext> {
  return requireRole(request, ...STAFF_ROLES);
}

/** Siswa saja - endpoint pengerjaan quiz. */
export function requireStudent(request: Request): Promise<AuthContext> {
  return requireRole(request, RoleName.STUDENT);
}

export function isAdmin(auth: AuthContext): boolean {
  return auth.user.role === RoleName.ADMIN;
}

/**
 * Guru hanya boleh menyentuh miliknya sendiri; admin bebas.
 * Dipakai pada quiz dan bank soal.
 */
export function assertOwnerOrAdmin(auth: AuthContext, ownerId: number): void {
  if (isAdmin(auth)) return;
  if (auth.user.id !== ownerId) {
    throw ApiError.forbidden('Anda hanya dapat mengelola data yang Anda buat sendiri');
  }
}
