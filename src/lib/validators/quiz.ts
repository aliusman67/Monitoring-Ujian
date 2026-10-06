import { QuizStatus, ViolationType, ViolationSeverity } from '@prisma/client';
import { z } from 'zod';
import { dateTimeSchema, exportFormatSchema, paginationSchema, uuidSchema } from './common';

export const createQuizSchema = z.object({
  title: z.string().trim().min(3, 'Judul quiz minimal 3 karakter').max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  subjectId: uuidSchema.nullable().optional(),

  scheduledStartAt: dateTimeSchema,
  scheduledEndAt: dateTimeSchema,
  durationMinutes: z.coerce
    .number()
    .int()
    .min(1, 'Durasi minimal 1 menit')
    .max(600, 'Durasi maksimal 600 menit'),

  /** 0 berarti fitur diskualifikasi otomatis dimatikan. */
  maxViolations: z.coerce.number().int().min(0).max(100).default(3),
  autoKickOnMax: z.boolean().default(true),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  showResult: z.boolean().default(true),
  passingScore: z.coerce.number().int().min(0).max(100).default(70),

  classroomIds: z.array(uuidSchema).min(1, 'Pilih minimal satu kelas peserta'),
  questions: z
    .array(
      z.object({
        questionId: uuidSchema,
        points: z.coerce.number().int().min(1).max(100).optional(),
      }),
    )
    .default([]),
});

export const updateQuizSchema = createQuizSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Tidak ada perubahan yang dikirim' },
);

export const listQuizzesSchema = paginationSchema.extend({
  status: z.nativeEnum(QuizStatus).optional(),
  subjectId: uuidSchema.optional(),
  classroomId: uuidSchema.optional(),
  createdById: uuidSchema.optional(),
  from: dateTimeSchema.optional(),
  to: dateTimeSchema.optional(),
});

export const syncQuizQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        questionId: uuidSchema,
        points: z.coerce.number().int().min(1).max(100).optional(),
      }),
    )
    .min(1, 'Quiz harus memiliki minimal satu soal'),
});

export const kickParticipantSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(255),
});

export const exportQuizSchema = z.object({
  format: exportFormatSchema,
  /** Sertakan sheet rincian pelanggaran per peserta. */
  includeViolations: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  includeAnswers: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

// ---------------------------------------------------------------------------
// Sisi peserta (web & mobile)
// ---------------------------------------------------------------------------

export const joinQuizSchema = z.object({
  joinCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(4, 'Kode join tidak valid')
    .max(10, 'Kode join tidak valid'),
  deviceId: z.string().trim().max(128).optional(),
});

export const submitAnswerSchema = z
  .object({
    questionId: uuidSchema,
    selectedOptionId: uuidSchema.nullable().optional(),
    selectedOptionIds: z.array(uuidSchema).max(6).optional(),
    textAnswer: z.string().trim().max(2000).nullable().optional(),
    isFlagged: z.boolean().default(false),
    timeSpentSeconds: z.coerce.number().int().min(0).max(86400).default(0),
  })
  .refine(
    (data) =>
      data.selectedOptionId != null ||
      (data.selectedOptionIds?.length ?? 0) > 0 ||
      (data.textAnswer?.length ?? 0) > 0,
    { message: 'Jawaban tidak boleh kosong' },
  );

export const bulkAnswersSchema = z.object({
  answers: z.array(submitAnswerSchema).min(1).max(200),
});

/**
 * Metadata pelanggaran dibatasi ketat karena payload ini disimpan mentah dan
 * ditampilkan kembali ke panel guru (linimasa/detail peserta): tanpa batas,
 * siswa bisa menaruh HTML/script raksasa (XSS stored di UI guru) atau JSON
 * tak terhingga (pertumbuhan tabel). Hanya primitif non-string panjang & array
 * bersarang yang diterima, maksimal 20 kunci dan 2 KB hasil serialisasi.
 */
const violationMetadataSchema = z
  .record(z.union([z.string().max(120), z.number(), z.boolean(), z.null()]))
  .refine((meta) => Object.keys(meta).length <= 20, 'metadata maksimal 20 kunci')
  .refine((meta) => JSON.stringify(meta).length <= 2_000, 'metadata maksimal 2.000 karakter')
  .optional();

export const recordViolationSchema = z.object({
  type: z.nativeEnum(ViolationType),
  severity: z.nativeEnum(ViolationSeverity).optional(),
  durationMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
  metadata: violationMetadataSchema,
  // .url() WHATWG menerima skrip seperti javascript: - batasi ke http/https
  // murni agar URL tidak bisa dipakai sebagai vektor XSS/tracking di UI guru.
  screenshotUrl: z
    .string()
    .url('URL tangkapan layar tidak valid')
    .max(500)
    .refine((url) => /^https?:\/\//i.test(url), 'URL tangkapan layar harus http/https')
    .optional(),
  /** Waktu deteksi di perangkat; server menolak nilai di masa depan. */
  detectedAt: dateTimeSchema.optional(),
});

/** Klien mobile dapat mengirim beberapa pelanggaran sekaligus setelah offline. */
export const bulkViolationsSchema = z.object({
  violations: z.array(recordViolationSchema).min(1).max(50),
});

export const submitQuizSchema = z.object({
  /** Jawaban terakhir yang belum sempat tersinkron sebelum submit. */
  answers: z.array(submitAnswerSchema).max(200).optional(),
  reason: z.enum(['MANUAL', 'TIMEOUT']).default('MANUAL'),
});

export const heartbeatSchema = z.object({
  /** Soal yang sedang dibuka, untuk ditampilkan di live monitoring. */
  currentQuestionIndex: z.coerce.number().int().min(0).optional(),
});

export type CreateQuizInput = z.infer<typeof createQuizSchema>;
export type UpdateQuizInput = z.infer<typeof updateQuizSchema>;
export type ListQuizzesQuery = z.infer<typeof listQuizzesSchema>;
export type SubmitAnswerInput = z.infer<typeof submitAnswerSchema>;
export type RecordViolationInput = z.infer<typeof recordViolationSchema>;
