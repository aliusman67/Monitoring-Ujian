import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { ApiError } from '../http';
import { env } from '../env';

/**
 * Satu sesi aktif per SISWA (guru/admin tidak dibatasi).
 *
 * "Sesi" = baris `sessions` (cookie web) atau `auth_sessions` (refresh token
 * mobile) yang belum dicabut/kedaluwarsa. Sesi dianggap AKTIF bila ada
 * aktivitas dalam `STUDENT_SESSION_IDLE_SECONDS` terakhir:
 *   - cookie : `sessions.last_activity_at` (diperbarui resolveSession, ≤1x/menit)
 *   - mobile : `auth_sessions.last_seen_at` (diperbarui tiap request Bearer
 *              ber-`sid`, ≤1x/TOUCH_INTERVAL; fallback `created_at`)
 * Jadi heartbeat ujian (15 dtk) atau request apa pun menjaga sesi tetap aktif;
 * aplikasi yang ditutup berhenti mengirim dan sesinya "kedaluwarsa" sendiri.
 *
 * Login baru ditolak SESSION_ACTIVE selama ada sesi aktif lain, kecuali sesi
 * aktif itu milik deviceId yang sama (login ulang di perangkat yang sama).
 * Login yang berhasil mencabut semua sesi lain (alasan "superseded").
 */

export const REVOKE_SUPERSEDED = 'superseded';
export const REVOKE_RESET = 'reset';

type Tx = Prisma.TransactionClient;

/** Kunci advisory per user agar dua login serentak tidak sama-sama lolos. */
const LOCK_NAMESPACE = 72_011;

/**
 * Jalankan pemeriksaan + pembuatan sesi siswa di bawah kunci per user.
 * `fn` menerima transaksi pemegang kunci; pembuatan sesi boleh memakai client
 * global karena kunci tetap dipegang sampai transaksi selesai.
 */
export async function withStudentLoginLock<T>(userId: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_NAMESPACE}::int, ${userId}::int)`;
      return fn(tx);
    },
    { timeout: 15_000 },
  );
}

/**
 * Tolak (SESSION_ACTIVE) bila siswa masih punya sesi aktif di perangkat lain.
 * `same` menandai sesi milik perangkat peminta sendiri yang boleh diganti:
 * deviceId mobile yang sama, atau cookie session yang sedang dikirim browser
 * (mis. login ulang setelah ganti password wajib).
 */
export async function assertNoOtherActiveSession(
  tx: Tx,
  userId: number,
  same: { deviceId?: string | null; cookieSessionId?: string } = {},
): Promise<void> {
  const { deviceId, cookieSessionId } = same;
  const now = Date.now();
  const windowMs = env.studentSessionIdleSeconds * 1000;
  const cutoff = new Date(now - windowMs);
  const nowDate = new Date(now);

  const [cookieSessions, authSessions] = await Promise.all([
    tx.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: nowDate },
        lastActivityAt: { gt: cutoff },
        ...(cookieSessionId ? { id: { not: cookieSessionId } } : {}),
      },
      select: { lastActivityAt: true, userAgent: true },
    }),
    tx.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: nowDate },
        OR: [{ lastSeenAt: { gt: cutoff } }, { lastSeenAt: null, createdAt: { gt: cutoff } }],
      },
      select: { lastSeenAt: true, createdAt: true, deviceId: true, userAgent: true },
    }),
  ]);

  const sameDevice = (row: { deviceId: string | null }) => Boolean(deviceId) && row.deviceId === deviceId;
  const blockingAuth = authSessions.filter((row) => !sameDevice(row));
  if (cookieSessions.length === 0 && blockingAuth.length === 0) return;

  // Sesi lain yang paling baru aktif: dasar waktu tunggu & info perangkat.
  const candidates = [
    ...cookieSessions.map((row) => ({ at: row.lastActivityAt.getTime(), device: describeDevice(row.userAgent, false) })),
    ...blockingAuth.map((row) => ({
      at: (row.lastSeenAt ?? row.createdAt).getTime(),
      device: describeDevice(row.userAgent, true),
    })),
  ];
  const latest = candidates.reduce((best, item) => (item.at > best.at ? item : best));
  const retryAfterSeconds = Math.max(1, Math.ceil((latest.at + windowMs - now) / 1000));
  throw ApiError.sessionActive({
    retryAfterSeconds,
    device: latest.device,
    lastActiveAt: new Date(latest.at).toISOString(),
  });
}

/**
 * Label perangkat yang ramah dibaca siswa (mis. "Chrome di Windows",
 * "Aplikasi Quizkan (Android)"). Sengaja kasar — hanya untuk membantu siswa
 * mengenali perangkat mana yang masih masuk; tidak memuat IP/UA mentah.
 */
export function describeDevice(userAgent: string | null, mobileApp: boolean): string {
  const ua = userAgent ?? '';
  if (mobileApp) {
    if (/okhttp|android/i.test(ua)) return 'Aplikasi Quizkan (Android)';
    if (/darwin|cfnetwork|iphone|ipad/i.test(ua)) return 'Aplikasi Quizkan (iOS)';
    return 'Aplikasi Quizkan';
  }
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /opr\/|opera/i.test(ua)
      ? 'Opera'
      : /firefox\//i.test(ua)
        ? 'Firefox'
        : /chrome\//i.test(ua)
          ? 'Chrome'
          : /safari\//i.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /windows/i.test(ua)
    ? 'Windows'
    : /android/i.test(ua)
      ? 'Android'
      : /iphone|ipad|ios/i.test(ua)
        ? 'iOS'
        : /mac os/i.test(ua)
          ? 'macOS'
          : /linux/i.test(ua)
            ? 'Linux'
            : null;
  return os ? `${browser} di ${os}` : browser;
}

/** Cabut semua sesi siswa selain yang baru dibuat. */
export async function supersedeOtherSessions(
  tx: Tx,
  userId: number,
  keep: { cookieSessionId?: string; authSessionId?: number },
): Promise<void> {
  const now = new Date();
  await Promise.all([
    tx.session.updateMany({
      where: { userId, revokedAt: null, ...(keep.cookieSessionId ? { id: { not: keep.cookieSessionId } } : {}) },
      data: { revokedAt: now },
    }),
    tx.authSession.updateMany({
      where: { userId, revokedAt: null, ...(keep.authSessionId ? { id: { not: keep.authSessionId } } : {}) },
      data: { revokedAt: now, revokeReason: REVOKE_SUPERSEDED },
    }),
  ]);
  forgetUser(userId);
}

/** Reset oleh guru/admin: cabut seluruh sesi siswa. Mengembalikan jumlah sesi yang dicabut. */
export async function resetStudentSessions(userId: number): Promise<number> {
  const now = new Date();
  const [cookie, mobile] = await prisma.$transaction([
    prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revokeReason: REVOKE_RESET },
    }),
  ]);
  forgetUser(userId);
  return cookie.count + mobile.count;
}

// ---------------------------------------------------------------------------
// Heartbeat sesi mobile (jalur Bearer ber-`sid`)
// ---------------------------------------------------------------------------

/**
 * Validitas `sid` di-cache per proses agar request beruntun (heartbeat 15 dtk,
 * autosave) tidak menulis ke DB setiap kali. Konsekuensi: pencabutan dari
 * instance lain berlaku paling lambat TOUCH_INTERVAL_MS kemudian.
 */
const TOUCH_INTERVAL_MS = 30_000;
const SID_CACHE_MAX = 50_000;

interface SidState {
  userId: number;
  valid: boolean;
  checkedAt: number;
}

const globalForSid = globalThis as unknown as { __studentSidCache?: Map<number, SidState> };
const sidCache: Map<number, SidState> = (globalForSid.__studentSidCache ??= new Map());

/** Buang cache validitas sid milik user (setelah pencabutan sesi). */
export function forgetUser(userId: number): void {
  for (const [sid, state] of sidCache) if (state.userId === userId) sidCache.delete(sid);
}

/**
 * Catat aktivitas sesi mobile siswa dan pastikan sesinya belum dicabut.
 * Baris hasil rotasi refresh (revoked + replacedById) tetap sah: access token
 * yang diterbitkannya hidup sampai TTL-nya habis, sama seperti sebelum fitur
 * ini ada. Baris yang dicabut karena logout/reset/sesi ganda → tidak sah.
 */
export async function touchStudentAuthSession(sid: number, userId: number): Promise<boolean> {
  const now = Date.now();
  const hit = sidCache.get(sid);
  if (hit && hit.userId === userId && now - hit.checkedAt < TOUCH_INTERVAL_MS) return hit.valid;

  const result = await prisma.authSession.updateMany({
    where: { id: sid, userId, OR: [{ revokedAt: null }, { replacedById: { not: null } }] },
    data: { lastSeenAt: new Date(now) },
  });
  const valid = result.count > 0;

  if (sidCache.size >= SID_CACHE_MAX) sidCache.clear();
  sidCache.set(sid, { userId, valid, checkedAt: now });
  return valid;
}
