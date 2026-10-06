import { QuestionType } from '@prisma/client';

/**
 * Penilaian otomatis. Dipanggil saat jawaban disimpan (agar live monitoring
 * bisa menampilkan skor berjalan) dan saat submit/auto-submit.
 */

export interface GradableQuestion {
  id: string;
  type: QuestionType;
  answerKey: string | null;
  points: number;
  options: Array<{ id: string; isCorrect: boolean }>;
}

export interface SubmittedAnswer {
  selectedOptionId?: string | null;
  selectedOptionIds?: string[];
  textAnswer?: string | null;
}

export interface GradeResult {
  isCorrect: boolean;
  pointsAwarded: number;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function gradeAnswer(question: GradableQuestion, answer: SubmittedAnswer): GradeResult {
  const correctIds = question.options.filter((o) => o.isCorrect).map((o) => o.id);

  switch (question.type) {
    case QuestionType.MULTIPLE_CHOICE:
    case QuestionType.TRUE_FALSE: {
      const isCorrect = !!answer.selectedOptionId && correctIds.includes(answer.selectedOptionId);
      return { isCorrect, pointsAwarded: isCorrect ? question.points : 0 };
    }

    case QuestionType.MULTIPLE_ANSWER: {
      const selected = new Set(answer.selectedOptionIds ?? []);
      // Tanpa nilai parsial: harus persis sama dengan kunci jawaban.
      const isCorrect =
        selected.size === correctIds.length && correctIds.every((id) => selected.has(id));
      return { isCorrect, pointsAwarded: isCorrect ? question.points : 0 };
    }

    case QuestionType.SHORT_ANSWER: {
      if (!answer.textAnswer || !question.answerKey) {
        return { isCorrect: false, pointsAwarded: 0 };
      }
      // answerKey menampung beberapa varian jawaban yang dipisah "|"
      const accepted = question.answerKey.split('|').map(normalize).filter(Boolean);
      const isCorrect = accepted.includes(normalize(answer.textAnswer));
      return { isCorrect, pointsAwarded: isCorrect ? question.points : 0 };
    }

    default:
      return { isCorrect: false, pointsAwarded: 0 };
  }
}

export interface ScoreSummary {
  rawPoints: number;
  maxPoints: number;
  score: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
}

/**
 * Rekap nilai peserta. `score` diskalakan ke 0-100 agar leaderboard tetap
 * sebanding meskipun bobot total tiap quiz berbeda.
 */
export function summarizeScore(params: {
  totalQuestions: number;
  maxPoints: number;
  answers: Array<{ isCorrect: boolean | null; pointsAwarded: number }>;
}): ScoreSummary {
  const correctCount = params.answers.filter((a) => a.isCorrect === true).length;
  const answeredCount = params.answers.length;
  const rawPoints = params.answers.reduce((sum, a) => sum + a.pointsAwarded, 0);
  const score = params.maxPoints > 0 ? (rawPoints / params.maxPoints) * 100 : 0;

  return {
    rawPoints,
    maxPoints: params.maxPoints,
    score: Math.round(score * 100) / 100,
    correctCount,
    wrongCount: answeredCount - correctCount,
    unansweredCount: Math.max(0, params.totalQuestions - answeredCount),
  };
}

/** Fisher-Yates - dipakai untuk opsi "acak soal" per peserta. */
export function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
