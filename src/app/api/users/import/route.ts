import { ImportStatus, ImportType, Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { handle, ok, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';
import { emailSchema } from '@/lib/validators/common';
import { importUsersQuerySchema } from '@/lib/validators/user';
import {
  assertColumns,
  readUploadedSheet,
  type ImportOutcome,
  type RowError,
  type SheetRow,
} from '@/lib/services/spreadsheet';

export const dynamic = 'force-dynamic';

type ImportQuery = { role: Role; defaultPassword?: string; upsert: boolean };

/**
 * POST /api/users/import - impor massal pengguna dari CSV/Excel.
 *
 * Setiap baris diproses mandiri: satu baris gagal dicatat ke daftar error tanpa
 * membatalkan baris lain, lalu seluruh hasil direkam sebagai ImportJob.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const query = parseQuery(request, importUsersQuerySchema);
  const { fileName, rows } = await readUploadedSheet(request);

  // Kolom wajib berbeda: siswa butuh NIS, guru/admin butuh NIP.
  const requiredColumns =
    query.role === Role.STUDENT ? ['nama', 'email', 'nis'] : ['nama', 'email', 'nip'];
  assertColumns(rows, requiredColumns);

  const errors: RowError[] = [];
  let successRows = 0;

  for (const [index, row] of rows.entries()) {
    try {
      await importRow(row, query);
      successRows += 1;
    } catch (error) {
      errors.push({
        // +2: baris 1 adalah header dan index array mulai dari 0.
        row: index + 2,
        message: error instanceof Error ? error.message : 'Gagal memproses baris',
        data: row,
      });
    }
  }

  const totalRows = rows.length;
  const failedRows = errors.length;
  const status = successRows === 0 ? ImportStatus.FAILED : ImportStatus.COMPLETED;

  const job = await prisma.importJob.create({
    data: {
      type: ImportType.USERS,
      status,
      fileName,
      totalRows,
      successRows,
      failedRows,
      errors: errors as unknown as Prisma.InputJsonValue,
      createdById: auth.user.id,
      finishedAt: new Date(),
    },
    select: { id: true },
  });

  writeAudit({
    actorId: auth.user.id,
    action: 'user.import',
    entityType: 'import_job',
    entityId: job.id,
    metadata: { role: query.role, totalRows, successRows, failedRows },
    request,
  });

  const outcome: ImportOutcome = { totalRows, successRows, failedRows, errors };
  return ok({ ...outcome, importJobId: job.id });
});

/** Proses satu baris; melempar Error berbahasa Indonesia saat data tidak valid. */
async function importRow(row: SheetRow, query: ImportQuery): Promise<void> {
  const isStudent = query.role === Role.STUDENT;

  const fullName = row.nama?.trim();
  if (!fullName) throw new Error('Kolom "nama" wajib diisi');

  const emailResult = emailSchema.safeParse(row.email);
  if (!emailResult.success) throw new Error('Format email tidak valid');
  const email = emailResult.data;

  const identifierColumn = isStudent ? 'nis' : 'nip';
  const identifier = row[identifierColumn]?.trim();
  if (!identifier) throw new Error(`Kolom "${identifierColumn}" wajib diisi`);

  // jenis_kelamin opsional: hanya menerima L atau P.
  let gender: string | null = null;
  const rawGender = row.jenis_kelamin?.trim().toUpperCase();
  if (rawGender) {
    if (rawGender !== 'L' && rawGender !== 'P') {
      throw new Error('Kolom "jenis_kelamin" harus berisi L atau P');
    }
    gender = rawGender;
  }

  const phone = row.telepon?.trim() || null;
  const rowPassword = row.password?.trim();
  // Password dari berkas dianggap final; selain itu pakai default lalu wajib ganti.
  const mustChangePw = !rowPassword;
  const plainPassword = rowPassword || query.defaultPassword || identifier;

  // Siswa boleh ditempatkan ke kelas via kolom "kelas" (cocokkan nama, ambil terbaru).
  const className = isStudent ? row.kelas?.trim() : undefined;
  let classroomId: string | null = null;
  if (className) {
    const classroom = await prisma.classroom.findFirst({
      where: { name: className },
      orderBy: { academicYear: 'desc' },
      select: { id: true },
    });
    if (!classroom) throw new Error(`Kelas "${className}" tidak ditemukan`);
    classroomId = classroom.id;
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });

  if (existing) {
    if (!query.upsert) throw new Error('Email sudah terdaftar');
    if (existing.role !== query.role) throw new Error('Email terdaftar dengan role berbeda');
    await assertIdentifierAvailable(query.role, identifier, existing.id);

    await prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName,
        phone,
        gender,
        nis: isStudent ? identifier : null,
        nip: isStudent ? null : identifier,
        // Hanya ganti password bila berkas memuat kolom password.
        ...(rowPassword ? { passwordHash: await hashPassword(rowPassword) } : {}),
      },
    });

    if (classroomId) {
      await prisma.$transaction([
        prisma.classEnrollment.deleteMany({ where: { studentId: existing.id } }),
        prisma.classEnrollment.create({ data: { studentId: existing.id, classroomId } }),
      ]);
    }
    return;
  }

  await assertIdentifierAvailable(query.role, identifier, null);
  await prisma.user.create({
    data: {
      email,
      fullName,
      role: query.role,
      passwordHash: await hashPassword(plainPassword),
      mustChangePw,
      phone,
      gender,
      nis: isStudent ? identifier : null,
      nip: isStudent ? null : identifier,
      ...(classroomId
        ? { enrollments: { create: { classroom: { connect: { id: classroomId } } } } }
        : {}),
    },
  });
}

/** Pastikan NIS/NIP belum dipakai pengguna lain. */
async function assertIdentifierAvailable(
  role: Role,
  identifier: string,
  excludeUserId: string | null,
): Promise<void> {
  const where: Prisma.UserWhereInput =
    role === Role.STUDENT ? { nis: identifier } : { nip: identifier };
  if (excludeUserId) where.id = { not: excludeUserId };

  const clash = await prisma.user.findFirst({ where, select: { id: true } });
  if (clash) {
    throw new Error(
      role === Role.STUDENT ? 'NIS sudah digunakan pengguna lain' : 'NIP sudah digunakan pengguna lain',
    );
  }
}
