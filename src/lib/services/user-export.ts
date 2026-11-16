import ExcelJS from 'exceljs';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { RoleName } from '../roles';
import { roleIds } from './role-lookup';
import { THEME, borderRow, paint, styleTableHeader, workbookBytes } from './xlsx-style';

/**
 * Ekspor daftar pengguna (menu Pengguna, role admin) menjadi berkas yang enak
 * dibaca: xlsx terhias mengikuti gaya laporan hasil quiz (./xlsx-style) atau
 * csv polos lewat sheetResponse. Kolom agama SENGAJA tidak diekspor — data
 * sensitif, lihat catatan model Siswa di schema.
 */

/** Sama dengan batas baris impor (spreadsheet.ts MAX_ROWS). */
export const MAX_EXPORT_ROWS = 5_000;

export interface UserFilterQuery {
  role?: RoleName;
  status?: 'active' | 'inactive';
  classId?: number;
  search?: string;
}

/** klausa `where` daftar/ekspor pengguna — satu sumber kebenaran. */
export async function buildUsersWhere(query: UserFilterQuery): Promise<Prisma.UserWhereInput> {
  const ids = await roleIds();
  return {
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
}

const EXPORT_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  phone: true,
  gender: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { name: true } },
  siswa: {
    select: {
      nis: true,
      studentClasses: {
        select: { class: { select: { name: true, academicYear: { select: { name: true } } } } },
      },
    },
  },
  guru: { select: { nip: true } },
} satisfies Prisma.UserSelect;

type ExportUser = Prisma.UserGetPayload<{ select: typeof EXPORT_SELECT }>;

export type UserExportRow = Record<string, string | number>;

/** Zona waktu domain: label berkas menulis "WIB" (lihat quiz-export-doc.ts). */
const APP_TIME_ZONE = 'Asia/Jakarta';

const dateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: APP_TIME_ZONE,
});

const longDateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: APP_TIME_ZONE,
});

function formatDateTime(value: Date | null): string {
  if (!value) return '—';
  return `${dateTimeFormat.format(value)} WIB`;
}

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', guru: 'Guru', siswa: 'Siswa' };

export function toUserExportRows(users: ExportUser[]): UserExportRow[] {
  return users.map((user, index) => ({
    No: index + 1,
    'Nama Lengkap': user.name,
    Username: user.username,
    'NIP / NIS': user.guru?.nip ?? user.siswa?.nis ?? '—',
    Role: ROLE_LABEL[user.role.name] ?? user.role.name,
    Email: user.email ?? '—',
    'No. Telepon': user.phone ?? '—',
    JK: user.gender ?? '—',
    Kelas:
      user.siswa?.studentClasses
        .map((entry) => `${entry.class.name} (${entry.class.academicYear.name})`)
        .join(' · ') ?? '—',
    Status: user.status === 'active' ? 'Aktif' : 'Nonaktif',
    'Terakhir Login': formatDateTime(user.lastLoginAt),
    Dibuat: formatDateTime(user.createdAt),
  }));
}

export async function fetchUsersForExport(query: UserFilterQuery): Promise<ExportUser[]> {
  const where = await buildUsersWhere(query);
  return prisma.user.findMany({
    where,
    select: EXPORT_SELECT,
    // admin membaca berkas per kelompok role, lalu urut nama.
    orderBy: [{ role: { name: 'asc' } }, { name: 'asc' }],
    take: MAX_EXPORT_ROWS,
  });
}

/** Judul & lebar kolom tabel ekspor; urutan menentukan posisi kolom. */
const COLUMNS: Array<{ header: string; width: number; align?: 'right' | 'center' }> = [
  { header: 'No', width: 5, align: 'right' },
  { header: 'Nama Lengkap', width: 28 },
  { header: 'Username', width: 18 },
  { header: 'NIP / NIS', width: 22 },
  { header: 'Role', width: 8, align: 'center' },
  { header: 'Email', width: 30 },
  { header: 'No. Telepon', width: 16 },
  { header: 'JK', width: 5, align: 'center' },
  { header: 'Kelas', width: 26 },
  { header: 'Status', width: 10, align: 'center' },
  { header: 'Terakhir Login', width: 20 },
  { header: 'Dibuat', width: 20 },
];

const COL_COUNT = COLUMNS.length;
/** Tabel mulai baris ke-4 (1 judul, 2 meta, 3 spacer); header = baris 4. */
const TABLE_TOP = 4;
const NAME_COL = COLUMNS.findIndex((column) => column.header === 'Nama Lengkap') + 1;
const STATUS_COL = COLUMNS.findIndex((column) => column.header === 'Status') + 1;

/** Indeks kolom 1-based -> huruf kolom Excel (1=A ... 27=AA). */
function columnLetter(index: number): string {
  let letter = '';
  for (let remaining = index; remaining > 0; remaining = Math.floor((remaining - 1) / 26)) {
    letter = String.fromCharCode(65 + ((remaining - 1) % 26)) + letter;
  }
  return letter;
}

/**
 * xlsx terhias: pita judul + baris meta (waktu cetak WIB, filter, total),
 * kepala tabel lengket (freeze pane), autofilter, zebra, status berwarna.
 */
export async function buildUsersWorkbook(
  rows: UserExportRow[],
  meta: { filterLine: string; generatedAt: Date },
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Quizkan';
  workbook.created = meta.generatedAt;

  const ws = workbook.addWorksheet('Pengguna', {
    views: [{ state: 'frozen', ySplit: TABLE_TOP, showGridLines: false }],
  });
  ws.columns = COLUMNS.map((column) => ({ width: column.width }));

  // Baris 1: pita judul.
  ws.mergeCells(1, 1, 1, COL_COUNT);
  const title = ws.getCell(1, 1);
  title.value = 'DATA PENGGUNA — MONITORING UJIAN';
  paint(title, { fill: THEME.brandDark, color: THEME.white, bold: true, size: 14 });
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  // Baris 2: waktu cetak + filter + total.
  ws.mergeCells(2, 1, 2, COL_COUNT);
  const metaCell = ws.getCell(2, 1);
  metaCell.value = `Dicetak ${longDateTimeFormat.format(meta.generatedAt)} WIB · ${meta.filterLine} · Total ${rows.length} pengguna`;
  paint(metaCell, { color: THEME.muted, size: 10 });
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 6;

  // Baris 4: kepala tabel + autofilter (format string range — bentuk objek
  // {row,column} exceljs 3.x crash saat writeBuffer, lihat auto-filter-xform).
  const headerRow = ws.getRow(TABLE_TOP);
  headerRow.values = COLUMNS.map((column) => column.header);
  styleTableHeader(headerRow);
  ws.autoFilter = `A${TABLE_TOP}:${columnLetter(COL_COUNT)}${TABLE_TOP + rows.length}`;

  // Data + zebra; status diwarnai agar mata langsung menangkap akun nonaktif.
  rows.forEach((row, index) => {
    const excelRow = ws.getRow(TABLE_TOP + 1 + index);
    excelRow.values = COLUMNS.map((column) => row[column.header] ?? '');
    excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const column = COLUMNS[colNumber - 1];
      const statusValue = String(row.Status ?? '');
      paint(cell, {
        size: 10,
        fill: index % 2 === 1 ? THEME.zebra : undefined,
        align: column?.align ?? 'left',
        bold: colNumber === NAME_COL,
        color:
          colNumber === STATUS_COL
            ? statusValue === 'Nonaktif'
              ? THEME.danger
              : THEME.brand
            : THEME.ink,
      });
    });
    borderRow(excelRow);
  });

  return workbookBytes(workbook);
}
