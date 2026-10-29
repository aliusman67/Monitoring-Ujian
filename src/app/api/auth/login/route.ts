import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { verifyPassword } from '@/lib/crypto';
import { loginSchema } from '@/lib/validators/auth';
import { createSession, resolveSession } from '@/lib/session';
import { rateLimit, rateLimitIp, resetRateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';
import { RoleName } from '@/lib/roles';
import {
  assertNoOtherActiveSession,
  supersedeOtherSessions,
  withStudentLoginLock,
} from '@/lib/services/student-session';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/login - jalur session (aplikasi web).
 *
 * Menerima `identifier` berupa username ATAU NIP guru (kolom `guru.nip`).
 * Login lewat email belum dibutuhkan, jadi email tidak dipakai sebagai
 * identitas. Menyetel cookie httpOnly
 * `exam_session` dan mengembalikan `csrfToken` yang harus dikirim balik lewat
 * header `x-csrf-token` pada setiap request yang mengubah data. Klien mobile
 * memakai POST /api/auth/token.
 */
export const POST = handle(async (request: Request) => {
  const body = await parseBody(request, loginSchema);
  const ip = clientIp(request) ?? 'unknown';
  const identifier = body.identifier;
  const identifierKey = identifier.toLowerCase();

  // Batasi per IP dan per akun: menahan credential stuffing sekaligus
  // penguncian akun orang lain secara sengaja.
  // Per-IP = 100/5mnt, BUKAN 20: satu sekolah keluar lewat IP NAT yang sama,
  // sehingga bucket "per-IP" sebenarnya adalah bucket "per-sekolah".
  // 20 login/5mnt terbukti mengunci satu sekolah (termasuk admin) saat
  // aktivitas login serentak — gejala "tiba-tiba tidak bisa login, lalu
  // normal lagi sendiri" ketika window fixed 5 menit berganti.
  // Anti-stuffing tetap per-akun (8/5mnt), tidak dilonggarkan.
  await rateLimitIp('login', ip === 'unknown' ? undefined : ip, 100, 2_000, 300);
  await rateLimit(`login:id:${identifierKey}`, 8, 300);

  const user = await prisma.user.findFirst({
    // Username untuk semua role; NIP khusus guru (profil berelasi 1-1).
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

  // Pesan error disamakan agar tidak membocorkan akun mana yang terdaftar,
  // dan bcrypt TETAP dijalankan walau identifier tidak dikenal (hash dummy di
  // crypto.ts) supaya durasi response tidak menjadi side-channel enumerasi.
  const invalid = ApiError.unauthorized('Username/NIP atau password salah');
  const passwordValid = await verifyPassword(body.password, user?.passwordHash);
  if (!user || !passwordValid) {
    if (user) {
      writeAudit({
        actorId: user.id,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user.id,
        metadata: { strategy: 'session' },
        request,
      });
    }
    throw invalid;
  }

  if (user.status !== 'active') {
    throw ApiError.forbidden('Akun Anda telah dinonaktifkan. Hubungi administrator');
  }

  const openSession = () =>
    createSession({
      userId: user.id,
      userAgent: userAgent(request),
      ipAddress: ip,
    });

  // Siswa: satu sesi aktif (lihat services/student-session). Guru/admin tetap.
  const session =
    user.role.name === RoleName.STUDENT
      ? await withStudentLoginLock(user.id, async (tx) => {
          // Cookie session milik akun yang sama di browser ini = perangkat sama.
          const current = await resolveSession().catch(() => null);
          const cookieSessionId = current?.user.id === user.id ? current.sessionId : undefined;
          try {
            await assertNoOtherActiveSession(tx, user.id, { cookieSessionId });
          } catch (error) {
            writeAudit({
              actorId: user.id,
              action: 'auth.login_session_active',
              entityType: 'user',
              entityId: user.id,
              metadata: { strategy: 'session' },
              request,
            });
            throw error;
          }
          const created = await openSession();
          await supersedeOtherSessions(tx, user.id, { cookieSessionId: created.sessionId });
          return created;
        })
      : await openSession();

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await resetRateLimit(`login:id:${identifierKey}`);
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
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role.name,
      avatarUrl: user.avatarUrl,
      mustChangePassword: user.mustChangePw,
    },
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
  });
});
