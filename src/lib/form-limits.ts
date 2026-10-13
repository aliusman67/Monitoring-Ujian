/**
 * Batas panjang input form DI KLIENT, dicerminkan dari validator server
 * (src/lib/validators/*) dan kolom Prisma (schema.prisma) supaya user tidak
 * bisa mengetim leng lebih panjang dari yang diterima server dan menolak di
 * akhir dengan error 422.
 *
 * Bila salah satu berubah (DB/validator), ubah juga nilai di sini — grep
 * pemakaian LIMITS untuk daftar form yang terdampak.
 */

export const LIMITS = {
  // --- identitas akun -------------------------------------------------------
  name: 150, // users.name VarChar(150)
  username: 100, // users.username VarChar(100)
  /** siswa.nis & guru.nip VarChar(50) — batas input NIP/NIS di semua form. */
  nis: 50,
  nip: 50,
  phone: 30,
  password: 72, // batas bcrypt/zod policy
  email: 255,

  // --- identifier login/forgot (username 100 / NIP 50) ----------------------
  identifier: 100,

  // --- master data -----------------------------------------------------------
  academicYearName: 20, // academic_years.name VarChar(20), mis. "2025/2026"
  className: 100, // classes.name VarChar(100)
  subjectName: 100, // subjects.name VarChar(100)
  groupTitle: 200, // question_groups.title
  quizTitle: 200, // quizzes.title
  description: 2000, // deskripsi umum (grup soal, quiz)

  // --- soal & jawaban --------------------------------------------------------
  explanation: 5000, // question.explanation
  imageUrl: 500, // question.image_url VarChar(500)
  optionLabel: 10, // question_options.option_label VarChar(10)

  // --- numerik ---------------------------------------------------------------
  maxViolations: 100,
  passingScore: 100,
  pointsMax: 1000,

  // --- lain-lain --------------------------------------------------------------
  kickReason: 255,
  search: 120, // query `search` di listQuestionSchema dst.
} as const;
