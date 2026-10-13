/** Tipe bentuk data sesuai docs/WEB_CONTRACT.md (quiz & monitoring). */

export interface QuizListItem {
  id: number;
  title: string;
  status: string;
  scheduledStartAt?: string | null;
  scheduledEndAt?: string | null;
  maxViolations?: number;
  passingScore?: number;
  participantCount?: number;
  /** Pembatasan peserta per agama; null = semua agama. */
  agama?: string | null;
  creator?: { id: number; name: string };
}

export interface QuizTarget {
  id: number;
  classId?: number | null;
  studentId?: number | null;
  class?: { id: number; name: string } | null;
  student?: { id: number; nis: string; name: string } | null;
}

export interface QuizQuestionRef {
  id: number;
  sourceQuestionId: number;
  questionOrder: number;
  type: string;
  content: string;
  points: number;
}

/** GET /api/quizzes/{id} — detail draft lengkap. */
export interface QuizDetail extends QuizListItem {
  description?: string | null;
  randomizeQuestions?: boolean;
  randomizeAnswers?: boolean;
  showResultToStudent?: boolean;
  agama?: string | null;
  targets?: QuizTarget[];
  questions?: QuizQuestionRef[];
}

/** Body POST/PATCH /api/quizzes. */
export interface QuizSaveBody {
  title: string;
  description?: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  maxViolations: number;
  randomizeQuestions: boolean;
  randomizeAnswers: boolean;
  passingScore: number;
  showResultToStudent: boolean;
  agama?: string | null;
  targets: Array<{ classId?: number; studentId?: number }>;
  questions: Array<{ sourceQuestionId: number; points?: number }>;
}

/** 409 CONFLICT details.conflicts (bentrok jadwal). */
export interface ScheduleConflict {
  id: number;
  title: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
}

export interface WaitingRoomParticipant {
  id: number;
  user: { id: number; name: string; username: string };
  classId?: number | null;
  status: string;
  joinedAt?: string | null;
}

export interface WaitingRoomData {
  quiz: QuizListItem;
  counts: { invited: number; joined: number; total: number };
  participants: WaitingRoomParticipant[];
}

export interface MonitorParticipant {
  id: number;
  user: { id: number; name: string; username?: string; nis?: string };
  className?: string | null;
  status: string;
  score: number | null;
  violationCount: number;
  lastViolationAt?: string | null;
  lastSeenAt?: string | null;
  answeredCount?: number;
  correctCount?: number;
}

export interface ViolationTotal {
  code: string;
  label: string;
  category?: string;
  count: number;
}

export interface MonitorData {
  quiz: QuizListItem;
  participants: MonitorParticipant[];
  violationTotals: ViolationTotal[];
}

export interface ViolationTimelineItem {
  id: number;
  typeCode: string;
  label: string;
  category?: string;
  action?: string | null;
  occurredAt: string;
  metadata?: Record<string, unknown> | null;
}

export interface ParticipantDetail {
  id: number;
  user?: { id: number; name: string; username?: string; nis?: string };
  className?: string | null;
  status: string;
  score?: number | null;
  violationCount?: number;
  violations?: ViolationTimelineItem[];
  timeline?: ViolationTimelineItem[];
  answers?: unknown[];
}

export interface ResultParticipant {
  id: number;
  user: { id: number; name: string; nis?: string; username?: string };
  className?: string | null;
  status: string;
  score: number | null;
  isPassed: boolean | null;
  violationCount?: number;
  submittedAt?: string | null;
  essayPending?: number | boolean;
}

export interface ResultsData {
  quiz: QuizListItem;
  stats: {
    average: number | null;
    highest: number | null;
    lowest: number | null;
    passedCount: number;
    participantCount: number;
  };
  participants: ResultParticipant[];
}

export interface GradingQueueItem {
  participantId: number;
  userName: string;
  nis?: string;
  className?: string | null;
  status: string;
  essayCount: number;
  gradedCount: number;
  pendingCount: number;
  score: number | null;
}

export interface GradingItem {
  /** id BigInt quiz_answers — datang sebagai string dari API. */
  answerId: string;
  position: number;
  type: string;
  content: string;
  points: number;
  answerText?: string | null;
  selectedOptionLabel?: string | null;
  pointsAwarded?: number | null;
  isCorrect?: boolean | null;
}

export interface GradingParticipantData {
  participant: {
    id: number;
    user?: { id: number; name: string; nis?: string };
    className?: string | null;
    status: string;
    score?: number | null;
  };
  items: GradingItem[];
}

export interface ClassOption {
  id: number;
  name: string;
  status?: string;
  academicYear?: { id: number; name: string };
  studentCount?: number;
}

export interface ClassStudent {
  siswaId: number;
  userId: number;
  nis: string;
  name: string;
  gender?: string | null;
}

/**
 * GET /api/quizzes/{id}/export/preview — model dokumen ekspor. Bentuk ini
 * cermin klien dari `ExportDoc` di src/lib/services/quiz-export-doc.ts;
 * pratinjau merendernya apa adanya dan endpoint /export menserialisasi objek
 * yang sama, jadi berkas unduhan identik dengan pratinjau.
 */
export interface ExportDocView {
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
  rankTable: { header: string[]; rows: Array<Array<string | number>> };
  activityTable: { header: string[]; rows: Array<Array<string | number>> };
  activityNote: string;
  selectedActivity: { heading: string; summaryLine: string; events: string[] } | null;
  ringkasan: Array<{ bagian: string; nilai: string }>;
  signature: Array<{ label: string; value: string }>;
  footerLeft: string;
  xlsxAoa: Array<Array<string | number | null>>;
  xlsxMerges: Array<{ r: number; c: number; r2: number; c2: number }>;
  xlsxCols: number[];
  csvRaw: string;
  csvHeader: string[];
  csvColumnCount: number;
  csvRowCount: number;
}

/** GET /api/quizzes/{id}/report — "Detail Riwayat Quiz" (matriks pelanggaran). */
export interface ReportColumn {
  code: string;
  label: string;
  category?: string;
  count: number;
}

export interface ReportRow {
  participantId: number;
  /** Peringkat 1-based (nilai desc, null terakhir). */
  rank: number;
  name: string;
  nis: string;
  className: string | null;
  status: string;
  score: number | null;
  total: number;
  counts: Record<string, number>;
  /** Enam kolom aktivitas sesuai format ekspor (alih_tab … fokus). */
  activity: Record<string, number>;
  submittedAt?: string | null;
}

export interface ReportData {
  quiz: {
    id: number;
    title: string;
    status: string;
    scheduledStartAt?: string | null;
    scheduledEndAt?: string | null;
    endedAt?: string | null;
    teacherName?: string | null;
    classNames: string[];
    participantCount: number;
    questionCount: number;
    /** Kelompok soal penyusun terbanyak ("Kelompok soal" pada desain). */
    packetName?: string | null;
    maxViolations: number;
    randomizeQuestions: boolean;
    randomizeAnswers: boolean;
    passingScore: number;
  };
  stats: {
    average: number | null;
    highest: number | null;
    completed: number;
    stopped: number;
    totalWarnings: number;
    gradedCount: number;
  };
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: {
    alerts: number;
    blocked: number;
    total: number;
    participantsWithAlerts: number;
    stoppedParticipants: number;
    completedParticipants: number;
  };
}
