import { prisma } from '@/lib/prisma';
import { ApiError, clientIp, handle, ok, parseBody, userAgent } from '@/lib/http';
import { verifyPassword } from '@/lib/crypto';
import { loginSchema } from '@/lib/validators/auth';
import { createSession } from '@/lib/session';
import { rateLimit, rateLimitIp, resetRateLimit } from '@/lib/rate-limit';
import { writeAudit } from '@/lib/audit';
import { RoleName } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/login - jalur session (aplikasi web) — ADMIN/GURU SAJA.
 *
 * Menerima `identifier` berupa username ATAU NIP guru (kolom `guru.nip`).
 * Login lewat email belum dibutuhkan, jadi email tidak dipakai sebagai
 * identitas. Menyetel cookie httpOnly
 * `exam_session` dan mengembalikan `csrfToken` yang harus dikirim balik lewat
 * header `x-csrf-token` pada setiap request yang mengubah data.
 *
 * Siswa TIDAK dilayani di sini: login siswa ditolak 403 dengan pesan agar
 * memakai aplikasi mobile (jalur POST /api/auth/token). Penolakan terjadi
 * SETELAH verifikasi password supaya pesan ini tidak membocorkan akun siswa
 * mana yang terdaftar kepada penyerang tanpa kredensial. Sesi cookie siswa
 * yang sudah ada ikut dicabut di resolveSession (lihat lib/session.ts).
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

  // Siswa hanya bisa login lewat aplikasi mobile (POST /api/auth/token).
  // Ditempatkan setelah verifikasi password — lihat doc comment endpoint.
  if (user.role.name === RoleName.STUDENT) {
    writeAudit({
      actorId: user.id,
      action: 'auth.login_web_blocked',
      entityType: 'user',
      entityId: user.id,
      metadata: { strategy: 'session' },
      request,
    });
    throw ApiError.forbidden(
      'Login siswa tidak tersedia di aplikasi web. Gunakan aplikasi mobile Quizkan.',
    );
  }

  const session = await createSession({
    userId: user.id,
    userAgent: userAgent(request),
    ipAddress: ip,
  });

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
