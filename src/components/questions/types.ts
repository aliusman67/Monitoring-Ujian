/** Tipe bentuk data sesuai docs/WEB_CONTRACT.md (bank soal). */

export type QuestionType = 'multiple_choice' | 'essay';

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  essay: 'Esai',
};

export interface QuestionGroup {
  id: number;
  title: string;
  description?: string | null;
  status: string;
  subjectId?: number | null;
  subject?: { id: number; name: string } | null;
  creator?: { id: number; name: string };
  questionCount?: number;
  createdAt?: string;
}

export interface SubjectRef {
  id: number;
  name: string;
}

export interface QuestionListItem {
  id: number;
  content: string;
  type: QuestionType;
  points: number;
  group: { id: number; title: string; subject?: SubjectRef | null };
  optionCount?: number;
  createdAt?: string;
}

export interface QuestionOption {
  id?: number;
  optionLabel: string;
  optionText: string;
  isCorrect: boolean;
}

export interface QuestionDetail {
  id: number;
  content: string;
  type: QuestionType;
  points: number;
  questionGroupId?: number;
  group?: { id: number; title: string };
  explanation?: string | null;
  imageUrl?: string | null;
  options?: QuestionOption[];
  createdAt?: string;
}

/** Body POST /api/questions & PUT /api/questions/{id}. */
export interface QuestionSaveBody {
  questionGroupId: number;
  type: QuestionType;
  content: string;
  points: number;
  explanation?: string;
  imageUrl?: string;
  options?: Array<{ optionLabel: string; optionText: string; isCorrect: boolean }>;
}

/** Satu baris pratinjau impor (POST /api/questions/import/preview). */
export interface ImportPreviewRow {
  rowNumber: number;
  title: string;
  valid: boolean;
  message: string;
  points: number;
  type: QuestionType | null;
}

export interface ImportPreview {
  fileName: string;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  firstInvalidRow: number | null;
  truncated: boolean;
  rows: ImportPreviewRow[];
}

/** Hasil impor sungguhan (POST /api/questions/import). */
export interface ImportOutcome {
  jobId: number;
  totalRows: number;
  successRows: number;
  failedRows: number;
  errors: Array<{ row: number; message: string; data?: Record<string, string> }>;
}

export const MAX_OPTIONS = 5; // A–E
export const MIN_OPTIONS = 2;

export function optionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}
