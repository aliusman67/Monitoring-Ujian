import { ParticipantStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, handle, parseQuery } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { writeAudit } from '@/lib/audit';
import { sheetResponse, type SheetDefinition } from '@/lib/services/spreadsheet';
import { exportQuizSchema } from '@/lib/validators/quiz';
import { rateLimit } from '@/lib/rate-limit';
import { VIOLATION_CATALOG, CATEGORY_LABELS, type ViolationCategory } from '@/lib/violations';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const STATUS_LABELS: Record<ParticipantStatus, string> = {
  INVITED: 'Belum bergabung',
  JOINED: 'Sudah bergabung',
  IN_PROGRESS: 'Sedang mengerjakan',
  SUBMITTED: 'Selesai',
  KICKED: 'Dikeluarkan',
  DISQUALIFIED: 'Didiskualifikasi',
  ABANDONED: 'Tidak menyelesaikan',
};

function formatDateTime(value: Date | null): string {
  if (!value) return '';
  // Waktu diekspor dalam zona Asia/Jakarta karena laporan dibaca oleh sekolah.
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Asia/Jakarta',
  }).format(value);
}

/**
 * GET /api/quizzes/{id}/export - unduh hasil quiz sebagai Excel atau CSV.
 *
 * Format xlsx menghasilkan beberapa sheet (Ringkasan, Hasil, Pelanggaran,
 * opsional Jawaban); format csv hanya memuat sheet Hasil karena CSV tidak
 * mendukung banyak tabel.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');
  // Ekspor memuat seluruh peserta (+jawaban) - query terberat di sisi guru.
  await rateLimit(`export:${auth.user.id}`, 20, 60);
  const query = parseQuery(request, exportQuizSchema);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      createdById: true,
      status: true,
      joinCode: true,
      scheduledStartAt: true,
      scheduledEndAt: true,
      startedAt: true,
      endedAt: true,
      durationMinutes: true,
      maxViolations: true,
      passingScore: true,
      shuffleQuestions: true,
      subject: { select: { code: true, name: true } },
      createdBy: { select: { fullName: true } },
      targets: { select: { classroom: { select: { name: true } } } },
      questions: { select: { points: true } },
    },
  });

  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  const participants = await prisma.quizParticipant.findMany({
    where: { quizId: id, status: { not: ParticipantStatus.INVITED } },
    orderBy: [{ score: 'desc' }, { submittedAt: 'asc' }],
    select: {
      id: true,
      status: true,
      score: true,
      rawPoints: true,
      maxPoints: true,
      correctCount: true,
      wrongCount: true,
      unansweredCount: true,
      totalViolations: true,
      lastViolationAt: true,
      startedAt: true,
      submittedAt: true,
      kickReason: true,
      student: {
        select: {
          fullName: true,
          nis: true,
          email: true,
          enrollments: { select: { classroom: { select: { name: true } } } },
        },
      },
    },
  });

  const participantIds = participants.map((p) => p.id);

  const violationCounts = participantIds.length
    ? await prisma.violationLog.groupBy({
        by: ['participantId', 'type'],
        where: { participantId: { in: participantIds } },
        _count: { _all: true },
      })
    : [];

  // Rekap per kategori supaya kolom laporan tetap ringkas dan stabil.
  const categoryTotals = new Map<string, Record<ViolationCategory, number>>();
  for (const row of violationCounts) {
    const current =
      categoryTotals.get(row.participantId) ??
      ({ FOCUS: 0, NAVIGATION: 0, INPUT: 0, CAMERA: 0, OTHER: 0 } as Record<ViolationCategory, number>);
    current[VIOLATION_CATALOG[row.type].category] += row._count._all;
    categoryTotals.set(row.participantId, current);
  }

  const resultRows = participants.map((p, index) => {
    const categories = categoryTotals.get(p.id);
    return {
      Peringkat: index + 1,
      Nama: p.student.fullName,
      NIS: p.student.nis ?? '',
      Email: p.student.email,
      Kelas: p.student.enrollments.map((e) => e.classroom.name).join(', '),
      Status: STATUS_LABELS[p.status],
      Skor: Number(p.score),
      'Poin Diperoleh': p.rawPoints,
      'Poin Maksimal': p.maxPoints,
      Benar: p.correctCount,
      Salah: p.wrongCount,
      'Tidak Dijawab': p.unansweredCount,
      Lulus: Number(p.score) >= quiz.passingScore ? 'Ya' : 'Tidak',
      'Total Pelanggaran': p.totalViolations,
      [CATEGORY_LABELS.FOCUS]: categories?.FOCUS ?? 0,
      [CATEGORY_LABELS.NAVIGATION]: categories?.NAVIGATION ?? 0,
      [CATEGORY_LABELS.INPUT]: categories?.INPUT ?? 0,
      [CATEGORY_LABELS.CAMERA]: categories?.CAMERA ?? 0,
      'Pelanggaran Terakhir': formatDateTime(p.lastViolationAt),
      Mulai: formatDateTime(p.startedAt),
      Selesai: formatDateTime(p.submittedAt),
      'Durasi (menit)':
        p.startedAt && p.submittedAt
          ? Math.round((p.submittedAt.getTime() - p.startedAt.getTime()) / 60000)
          : '',
      'Alasan Dikeluarkan': p.kickReason ?? '',
    };
  });

  const sheets: SheetDefinition[] = [{ name: 'Hasil', rows: resultRows }];

  if (query.format === 'xlsx') {
    const scores = participants.map((p) => Number(p.score));
    sheets.unshift({
      name: 'Ringkasan',
      rows: [
        { Keterangan: 'Judul quiz', Nilai: quiz.title },
        { Keterangan: 'Mata pelajaran', Nilai: quiz.subject ? `${quiz.subject.code} - ${quiz.subject.name}` : '-' },
        { Keterangan: 'Pembuat', Nilai: quiz.createdBy.fullName },
        { Keterangan: 'Kelas peserta', Nilai: quiz.targets.map((t) => t.classroom.name).join(', ') },
        { Keterangan: 'Kode join', Nilai: quiz.joinCode },
        { Keterangan: 'Status', Nilai: quiz.status },
        { Keterangan: 'Jadwal mulai', Nilai: formatDateTime(quiz.scheduledStartAt) },
        { Keterangan: 'Jadwal selesai', Nilai: formatDateTime(quiz.scheduledEndAt) },
        { Keterangan: 'Dimulai pada', Nilai: formatDateTime(quiz.startedAt) },
        { Keterangan: 'Diakhiri pada', Nilai: formatDateTime(quiz.endedAt) },
        { Keterangan: 'Durasi pengerjaan (menit)', Nilai: quiz.durationMinutes },
        { Keterangan: 'Maksimal pelanggaran', Nilai: quiz.maxViolations },
        { Keterangan: 'Acak soal', Nilai: quiz.shuffleQuestions ? 'Ya' : 'Tidak' },
        { Keterangan: 'Jumlah soal', Nilai: quiz.questions.length },
        { Keterangan: 'Total poin', Nilai: quiz.questions.reduce((sum, q) => sum + q.points, 0) },
        { Keterangan: 'KKM', Nilai: quiz.passingScore },
        { Keterangan: 'Jumlah peserta', Nilai: participants.length },
        {
          Keterangan: 'Rata-rata skor',
          Nilai: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : 0,
        },
        { Keterangan: 'Skor tertinggi', Nilai: scores.length ? Math.max(...scores) : 0 },
        { Keterangan: 'Skor terendah', Nilai: scores.length ? Math.min(...scores) : 0 },
        { Keterangan: 'Diekspor pada', Nilai: formatDateTime(new Date()) },
        { Keterangan: 'Diekspor oleh', Nilai: auth.user.fullName },
      ],
    });

    if (query.includeViolations && participantIds.length > 0) {
      const logs = await prisma.violationLog.findMany({
        where: { participantId: { in: participantIds } },
        orderBy: { detectedAt: 'asc' },
        select: {
          detectedAt: true,
          type: true,
          severity: true,
          durationMs: true,
          participant: { select: { student: { select: { fullName: true, nis: true } } } },
        },
      });

      sheets.push({
        name: 'Pelanggaran',
        rows: logs.map((log) => ({
          Waktu: formatDateTime(log.detectedAt),
          Nama: log.participant.student.fullName,
          NIS: log.participant.student.nis ?? '',
          Kategori: CATEGORY_LABELS[VIOLATION_CATALOG[log.type].category],
          Jenis: VIOLATION_CATALOG[log.type].label,
          Tingkat: log.severity,
          'Durasi (detik)': log.durationMs ? Math.round(log.durationMs / 1000) : '',
        })),
      });
    }

    if (query.includeAnswers && participantIds.length > 0) {
      const answers = await prisma.answer.findMany({
        where: { participantId: { in: participantIds } },
        orderBy: [{ participantId: 'asc' }, { answeredAt: 'asc' }],
        select: {
          isCorrect: true,
          pointsAwarded: true,
          textAnswer: true,
          timeSpentSeconds: true,
          answeredAt: true,
          question: { select: { text: true } },
          selectedOption: { select: { label: true, text: true } },
          participant: { select: { student: { select: { fullName: true, nis: true } } } },
        },
      });

      sheets.push({
        name: 'Jawaban',
        rows: answers.map((a) => ({
          Nama: a.participant.student.fullName,
          NIS: a.participant.student.nis ?? '',
          Soal: a.question.text.slice(0, 300),
          Jawaban: a.selectedOption ? `${a.selectedOption.label}. ${a.selectedOption.text}` : (a.textAnswer ?? ''),
          Benar: a.isCorrect === null ? 'Belum dinilai' : a.isCorrect ? 'Ya' : 'Tidak',
          Poin: a.pointsAwarded,
          'Waktu Pengerjaan (detik)': a.timeSpentSeconds,
          'Dijawab Pada': formatDateTime(a.answeredAt),
        })),
      });
    }
  }

  writeAudit({
    actorId: auth.user.id,
    action: 'quiz.export',
    entityType: 'quiz',
    entityId: id,
    metadata: { format: query.format, participantCount: participants.length },
    request,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return sheetResponse(sheets, `hasil-${quiz.title}-${stamp}`, query.format);
});
