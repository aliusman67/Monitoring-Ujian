import { z } from 'zod';

/**
 * Mata pelajaran dibuat guru/admin langsung dari portal (tidak lagi hanya
 * lewat seeder) agar mereka dapat mengelompokkan bank soal & ujian per mapel.
 * Nama unik di database; maks 100 karakter (subjects.name VarChar(100)).
 */
export const createSubjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama mata pelajaran minimal 2 karakter')
    .max(100, 'Nama mata pelajaran maksimal 100 karakter'),
});

export type CreateSubjectInput = z.infer<typeof createSubjectSchema>;
