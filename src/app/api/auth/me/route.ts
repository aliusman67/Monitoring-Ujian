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
      email: true,
      fullName: true,
      role: true,
      nis: true,
      nip: true,
      phone: true,
      gender: true,
      avatarUrl: true,
      isActive: true,
      mustChangePw: true,
      lastLoginAt: true,
      createdAt: true,
      enrollments: {
        select: {
          classroom: {
            select: { id: true, name: true, gradeLevel: true, academicYear: true },
          },
        },
      },
    },
  });

  const { enrollments, mustChangePw, ...profile } = user;

  return ok({
    ...profile,
    mustChangePassword: mustChangePw,
    classrooms: enrollments.map((e) => e.classroom),
    authStrategy: auth.strategy,
  });
});
