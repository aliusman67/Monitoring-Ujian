import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { getAuth } from '@/lib/auth';
import { destroySession } from '@/lib/session';
import { hashToken, safeEqual } from '@/lib/crypto';
import { verifyRefreshToken } from '@/lib/jwt';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  /** Opsional: cabut refresh token tertentu (klien mobile). */
  refreshToken: z.string().optional(),
  /** Keluarkan dari seluruh perangkat. */
  allDevices: z.boolean().default(false),
});

/**
 * POST /api/auth/logout - melayani kedua jalur auth.
 *
 * Jalur session: mencabut baris `sessions` dan menghapus cookie.
 * Jalur JWT: mencabut refresh token yang dikirim (access token yang sudah
 * terbit tetap berlaku sampai kedaluwarsa - itu sifat JWT, karena itu TTL-nya
 * pendek).
 */
export const POST = handle(async (request: Request) => {
  // getAuth menolak request session tanpa header CSRF. Untuk logout itu terlalu
  // ketat: kegagalan CSRF akan membuat pengguna mengira sudah keluar padahal
  // session-nya masih hidup. Risikonya kecil - serangan CSRF di sini paling jauh
  // hanya memaksa korban logout - jadi cookie tetap dibersihkan.
  const auth = await getAuth(request).catch(() => null);
  if (!auth) await destroySession();

  let body: z.infer<typeof bodySchema> = { allDevices: false };
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    // Body opsional - logout jalur session tidak perlu payload apa pun.
  }

  if (auth?.strategy === 'session') {
    await destroySession(auth.sessionId);
  }

  if (auth && body.allDevices) {
    await Promise.all([
      prisma.session.updateMany({
        where: { userId: auth.user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: auth.user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  } else if (body.refreshToken) {
    const claims = await verifyRefreshToken(body.refreshToken);
    if (claims) {
      const separator = claims.jti.indexOf('.');
      const tokenId = claims.jti.slice(0, separator);
      const rawToken = claims.jti.slice(separator + 1);

      const stored = await prisma.refreshToken.findUnique({
        where: { id: tokenId },
        select: { id: true, tokenHash: true },
      });
      if (stored && safeEqual(hashToken(rawToken), stored.tokenHash)) {
        await prisma.refreshToken.update({
          where: { id: stored.id },
          data: { revokedAt: new Date() },
        });
      }
    }
  }

  if (auth) {
    writeAudit({
      actorId: auth.user.id,
      action: 'auth.logout',
      entityType: 'user',
      entityId: auth.user.id,
      metadata: { strategy: auth.strategy, allDevices: body.allDevices },
      request,
    });
  }

  return ok({ message: 'Berhasil keluar' });
});
