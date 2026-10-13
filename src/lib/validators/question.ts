import { z } from 'zod';
import { idSchema, paginationSchema } from './common';

export const questionTypeSchema = z.enum(['multiple_choice', 'essay']);

export const optionInputSchema = z.object({
  optionLabel: z.string().trim().min(1, 'Label opsi wajib diisi').max(10),
  optionText: z.string().trim().min(1, 'Teks opsi wajib diisi'),
  isCorrect: z.boolean().default(false),
});

export const createQuestionGroupSchema = z.object({
  title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  /** Mata pelajaran (opsional; null = lepas dari mapel). */
  subjectId: idSchema.optional().nullable(),
});

export const updateQuestionGroupSchema = createQuestionGroupSchema
  .partial()
  .extend({ status: z.enum(['active', 'archived']).optional() })
  .refine((data) => Object.keys(data).length > 0, { message: 'Tidak ada perubahan yang dikirim' });

export const listQuestionGroupsSchema = paginationSchema.extend({
  status: z.enum(['active', 'archived']).optional(),
  subjectId: idSchema.optional(),
});

/**
 * Aturan per tipe:
 *   - multiple_choice: minimal 2 opsi, label unik, tepat satu jawaban benar
 *   - essay: tanpa opsi; penilaian manual oleh guru
 */
/**
 * `imageUrl` menerima dua bentuk (kolom DB VarChar(500)):
 *   1. URL hasil upload `/api/uploads/questions/<token>.<ext>` — dari
 *      POST /api/uploads/question-image (browser kompres -> server simpan disk).
 *   2. URL absolut http(s) — untuk gambar eksternal yang sudah tersedia.
 * Data URL base64 DITOLAK: tidak muat di kolom & membebani payload;
 * gunakan endpoint upload.
 */
const imageUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL gambar maksimal 500 karakter')
  .refine(
    (value) =>
      /^\/api\/uploads\/questions\/[0-9a-f]{32}\.(png|jpg|webp|gif)$/.test(value) ||
      /^https?:\/\/\S+$/.test(value),
    'URL gambar tidak valid — unggah lewat form (hasil: /api/uploads/questions/…) atau URL http(s)',
  );

export const createQuestionSchema = z
  .object({
    questionGroupId: idSchema,
    type: questionTypeSchema,
    content: z.string().trim().min(3, 'Isi soal minimal 3 karakter'),
    points: z.coerce.number().min(0.25, 'Poin minimal 0,25').max(1000, 'Poin maksimal 1000').default(1),
    explanation: z.string().trim().max(5000).optional().nullable(),
    imageUrl: imageUrlSchema.optional().nullable(),
    options: z.array(optionInputSchema).max(10, 'Maksimal 10 opsi').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'multiple_choice') {
      if (!data.options || data.options.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Soal pilihan ganda minimal memiliki 2 opsi' });
        return;
      }
      const labels = data.options.map((option) => option.optionLabel.toUpperCase());
      if (new Set(labels).size !== labels.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Label opsi harus unik (A, B, C, ...)' });
      }
      if (data.options.filter((option) => option.isCorrect).length !== 1) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Tepat satu opsi harus ditandai sebagai jawaban benar' });
      }
    } else if (data.options && data.options.length > 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Soal esai tidak memakai opsi jawaban' });
    }
  });

export const listQuestionsSchema = paginationSchema.extend({
  groupId: idSchema.optional(),
  /** Filter lewat kelompok: soal milik kelompok bermapel ini. */
  subjectId: idSchema.optional(),
  type: questionTypeSchema.optional(),
});

export const importQuestionsQuerySchema = z.object({
  // groupId kanonik dikirim sebagai field form-data multipart; query hanya
  // fallback kompatibel-kembali untuk klien lama (docs/WEB_CONTRACT.md).
  groupId: idSchema.optional(),
});

export const questionTemplateQuerySchema = z.object({
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
