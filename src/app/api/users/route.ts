import { prisma } from '@/lib/prisma';
import { buildPageMeta, created, handle, paginated, parseBody, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import { createUserSchema, listUsersSchema } from '@/lib/validators/user';
import { roleId, roleIds } from '@/lib/services/role-lookup';
import { RoleName } from '@/lib/roles';
import { writeAudit } from '@/lib/audit';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

const USER_SELECT = {
  id: true,
  username: true,
  name: true,
  email: true,
  phone: true,
  gender: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  role: { select: { name: true } },
  siswa: {
    select: {
      nis: true,
      studentClasses: { select: { class: { select: { id: true, name: true } } } },
    },
  },
  guru: { select: { nip: true } },
} satisfies Prisma.UserSelect;

function toUserDto(user: Prisma.UserGetPayload<{ select: typeof USER_SELECT }>) {
  const { role, siswa, guru, ...rest } = user;
  return {
    ...rest,
    role: role.name,
    nis: siswa?.nis ?? null,
    nip: guru?.nip ?? null,
    classes: siswa?.studentClasses.map((entry) => entry.class) ?? [],
  };
}

/** GET /api/users - daftar pengguna (admin). */
export const GET = handle(async (request: Request) => {
  await requireAdmin(request);
  const query = parseQuery(request, listUsersSchema);

  const ids = await roleIds();
  const where: Prisma.UserWhereInput = {
    ...(query.role ? { roleId: ids[query.role] } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.classId
      ? { siswa: { studentClasses: { some: { classId: query.classId } } } }
      : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { username: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { siswa: { nis: { contains: query.search, mode: 'insensitive' } } },
            { guru: { nip: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const SORTABLE: Record<string, Prisma.UserOrderByWithRelationInput> = {
    name: { name: 'asc' },
    username: { username: 'asc' },
    createdAt: { createdAt: query.sortDir === 'asc' ? 'asc' : 'desc' },
  };
  const orderBy = SORTABLE[query.sortBy ?? ''] ?? SORTABLE.createdAt!;

  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: USER_SELECT,
      orderBy,
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
    }),
  ]);

  return paginated(users.map(toUserDto), buildPageMeta(query.page, query.perPage, total));
});

/** POST /api/users - buat akun admin/guru/siswa (admin). */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const body = await parseBody(request, createUserSchema);

  const passwordHash = await hashPassword(body.password);
  const username =
    body.username ?? (body.role === RoleName.STUDENT ? body.nis! : body.nip!);

  const targetRoleId = await roleId(body.role);

  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        roleId: targetRoleId,
        name: body.name,
        username,
        email: body.email,
        passwordHash,
        phone: body.phone,
        gender: body.gender,
        avatarUrl: body.avatarUrl,
      },
      select: USER_SELECT,
    });

    if (body.role === RoleName.STUDENT) {
      const siswa = await tx.siswa.create({
        data: { userId: createdUser.id, nis: body.nis!, agama: body.agama ?? null },
      });
      if (body.classId) {
        await tx.studentClass.create({ data: { studentId: siswa.id, classId: body.classId } });
      }
    } else {
      await tx.guru.create({ data: { userId: createdUser.id, nip: body.nip! } });
    }

    return tx.user.findUniqueOrThrow({ where: { id: createdUser.id }, select: USER_SELECT });
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'user.create',
    entityType: 'user',
    entityId: user.id,
    metadata: { role: body.role },
    request,
  });

  return created(toUserDto(user));
});
