import { prisma } from '@/lib/prisma';
import { ApiError, assertId, handle, ok } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { RoleName } from '@/lib/roles';
import { resetStudentSessions } from '@/lib/services/student-session';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/users/{id}/reset-session - GURU/ADMIN mengakhiri seluruh sesi
 * login seorang SISWA (web & mobile), mis. saat siswa berganti perangkat dan
 * terhalang aturan satu sesi aktif. Akun guru/admin tidak dapat direset di
 * sini (422). Token dari sesi yang direset langsung ditolak; refresh token-nya
 * dibalas 401 tanpa memicu deteksi reuse.
 */
export const POST = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const userId = assertId(id);

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: { select: { name: true } } },
  });
  if (!target) throw ApiError.notFound();
  if (target.role.name !== RoleName.STUDENT) {
    throw ApiError.unprocessable('Reset sesi hanya berlaku untuk akun siswa');
  }

  const revokedSessions = await resetStudentSessions(userId);

  writeAudit({
    actorId: auth.user.id,
    action: 'auth.session_reset',
    entityType: 'user',
    entityId: userId,
    metadata: { revokedSessions },
    request,
  });

  return ok({ message: 'Sesi login siswa telah direset', revokedSessions });
});
