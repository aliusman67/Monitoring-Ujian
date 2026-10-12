import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { generateTemporaryPassword, hashPassword } from '@/lib/crypto';
import { revokeAllAuthSessions, revokeAllSessions } from '@/lib/session';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/users/{id}/temporary-password — ADMIN.
 *
 * Pengganti aman untuk "melihat password pengguna": password lama tidak dapat
 * dipulihkan karena yang tersimpan hanyalah hash bcrypt satu arah. Endpoint ini
 * membuat password TEMPORER baru, mengirim plaintext-nya SATU kali pada respons
 * ini (server hanya menyimpan hash), memaksa user menggantinya saat login
 * berikutnya (`mustChangePw`), dan mencabut seluruh sesi lama supaya kredensial
 * yang sedang beredar tidak tetap hidup.
 *
 * Tidak tersedia untuk akun sendiri (pakai Ganti Password) dan akun nonaktif.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireAdmin(request);
  const { id } = await context.params;
  const userId = assertId(id);

  // Membuat password sementara = mengambil alih akun sesaat; tanpa batas laju
  // satu admin bisa mengunci-buka banyak akun beruntun.
  await rateLimit(`admin:temppw:${auth.user.id}`, 5, 900);

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, status: true },
  });
  if (!existing) throw ApiError.notFound();
  if (auth.user.id === userId) {
    throw ApiError.unprocessable('Untuk akun Anda sendiri, gunakan Ganti Password di menu profil');
  }
  if (existing.status !== 'active') {
    throw ApiError.unprocessable('Akun nonaktif tidak dapat diberi password sementara');
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePw: true },
  });
  // Sesi lama dicabut: password temporer adalah pengambilalihan akun, jadi
  // perangkat yang masih login tidak boleh tetap memegang akses.
  await Promise.all([revokeAllSessions(userId), revokeAllAuthSessions(userId)]);

  writeAudit({
    actorId: auth.user.id,
    action: 'user.temporary_password',
    entityType: 'user',
    entityId: userId,
    metadata: { name: existing.name },
    request,
  });

  return ok({
    userId,
    name: existing.name,
    // Satu-satunya momen plaintext ini ada. Tidak disimpan, tidak bisa
    // diminta ulang — bila hilang, buat yang baru.
    temporaryPassword,
    mustChangeOnLogin: true,
    message:
      'Sampaikan password ini lewat jalur pribadi dan minta user segera login. ' +
      'Password wajib diganti pada login berikutnya dan seluruh sesi lama telah dicabut.',
  });
});
