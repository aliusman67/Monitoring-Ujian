import { prisma } from '@/lib/prisma';
import { ApiError, handle, ok, parseQuery } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';
import { hashPassword } from '@/lib/crypto';
import {
  importDefaultPasswordFieldSchema,
  importUsersQuerySchema,
} from '@/lib/validators/user';
import { AGAMA_VALUES, NIP_MESSAGE, NIP_PATTERN, NIS_MESSAGE, NIS_PATTERN } from '@/lib/validators/common';
import { roleId } from '@/lib/services/role-lookup';
import { RoleName } from '@/lib/roles';
import {
  assertColumns,
  readSheetFromForm,
  redactRowData,
  type RowError,
} from '@/lib/services/spreadsheet';
import { writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/users/import?role=siswa|guru|admin - impor massal dari CSV/Excel.
 *
 * Kolom siswa : nis, nama, email?, kelas?, jenis_kelamin?, agama?
 * Kolom staf  : nip, nama, email?, jenis_kelamin?
 * Password awal diambil dari field multipart `defaultPassword`.
 */
export const POST = handle(async (request: Request) => {
  const auth = await requireAdmin(request);
  const query = parseQuery(request, importUsersQuerySchema);

  const formData = await request.formData().catch(() => {
    throw ApiError.unprocessable('Request harus berupa multipart/form-data');
  });
  const defaultPasswordField = formData.get('defaultPassword');
  if (typeof defaultPasswordField !== 'string' || defaultPasswordField === '') {
    throw ApiError.unprocessable(
      'Password awal (defaultPassword) wajib diisi untuk akun baru',
      { defaultPassword: 'Wajib diisi' },
    );
  }
  const defaultPassword = importDefaultPasswordFieldSchema.parse(defaultPasswordField);

  const { fileName, rows } = await readSheetFromForm(formData, 'file');
  const isStudent = query.role === RoleName.STUDENT;
  assertColumns(rows, isStudent ? ['nis', 'nama'] : ['nip', 'nama']);

  const targetRoleId = await roleId(query.role);
  const passwordHash = await hashPassword(defaultPassword);

  // Peta kelas aktif (nama -> id) agar lookup tidak berulang per baris.
  const activeYear = await prisma.academicYear.findFirst({ where: { isActive: true } });
  const classes = activeYear
    ? await prisma.class.findMany({ where: { academicYearId: activeYear.id }, select: { id: true, name: true } })
    : [];
  const classByName = new Map(classes.map((c) => [c.name.toLowerCase(), c.id]));

  // Pengguna yang sudah ada, dikunci oleh username (= nis/nip). Kunci peta
  // dinormalkan ke huruf kecil karena login mencocokkan identifier secara
  // case-insensitive — tanpa ini baris dengan NIS/NIP berbeda kapitalisasi
  // lolos cek duplikat lalu membuat akun kembar.
  const existing = await prisma.user.findMany({
    where: {
      OR: rows.map((row) => ({
        username: { equals: (row.nis ?? row.nip ?? '').trim().toLowerCase(), mode: 'insensitive' as const },
      })),
    },
    select: { id: true, username: true },
  });
  const existingByUsername = new Map(existing.map((u) => [u.username.toLowerCase(), u.id]));

  const errors: RowError[] = [];
  let successRows = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const rowNumber = index + 2; // baris spreadsheet (1-based + header)
    const key = (row.nis ?? row.nip ?? '').trim();
    const name = row.nama?.trim();

    if (!key || !name) {
      errors.push({ row: rowNumber, message: 'Kolom nis/nip dan nama wajib diisi', data: redactRowData(row) });
      continue;
    }
    // Format harus sama dengan form Tambah Pengguna (createUserSchema).
    if (isStudent && !NIS_PATTERN.test(key)) {
      errors.push({ row: rowNumber, message: NIS_MESSAGE, data: redactRowData(row) });
      continue;
    }
    if (!isStudent && !NIP_PATTERN.test(key)) {
      errors.push({ row: rowNumber, message: NIP_MESSAGE, data: redactRowData(row) });
      continue;
    }

    const gender = row.jenis_kelamin?.trim().toUpperCase() === 'P' ? 'P' : row.jenis_kelamin?.trim().toUpperCase() === 'L' ? 'L' : null;
    const email = row.email?.trim() ? row.email.trim().toLowerCase() : null;

    // Agama hanya berlaku untuk siswa; pencocokan longgar huruf besar/kecil.
    let agama: string | null = null;
    if (isStudent && row.agama?.trim()) {
      const matched = AGAMA_VALUES.find(
        (value) => value.toLowerCase() === row.agama!.trim().toLowerCase(),
      );
      if (!matched) {
        errors.push({
          row: rowNumber,
          message: `Agama tidak dikenal (${AGAMA_VALUES.join('/')})`,
          data: redactRowData(row),
        });
        continue;
      }
      agama = matched;
    }

    try {
      const existingId = existingByUsername.get(key.toLowerCase());
      if (existingId && !query.upsert) {
        errors.push({ row: rowNumber, message: `${isStudent ? 'NIS' : 'NIP'} sudah terdaftar`, data: redactRowData(row) });
        continue;
      }

      let userId = existingId;
      if (userId) {
        await prisma.user.update({ where: { id: userId }, data: { name, email, gender } });
      } else {
        const createdUser = await prisma.user.create({
          data: {
            roleId: targetRoleId,
            name,
            username: key,
            email,
            gender,
            passwordHash,
          },
          select: { id: true },
        });
        userId = createdUser.id;
        if (isStudent) {
          await prisma.siswa.create({ data: { userId, nis: key, agama } });
        } else {
          await prisma.guru.create({ data: { userId, nip: key } });
        }
        existingByUsername.set(key.toLowerCase(), userId);
      }

      if (isStudent) {
        const className = row.kelas?.trim().toLowerCase();
        const classId = className ? classByName.get(className) : undefined;
        if (className && !classId) {
          errors.push({ row: rowNumber, message: `Kelas "${row.kelas}" tidak ditemukan pada tahun ajaran aktif`, data: redactRowData(row) });
          continue;
        }
        if (classId) {
          const siswa = await prisma.siswa.findUnique({ where: { userId }, select: { id: true } });
          if (siswa) {
            await prisma.$transaction([
              prisma.studentClass.deleteMany({ where: { studentId: siswa.id } }),
              prisma.studentClass.create({ data: { studentId: siswa.id, classId } }),
            ]);
          }
        }
        // Mode upsert: kolom agama yang diisi memperbarui profil siswa lama.
        if (agama) {
          await prisma.siswa.update({ where: { userId }, data: { agama } });
        }
      }
      successRows += 1;
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes('Unique constraint')
          ? 'Data bentrok dengan baris lain (nilai unik)'
          : 'Gagal memproses baris';
      errors.push({ row: rowNumber, message, data: redactRowData(row) });
    }
  }

  const job = await prisma.importJob.create({
    data: {
      type: 'users',
      status: successRows === 0 && rows.length > 0 ? 'failed' : 'completed',
      fileName,
      totalRows: rows.length,
      successRows,
      failedRows: rows.length - successRows,
      errors: errors.slice(0, 200) as never,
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
    metadata: { role: query.role, totalRows: rows.length, successRows },
    request,
  });

  return ok({
    jobId: job.id,
    totalRows: rows.length,
    successRows,
    failedRows: rows.length - successRows,
    errors: errors.slice(0, 200),
  });
});
