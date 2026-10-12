import Papa from 'papaparse';
import { prisma } from '../prisma';
import { ACTIVITY_COLUMNS, reportStatusLabel } from '../violation-activity';
import type { QuizReport } from './quiz-report';

/**
 * Model dokumen ekspor — SATU sumber kebenaran untuk pratinjau dan unduhan.
 *
 * Pratinjau (halaman /quizzes/{id}/export/preview) merender objek ini apa
 * adanya; endpoint /export menserialisasi objek yang sama ke xlsx/csv/pdf.
 * Dengan begitu "format template sama dengan preview" bukan janji tapi
 * konsekuensi struktur: tidak ada dua salinan tata letak yang bisa menyimpang.
 *
 * Angka contoh pada desain ("NIS contoh", "ID QK-FK-051026", "6 peserta
 * terpilih") adalah artefak mock dan TIDAK direproduksi: dokumen ini selalu
 * memakai data sungguhan seluruh peserta.
 */

export interface ExportDoc {
  fileNameBase: string;
  reportId: string;
  titleLine: string;
  identityLine: string;
  scheduleLine: string;
  meta: Array<{ label: string; value: string }>;
  aggregates: Array<{ label: string; value: string }>;
  aggregateNote: string;
  tableNote: string;
  table: { header: string[]; rows: Array<Array<string | number>> };
  /**
   * Proyeksi 7 kolom untuk PDF & pratinjau PDF (lebar A4 portrait tidak muat
   * 13 kolom). Isinya turunan langsung dari `table`, bukan perhitungan terpisah.
   */
  rankTable: { header: string[]; rows: Array<Array<string | number>> };
  activityTable: { header: string[]; rows: Array<Array<string | number>> };
  activityNote: string;
  selectedActivity: { heading: string; summaryLine: string; events: string[] } | null;
  ringkasan: Array<{ bagian: string; nilai: string }>;
  signature: Array<{ label: string; value: string }>;
  footerLeft: string;
  /** Grid sheet pertama XLSX, persis seperti pratinjau spreadsheet. */
  xlsxAoa: Array<Array<string | number | null>>;
  /**
   * Rentang sel gabungan (0-based, inklusif) untuk sheet pertama — dipakai
   * endpoint ekspor (XLSX `!merges`) DAN pratinjau (colSpan), supaya keduanya
   * menampilkan tata letak yang sama.
   */
  xlsxMerges: Array<{ r: number; c: number; r2: number; c2: number }>;
  /** Lebar kolom sheet pertama dalam satuan karakter. */
  xlsxCols: number[];
  /** Isi berkas CSV persis (pemisah titik koma, tanpa BOM). */
  csvRaw: string;
  /** Header CSV memakai kunci snake_case, bukan label tampil kolom XLSX. */
  csvHeader: string[];
  csvColumnCount: number;
  csvRowCount: number;
}

const numberFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

/**
 * Zona waktu domain: label laporan menulis "WIB", jadi seluruh format tanggal
 * HARUS dihitung di Asia/Jakarta. Tanpa ini, container yang berjalan di UTC
 * menghasilkan "09.00 WIB" yang sebenarnya 09.00 UTC — salah tujuh jam.
 */
const APP_TIME_ZONE = 'Asia/Jakarta';

function formatLongDate(value: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: APP_TIME_ZONE,
  }).format(value);
}

function formatShortDate(value: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: APP_TIME_ZONE,
  }).format(value);
}

/** Jam gaya Indonesia ("09.00"). */
function formatClock(value: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: APP_TIME_ZONE,
  }).format(value);
}

function formatClockSeconds(value: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: APP_TIME_ZONE,
  }).format(value);
}

function durationMinutes(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60000);
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'quiz';
}

export function buildExportDoc(report: QuizReport): ExportDoc {
  const { quiz, stats, rows } = report;
  const start = quiz.scheduledStartAt;
  const end = quiz.scheduledEndAt;
  const mins = durationMinutes(start, end);
  const groupLabel = quiz.packetName ?? '—';
  const protection =
    quiz.randomizeQuestions && quiz.randomizeAnswers
      ? 'soal & jawaban diacak'
      : quiz.randomizeQuestions
        ? 'soal diacak'
        : quiz.randomizeAnswers
          ? 'jawaban diacak'
          : 'tanpa pengacakan';

  const reportId = `QK-${quiz.id}`;
  const scheduleLine =
    `${formatLongDate(start)} · ${formatClock(start)}–${formatClock(end)} WIB · ${mins} menit · ` +
    `${quiz.questionCount} soal · ${quiz.classNames.join(', ') || '—'} · ` +
    `Perlindungan: ${quiz.maxViolations} pelanggaran, ${protection}`;

  const header = [
    'Rank',
    'NIS',
    'Nama siswa',
    'Kelas',
    'Nilai',
    ...ACTIVITY_COLUMNS.map((column) => column.label),
    'Peringatan',
    'Status',
  ];
  const tableRows = rows.map((row) => [
    row.rank,
    row.nis,
    row.name,
    row.className ?? '',
    row.score === null ? '' : row.score,
    ...ACTIVITY_COLUMNS.map((column) => row.activity[column.key] ?? 0),
    row.total,
    reportStatusLabel(row.status),
  ]);

  const activityHeader = ['Nama siswa', 'Tab', 'Fullscreen', 'Salin', 'Tempel', 'Klik kanan', 'Fokus', 'Total'];
  const activityRows = rows.map((row) => [
    row.name,
    ...ACTIVITY_COLUMNS.map((column) => row.activity[column.key] ?? 0),
    row.total,
  ]);

  const aggregates = [
    { label: `Rata-rata nilai · ${quiz.participantCount} peserta`, value: stats.average === null ? '—' : numberFormat.format(stats.average) },
    { label: 'Siswa selesai', value: `${stats.completed} / ${quiz.participantCount}` },
    { label: 'Total peringatan', value: String(stats.totalWarnings) },
    { label: 'Nilai tertinggi', value: stats.highest === null ? '—' : numberFormat.format(stats.highest) },
  ];

  const xlsxAoa: Array<Array<string | number | null>> = [
    ['QUIZKAN | LAPORAN HASIL QUIZ'],
    [`${quiz.title} · ${groupLabel} · ${quiz.teacherName ?? '—'} · ID quiz: ${reportId}`],
    [scheduleLine],
    [],
    [aggregates[0]!.label, null, null, aggregates[1]!.label, null, aggregates[2]!.label, null, aggregates[3]!.label],
    [aggregates[0]!.value, null, null, aggregates[1]!.value, null, aggregates[2]!.value, null, aggregates[3]!.value],
    [`Ringkasan ${quiz.participantCount} peserta; dihitung dari seluruh baris peserta.`],
    [],
    header,
    ...tableRows,
  ];

  const csvHeader = [
    'peringkat',
    'nis',
    'nama',
    'kelas',
    'nilai',
    ...ACTIVITY_COLUMNS.map((column) => column.key),
    'peringatan',
    'status',
  ];
  const csvRaw = Papa.unparse({ fields: csvHeader, data: tableRows }, { delimiter: ';' });

  // Kepala laporan terbentang penuh; blok agregat empat metrik masing-masing
  // memakai rentangnya sendiri (meniru tata letak pratinjau spreadsheet).
  const lastCol = header.length - 1;
  const span = (row: number) => ({ r: row, c: 0, r2: row, c2: lastCol });
  const xlsxMerges = [
    span(0),
    span(1),
    span(2),
    span(6),
    { r: 4, c: 0, r2: 4, c2: 2 },
    { r: 4, c: 3, r2: 4, c2: 4 },
    { r: 4, c: 5, r2: 4, c2: 6 },
    { r: 4, c: 7, r2: 4, c2: lastCol },
    { r: 5, c: 0, r2: 5, c2: 2 },
    { r: 5, c: 3, r2: 5, c2: 4 },
    { r: 5, c: 5, r2: 5, c2: 6 },
    { r: 5, c: 7, r2: 5, c2: lastCol },
  ];
  const xlsxCols = [6, 12, 26, 14, 8, 11, 11, 8, 8, 11, 8, 12, 12];

  return {
    fileNameBase: `laporan-hasil-${slugify(quiz.title)}`,
    reportId,
    titleLine: 'QUIZKAN | LAPORAN HASIL QUIZ',
    identityLine: `${quiz.title} · ${groupLabel} · ${quiz.teacherName ?? '—'} · ID quiz: ${reportId}`,
    scheduleLine,
    meta: [
      { label: 'Tanggal', value: formatShortDate(start) },
      { label: 'Waktu', value: `${formatClock(start)}–${formatClock(end)} WIB · ${mins} menit` },
      { label: 'Jumlah soal', value: `${quiz.questionCount} soal` },
      { label: 'Guru', value: quiz.teacherName ?? '—' },
      {
        label: 'Peserta',
        value: `${quiz.classNames.join(', ') || '—'} · ${quiz.participantCount} siswa`,
      },
      { label: 'Perlindungan', value: `${quiz.maxViolations} pelanggaran · ${protection}` },
    ],
    aggregates,
    aggregateNote: `Ringkasan ${quiz.participantCount} peserta; dihitung dari seluruh baris peserta.`,
    tableNote: `Seluruh ${rows.length} peserta ditampilkan, diurutkan dari nilai tertinggi.`,
    table: { header, rows: tableRows },
    rankTable: {
      header: ['Rank', 'NIS', 'Nama siswa', 'Kelas', 'Nilai', 'Peringatan', 'Status'],
      rows: rows.map((row) => [
        row.rank,
        row.nis,
        row.name,
        row.className ?? '',
        row.score === null ? '' : row.score,
        row.total,
        reportStatusLabel(row.status),
      ]),
    },
    activityTable: { header: activityHeader, rows: activityRows },
    activityNote: 'NIS dan identitas peserta diambil dari data akun; kolom aktivitas dihitung dari log pelanggaran.',
    // Diisi async oleh pemanggil (butuh query log pelanggaran peserta terpilih).
    selectedActivity: null,
    ringkasan: [
      { bagian: 'Judul quiz', nilai: quiz.title },
      { bagian: 'Kelompok soal', nilai: groupLabel },
      { bagian: 'Guru pembuat', nilai: quiz.teacherName ?? '—' },
      { bagian: 'Kelas target', nilai: quiz.classNames.join(', ') || '—' },
      { bagian: 'Jadwal', nilai: scheduleLine },
      { bagian: 'Status quiz', nilai: quiz.status },
      { bagian: 'Peserta', nilai: String(quiz.participantCount) },
      { bagian: 'Rata-rata nilai', nilai: stats.average === null ? '—' : numberFormat.format(stats.average) },
      { bagian: 'Nilai tertinggi', nilai: stats.highest === null ? '—' : numberFormat.format(stats.highest) },
      { bagian: 'Siswa selesai', nilai: `${stats.completed} / ${quiz.participantCount}` },
      { bagian: 'Ujian dihentikan', nilai: String(stats.stopped) },
      { bagian: 'Total peringatan', nilai: String(stats.totalWarnings) },
      { bagian: 'Ambang lulus', nilai: String(quiz.passingScore) },
    ],
    signature: [
      { label: 'Guru', value: quiz.teacherName ?? '—' },
      {
        label: 'Dicetak',
        value: new Intl.DateTimeFormat('id-ID', {
          dateStyle: 'long',
          timeStyle: 'short',
          timeZone: APP_TIME_ZONE,
        }).format(new Date()),
      },
    ],
    footerLeft: `Quizkan · ${reportId}`,
    xlsxAoa,
    xlsxMerges,
    xlsxCols,
    csvRaw,
    csvHeader,
    csvColumnCount: header.length,
    csvRowCount: tableRows.length,
  };
}

/**
 * Lengkapi dokumen dengan rincian aktivitas satu peserta terpilih (peserta
 * dengan peringatan terbanyak) — blok "03" pada pratinjau PDF dan baris
 * AKTIVITAS TERPILIH pada sheet XLSX. Dipisah dari buildExportDoc karena
 * butuh query log pelanggaran tersendiri.
 */
export async function withSelectedActivity(doc: ExportDoc, report: QuizReport): Promise<ExportDoc> {
  const target = [...report.rows].sort((a, b) => b.total - a.total).find((row) => row.total > 0);
  if (!target) return doc;

  const violations = await prisma.violation.findMany({
    where: { quizParticipantId: target.participantId },
    select: { occurredAt: true, typeCode: true, action: true },
    orderBy: { occurredAt: 'asc' },
  });
  const answers = await prisma.quizAnswer.findMany({
    where: { quizParticipantId: target.participantId },
    select: { isCorrect: true },
  });
  const correct = answers.filter((answer) => answer.isCorrect === true).length;

  const events = violations.map(
    (violation) =>
      `${formatClockSeconds(violation.occurredAt)} · ${violation.typeCode} — ` +
      (violation.action === 'terminated'
        ? 'ujian dihentikan otomatis pada kejadian ini.'
        : 'peringatan ditampilkan; ujian dilanjutkan.'),
  );
  if (answers.length > 0) {
    events.push(
      `${formatClockSeconds(target.submittedAt ?? violations[violations.length - 1]?.occurredAt ?? new Date())} · ` +
        `Jawaban dikumpulkan — ${correct} jawaban benar dari ${answers.length} soal` +
        (target.score === null ? '.' : ` · Nilai akhir ${numberFormat.format(target.score)}/100.`),
    );
  }

  const summaryLine = ACTIVITY_COLUMNS.map(
    (column) => `${column.label}: ${target.activity[column.key] ?? 0}`,
  ).join(' · ');

  const selectedActivity = {
    heading: `${target.name} · ${target.total} peringatan`,
    summaryLine,
    events,
  };

  // Sheet XLSX menampilkan blok aktivitas terpilih tepat setelah tabel peserta,
  // sama seperti pratinjau — jadi sisipkan ke grid yang sama, beserta rentang
  // gabungan barisnya agar pratinjau dan berkas tetap identik.
  const base = doc.xlsxAoa.length; // baris kosong pemisah
  const lastCol = doc.table.header.length - 1;
  const xlsxAoa = [
    ...doc.xlsxAoa,
    [],
    [`AKTIVITAS TERPILIH | ${selectedActivity.heading}`],
    [summaryLine],
    ...events.map((event) => [event]),
  ];
  const xlsxMerges = [
    ...doc.xlsxMerges,
    ...[base + 1, base + 2, ...events.map((_, index) => base + 3 + index)].map((row) => ({
      r: row,
      c: 0,
      r2: row,
      c2: lastCol,
    })),
  ];

  return { ...doc, selectedActivity, xlsxAoa, xlsxMerges };
}
