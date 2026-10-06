import { ImportStatus, ImportType, Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import { writeAudit } from '@/lib/audit';
import { emailSchema, passwordSchema } from '@/lib/validators/common';
import { importUsersQuerySchema } from '@/lib/validators/user';
import {
  assertColumns,
  readSheetFromForm,
  redactRowData,
  type ImportOutcome,
  type RowError,
  type SheetRow,
} from '@/lib/services/spreadsheet';

export const dynamic = 'force-dynamic';

type ImportContext = { role: Role; defaultPassword?: string; upsert: boolean };

/**
 * POST /api/users/import - impor massal pengguna dari CSV/Excel.
 *
 * Setiap baris diproses mandiri: satu baris gagal dicatat ke daftar error tanpa
 * membatalkan baris lain, lalu seluruh hasil direkam sebagai ImportJob.
 *
 * `defaultPassword` dikirim sebagai FIELD multipart, bukan query string:
 * kredensial di URL tertinggal di access log proxy/server dan riwayat browser.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const query = parseQuery(request, importUsersQuerySchema);

  const formData = await request.formData().catch(() => {
    throw ApiError.unprocessable('Request harus berupa multipart/form-data');
  });
  const { fileName, rows } = await readSheetFromForm(formData);

  let defaultPassword: string | undefined;
  const rawDefault = formData.get('defaultPassword');
  if (typeof rawDefault === 'string' && rawDefault.length > 0) {
    const parsed = passwordSchema.safeParse(rawDefault);
    if (!parsed.success) {
      throw ApiError.unprocessable('Field defaultPassword tidak memenuhi kebijakan password', {
        defaultPassword: parsed.error.issues[0]?.message ?? 'Tidak valid',
      });
    }
    defaultPassword = parsed.data;
  }

  const context: ImportContext = { role: query.role, defaultPassword, upsert: query.upsert };

  // Kolom wajib berbeda: siswa butuh NIS, guru/admin butuh NIP.
  const requiredColumns =
    context.role === Role.STUDENT ? ['nama', 'email', 'nis'] : ['nama', 'email', 'nip'];
  assertColumns(rows, requiredColumns);

  const errors: RowError[] = [];
  let successRows = 0;

  for (const [index, row] of rows.entries()) {
    try {
      await importRow(row, context);
      successRows += 1;
    } catch (error) {
      errors.push({
        // +2: baris 1 adalah header dan index array mulai dari 0.
        row: index + 2,
        message: error instanceof Error ? error.message : 'Gagal memproses baris',
        // Baris gagal disimpan TANPA kolom password - kalau tidak, setiap baris
        // cacat meninggalkan password plaintext permanen di ImportJob.errors.
        data: redactRowData(row),
      });
      if (errors.length >= 200) {
        errors.push({ row: index + 3, message: 'Daftar error dipotong pada 200 entri pertama' });
        break;
      }
    }
  }

  const totalRows = rows.length;
  // Baris yang tidak sempat diproses (loop terpotong) tetap dihitung gagal.
  const failedRows = totalRows - successRows;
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
    // Jangan simpan even pointer ke kredensial di metadata audit.
    metadata: { role: context.role, totalRows, successRows, failedRows },
    request,
  });

  const outcome: ImportOutcome = { totalRows, successRows, failedRows, errors };
  return ok({ ...outcome, importJobId: job.id });
});

/** Proses satu baris; melempar Error berbahasa Indonesia saat data tidak valid. */
async function importRow(row: SheetRow, context: ImportContext): Promise<void> {
  const isStudent = context.role === Role.STUDENT;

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
  const plainPassword = rowPassword || context.defaultPassword || identifier;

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
    if (!context.upsert) throw new Error('Email sudah terdaftar');
    if (existing.role !== context.role) throw new Error('Email terdaftar dengan role berbeda');
    await assertIdentifierAvailable(context.role, identifier, existing.id);

    const passwordChanged = !!rowPassword;

    await prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName,
        phone,
        gender,
        nis: isStudent ? identifier : null,
        nip: isStudent ? null : identifier,
        // Hanya ganti password bila berkas memuat kolom password.
        ...(passwordChanged ? { passwordHash: await hashPassword(rowPassword) } : {}),
      },
    });

    // Reset password lewat import = kredensial lama tidak berlaku lagi:
    // cabut session & refresh token agar pemulihan benar-benar menutup
    // akses lama (konsisten dengan perilaku PATCH /api/users/{id}).
    if (passwordChanged) {
      await revokeUserAccess(existing.id);
    }

    if (classroomId) {
      await prisma.$transaction([
        prisma.classEnrollment.deleteMany({ where: { studentId: existing.id } }),
        prisma.classEnrollment.create({ data: { studentId: existing.id, classroomId } }),
      ]);
    }
    return;
  }

  await assertIdentifierAvailable(context.role, identifier, null);
  await prisma.user.create({
    data: {
      email,
      fullName,
      role: context.role,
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

/** Cabut seluruh akses login user (jalur cookie maupun JWT). */
async function revokeUserAccess(userId: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
    prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
  ]);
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
