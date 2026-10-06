import { prisma } from '@/lib/prisma';
import { handle, ok } from '@/lib/http';
import { requireAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** GET /api/auth/me - profil pengguna yang sedang login (session maupun JWT). */
export const GET = handle(async (request: Request) => {
  const auth = await requireAuth(request);

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.user.id },
    select: {
      id: true,
      username: true,
      name: true,
      email: true,
      phone: true,
      gender: true,
      avatarUrl: true,
      status: true,
      mustChangePw: true,
      lastLoginAt: true,
      createdAt: true,
      role: { select: { id: true, name: true } },
      siswa: {
        select: {
          nis: true,
          studentClasses: {
            select: { class: { select: { id: true, name: true, status: true } } },
          },
        },
      },
      guru: { select: { nip: true } },
    },
  });

  const { role, siswa, guru, mustChangePw, status, ...profile } = user;

  return ok({
    ...profile,
    status,
    role: role.name,
    mustChangePassword: mustChangePw,
    nis: siswa?.nis ?? null,
    nip: guru?.nip ?? null,
    classes: siswa?.studentClasses.map((entry) => entry.class) ?? [],
    authStrategy: auth.strategy,
  });
});
