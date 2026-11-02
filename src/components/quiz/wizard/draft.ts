import type { QuizDetail, QuizSaveBody, ScheduleConflict } from '../types';
import { fromLocalInputValue, toLocalInputValue } from '../format';
import { ApiRequestError } from '@/lib/api-client';

/** State form wizard buat/edit quiz (nilai input disimpan mentah, dikonversi saat save). */
export interface WizardDraft {
  title: string;
  description: string;
  /** nilai <input datetime-local> waktu lokal */
  startAt: string;
  endAt: string;
  maxViolations: string;
  passingScore: string;
  randomizeQuestions: boolean;
  randomizeAnswers: boolean;
  showResultToStudent: boolean;
  /** urutan = urutan soal */
  questions: Array<{ sourceQuestionId: number; points: number }>;
  classIds: number[];
  studentIds: number[];
  /** '' = semua agama; selain itu nilai agama untuk pembatasan peserta. */
  agama: string;
}

export const EMPTY_DRAFT: WizardDraft = {
  title: '',
  description: '',
  startAt: '',
  endAt: '',
  maxViolations: '5',
  passingScore: '70',
  randomizeQuestions: false,
  randomizeAnswers: false,
  showResultToStudent: true,
  questions: [],
  classIds: [],
  studentIds: [],
  agama: '',
};

export function draftFromDetail(detail: QuizDetail): WizardDraft {
  return {
    title: detail.title ?? '',
    description: detail.description ?? '',
    startAt: toLocalInputValue(detail.scheduledStartAt),
    endAt: toLocalInputValue(detail.scheduledEndAt),
    maxViolations: String(detail.maxViolations ?? 5),
    passingScore: String(detail.passingScore ?? 70),
    randomizeQuestions: Boolean(detail.randomizeQuestions),
    randomizeAnswers: Boolean(detail.randomizeAnswers),
    showResultToStudent: detail.showResultToStudent !== false,
    questions: (detail.questions ?? [])
      .slice()
      .sort((a, b) => a.questionOrder - b.questionOrder)
      .map((q) => ({ sourceQuestionId: q.sourceQuestionId, points: q.points })),
    classIds: (detail.targets ?? []).filter((t) => t.classId).map((t) => t.classId as number),
    studentIds: (detail.targets ?? []).filter((t) => t.studentId).map((t) => t.studentId as number),
    agama: detail.agama ?? '',
  };
}

export function draftToBody(draft: WizardDraft): QuizSaveBody {
  return {
    title: draft.title.trim(),
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    scheduledStartAt: fromLocalInputValue(draft.startAt),
    scheduledEndAt: fromLocalInputValue(draft.endAt),
    maxViolations: Number(draft.maxViolations) || 0,
    randomizeQuestions: draft.randomizeQuestions,
    randomizeAnswers: draft.randomizeAnswers,
    passingScore: Number(draft.passingScore) || 0,
    showResultToStudent: draft.showResultToStudent,
    agama: draft.agama || null,
    targets: [
      ...draft.classIds.map((classId) => ({ classId })),
      ...draft.studentIds.map((studentId) => ({ studentId })),
    ],
    questions: draft.questions.map((q) => ({
      sourceQuestionId: q.sourceQuestionId,
      // Jaring pengaman: poin tak hingga/NaN (JSON.stringify -> null) atau di
      // bawah minimum server dihilangkan agar server memakai poin bank soal
      // alih-alih menolak seluruh payload dengan 422 generik. Validasi wizard
      // (validateStep) tetap mencegah nilai aneh lolos sejak di UI.
      ...(Number.isFinite(q.points) && q.points >= 0.25 && q.points <= 1000
        ? { points: q.points }
        : {}),
    })),
  };
}

/** Ambil daftar bentrok jadwal dari error 409 CONFLICT (details.conflicts). */
export function conflictsFromError(error: unknown): ScheduleConflict[] | null {
  if (!(error instanceof ApiRequestError)) return null;
  if (error.status !== 409 && error.body.code !== 'CONFLICT') return null;
  const details = error.body.details as { conflicts?: ScheduleConflict[] } | undefined;
  return Array.isArray(details?.conflicts) ? details!.conflicts : null;
}

export const WIZARD_STEPS = [
  'Informasi Dasar',
  'Jadwal',
  'Pilih Soal',
  'Peserta',
  'Perlindungan',
  'Tinjau & Terbitkan',
] as const;
