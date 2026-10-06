import { z } from 'zod';
import { dateTimeSchema, idSchema, paginationSchema } from './common';

/** Target quiz: tepat satu dari classId / studentId per baris. */
export const quizTargetSchema = z
  .object({
    classId: idSchema.optional(),
    studentId: idSchema.optional(),
  })
  .refine((target) => (target.classId ? 1 : 0) + (target.studentId ? 1 : 0) === 1, {
    message: 'Target harus berupa kelas atau siswa, bukan keduanya',
  });

export const quizQuestionPickSchema = z.object({
  sourceQuestionId: idSchema,
  points: z.coerce.number().min(0.25).max(1000).optional(),
});

const quizBaseFields = {
  title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  scheduledStartAt: dateTimeSchema,
  scheduledEndAt: dateTimeSchema,
  maxViolations: z.coerce.number().int().min(0).max(100).default(3),
  randomizeQuestions: z.boolean().default(false),
  randomizeAnswers: z.boolean().default(false),
  passingScore: z.coerce.number().int().min(0).max(100).default(70),
  showResultToStudent: z.boolean().default(true),
};

export const createQuizSchema = z
  .object({
    ...quizBaseFields,
    targets: z.array(quizTargetSchema).min(1, 'Tentukan minimal satu target').max(100),
    questions: z.array(quizQuestionPickSchema).min(1, 'Pilih minimal satu soal').max(200),
  })
  .refine((data) => data.scheduledEndAt > data.scheduledStartAt, {
    path: ['scheduledEndAt'],
    message: 'Waktu selesai harus setelah waktu mulai',
  });

/** Wizard mengirim seluruh state setiap penyimpanan, jadi PATCH = bentuk penuh. */
export const updateQuizSchema = createQuizSchema;

export const listQuizzesSchema = paginationSchema.extend({
  status: z.enum(['draft', 'scheduled', 'ongoing', 'completed', 'cancelled']).optional(),
});

export const kickParticipantSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(255),
});

export type CreateQuizInput = z.infer<typeof createQuizSchema>;
export type QuizTargetInput = z.infer<typeof quizTargetSchema>;
