import { prisma } from '@/lib/prisma';
import { handle, ok, parseQuery } from '@/lib/http';
import { requireStaff } from '@/lib/auth';
import { participantCountQuerySchema } from '@/lib/validators/quiz';

export const dynamic = 'force-dynamic';

/**
 * GET /api/quizzes/participant-count?classIds=1,2&studentIds=7&agama=Islam
 * Estimasi jumlah peserta untuk langkah Peserta wizard SEBELUM publish,
 * memakai resolusi target yang sama dengan materializeParticipants.
 * Respons hanya agregat — data agama per siswa tidak pernah keluar server.
 */
export const GET = handle(async (request: Request) => {
  await requireStaff(request);
  const query = parseQuery(request, participantCountQuerySchema);

  // id tabel siswa: roster kelas target + target siswa langsung (union).
  const entries = new Set<number>();
  if (query.classIds.length > 0) {
    const roster = await prisma.studentClass.findMany({
      where: { classId: { in: query.classIds } },
      select: { studentId: true },
    });
    for (const row of roster) entries.add(row.studentId);
  }
  for (const studentId of query.studentIds) entries.add(studentId);

  const siswaIds = [...entries];
  if (siswaIds.length === 0) return ok({ count: 0 });

  const count = await prisma.siswa.count({
    where: {
      id: { in: siswaIds },
      ...(query.agama ? { agama: query.agama } : {}),
    },
  });

  return ok({ count });
});
