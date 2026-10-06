import { Difficulty, QuestionType } from '@prisma/client';
import { z } from 'zod';
import { paginationSchema, uuidSchema } from './common';

const optionSchema = z.object({
  label: z.string().trim().min(1).max(5),
  text: z.string().trim().min(1, 'Teks opsi wajib diisi').max(2000),
  imageUrl: z.string().url().max(500).nullable().optional(),
  isCorrect: z.boolean().default(false),
});

const baseQuestion = {
  subjectId: uuidSchema.nullable().optional(),
  type: z.nativeEnum(QuestionType).default(QuestionType.MULTIPLE_CHOICE),
  difficulty: z.nativeEnum(Difficulty).default(Difficulty.MEDIUM),
  gradeLevel: z.coerce.number().int().min(1).max(12).nullable().optional(),
  text: z.string().trim().min(5, 'Teks soal minimal 5 karakter').max(5000),
  imageUrl: z.string().url().max(500).nullable().optional(),
  points: z.coerce.number().int().min(1).max(100).default(1),
  explanation: z.string().trim().max(2000).nullable().optional(),
  answerKey: z.string().trim().max(1000).nullable().optional(),
  tags: z.array(z.string().trim().max(40)).max(10).default([]),
};

interface QuestionShape {
  type: QuestionType;
  answerKey?: string | null;
  options?: Array<{ label: string; isCorrect: boolean }>;
}

/**
 * Aturan konsistensi tipe soal vs opsi/kunci jawaban. Dijalankan di validator
 * agar soal cacat tidak pernah masuk bank soal - soal tanpa kunci jawaban baru
 * ketahuan saat ujian berlangsung, dan saat itu sudah terlambat.
 */
function refineQuestion(data: QuestionShape, ctx: z.RefinementCtx): void {
  const options = data.options ?? [];
  const correctCount = options.filter((o) => o.isCorrect).length;

  if (data.type === QuestionType.SHORT_ANSWER) {
    if (!data.answerKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['answerKey'],
        message: 'Soal isian singkat wajib memiliki kunci jawaban',
      });
    }
    return;
  }

  if (options.length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'Soal pilihan wajib memiliki minimal 2 opsi',
    });
    return;
  }

  const labels = options.map((o) => o.label.toUpperCase());
  if (new Set(labels).size !== labels.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'Label opsi tidak boleh duplikat',
    });
  }

  if (data.type === QuestionType.TRUE_FALSE && options.length !== 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'Soal benar/salah harus memiliki tepat 2 opsi',
    });
  }

  if (data.type === QuestionType.MULTIPLE_ANSWER) {
    if (correctCount < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Soal jawaban ganda harus memiliki minimal 2 opsi benar',
      });
    }
  } else if (correctCount !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'Harus ada tepat satu opsi yang ditandai benar',
    });
  }
}

export const createQuestionSchema = z
  .object({
    ...baseQuestion,
    options: z.array(optionSchema).max(6).default([]),
  })
  .superRefine(refineQuestion);

export const updateQuestionSchema = z
  .object({
    ...baseQuestion,
    options: z.array(optionSchema).max(6).default([]),
    isActive: z.boolean().optional(),
  })
  .superRefine(refineQuestion);

export const listQuestionsSchema = paginationSchema.extend({
  subjectId: uuidSchema.optional(),
  type: z.nativeEnum(QuestionType).optional(),
  difficulty: z.nativeEnum(Difficulty).optional(),
  gradeLevel: z.coerce.number().int().min(1).max(12).optional(),
  createdById: uuidSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export const importQuestionsQuerySchema = z.object({
  subjectId: uuidSchema.optional(),
});

export const questionTemplateQuerySchema = z.object({
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;
