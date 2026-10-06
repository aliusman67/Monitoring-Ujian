import { prisma } from '../prisma';
import { RoleName } from '../roles';

/**
 * Pemetaan nama role -> id tabel roles. Isi tabel roles statis (di-seed),
 * jadi hasil lookup di-cache per proses tanpa TTL.
 */
const cache = new Map<string, number>();

export async function roleId(name: RoleName): Promise<number> {
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  const role = await prisma.role.findUniqueOrThrow({ where: { name }, select: { id: true } });
  cache.set(name, role.id);
  return role.id;
}

export async function roleIds(): Promise<Record<RoleName, number>> {
  const [admin, guru, siswa] = await Promise.all([
    roleId(RoleName.ADMIN),
    roleId(RoleName.TEACHER),
    roleId(RoleName.STUDENT),
  ]);
  return { [RoleName.ADMIN]: admin, [RoleName.TEACHER]: guru, [RoleName.STUDENT]: siswa };
}
