/**
 * Seed data pengembangan: satu admin, beberapa guru, kelas, mata pelajaran,
 * siswa, bank soal, dan satu quiz siap uji.
 *
 * Aman dijalankan berulang kali - seluruhnya memakai upsert berdasarkan kolom
 * unik, jadi `npm run db:seed` tidak menggandakan data.
 */

import { Difficulty, PrismaClient, QuestionType, QuizStatus, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();

const ACADEMIC_YEAR = '2025/2026';
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function joinCode(length = 6): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += JOIN_CODE_ALPHABET[bytes[i]! % JOIN_CODE_ALPHABET.length];
  }
  return code;
}

async function main() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@smpn5.sch.id';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin#12345';
  // Cost 12: samakan dengan kebijakan runtime (src/lib/crypto.ts) agar seed
  // tidak menghasilkan hash yang lebih lemah dari hash buatan aplikasi.
  const defaultPassword = await bcrypt.hash('Siswa#12345', 12);
  const teacherPassword = await bcrypt.hash('Guru#12345', 12);

  // --- Admin ---------------------------------------------------------------
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 12),
      fullName: 'Administrator Sekolah',
      role: Role.ADMIN,
      nip: '198001012005011001',
    },
  });

  // --- Mata pelajaran ------------------------------------------------------
  const subjectSeeds = [
    { code: 'MTK', name: 'Matematika' },
    { code: 'IPA', name: 'Ilmu Pengetahuan Alam' },
    { code: 'BIN', name: 'Bahasa Indonesia' },
    { code: 'BIG', name: 'Bahasa Inggris' },
  ];

  const subjects = await Promise.all(
    subjectSeeds.map((subject) =>
      prisma.subject.upsert({
        where: { code: subject.code },
        update: { name: subject.name },
        create: subject,
      }),
    ),
  );

  // --- Guru ----------------------------------------------------------------
  const teacherSeeds = [
    { email: 'budi.guru@smpn5.sch.id', fullName: 'Budi Santoso', nip: '198503152010011002' },
    { email: 'siti.guru@smpn5.sch.id', fullName: 'Siti Rahayu', nip: '199001202012012003' },
  ];

  const teachers = await Promise.all(
    teacherSeeds.map((teacher) =>
      prisma.user.upsert({
        where: { email: teacher.email },
        update: {},
        create: { ...teacher, passwordHash: teacherPassword, role: Role.TEACHER },
      }),
    ),
  );

  // --- Kelas ---------------------------------------------------------------
  const classroomSeeds = [
    { name: '7A', gradeLevel: 7, homeroomId: teachers[0]!.id },
    { name: '7B', gradeLevel: 7, homeroomId: teachers[1]!.id },
    { name: '8A', gradeLevel: 8, homeroomId: teachers[0]!.id },
  ];

  const classrooms = await Promise.all(
    classroomSeeds.map((classroom) =>
      prisma.classroom.upsert({
        where: { name_academicYear: { name: classroom.name, academicYear: ACADEMIC_YEAR } },
        update: { homeroomId: classroom.homeroomId },
        create: { ...classroom, academicYear: ACADEMIC_YEAR },
      }),
    ),
  );

  // --- Siswa ---------------------------------------------------------------
  const firstNames = ['Andi', 'Bella', 'Citra', 'Dimas', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indah', 'Joko'];
  const lastNames = ['Pratama', 'Wijaya', 'Lestari', 'Nugroho', 'Safitri'];

  let studentIndex = 0;
  for (const classroom of classrooms) {
    for (let i = 0; i < 10; i += 1) {
      const nis = `2025${String(1000 + studentIndex).padStart(4, '0')}`;
      const fullName = `${firstNames[studentIndex % firstNames.length]} ${lastNames[studentIndex % lastNames.length]}`;

      const student = await prisma.user.upsert({
        where: { nis },
        update: {},
        create: {
          email: `siswa${nis}@smpn5.sch.id`,
          passwordHash: defaultPassword,
          fullName,
          role: Role.STUDENT,
          nis,
          gender: studentIndex % 2 === 0 ? 'L' : 'P',
          mustChangePw: true,
        },
      });

      await prisma.classEnrollment.upsert({
        where: { studentId_classroomId: { studentId: student.id, classroomId: classroom.id } },
        update: {},
        create: { studentId: student.id, classroomId: classroom.id },
      });

      studentIndex += 1;
    }
  }

  // --- Bank soal -----------------------------------------------------------
  const mtk = subjects.find((s) => s.code === 'MTK')!;
  const author = teachers[0]!;

  const questionSeeds = [
    {
      text: 'Hasil dari 15 + 27 adalah ...',
      options: [
        { label: 'A', text: '32', isCorrect: false },
        { label: 'B', text: '42', isCorrect: true },
        { label: 'C', text: '41', isCorrect: false },
        { label: 'D', text: '52', isCorrect: false },
      ],
    },
    {
      text: 'Keliling persegi dengan sisi 8 cm adalah ...',
      options: [
        { label: 'A', text: '16 cm', isCorrect: false },
        { label: 'B', text: '24 cm', isCorrect: false },
        { label: 'C', text: '32 cm', isCorrect: true },
        { label: 'D', text: '64 cm', isCorrect: false },
      ],
    },
    {
      text: 'Bilangan 48 habis dibagi oleh ...',
      options: [
        { label: 'A', text: '5', isCorrect: false },
        { label: 'B', text: '6', isCorrect: true },
        { label: 'C', text: '7', isCorrect: false },
        { label: 'D', text: '9', isCorrect: false },
      ],
    },
    {
      text: 'Nilai dari 7 x 8 adalah ...',
      options: [
        { label: 'A', text: '54', isCorrect: false },
        { label: 'B', text: '56', isCorrect: true },
        { label: 'C', text: '63', isCorrect: false },
        { label: 'D', text: '64', isCorrect: false },
      ],
    },
    {
      text: 'Luas segitiga dengan alas 10 cm dan tinggi 6 cm adalah ...',
      options: [
        { label: 'A', text: '16 cm persegi', isCorrect: false },
        { label: 'B', text: '30 cm persegi', isCorrect: true },
        { label: 'C', text: '60 cm persegi', isCorrect: false },
        { label: 'D', text: '80 cm persegi', isCorrect: false },
      ],
    },
  ];

  const existingCount = await prisma.question.count({ where: { subjectId: mtk.id } });
  if (existingCount === 0) {
    for (const seed of questionSeeds) {
      await prisma.question.create({
        data: {
          subjectId: mtk.id,
          createdById: author.id,
          type: QuestionType.MULTIPLE_CHOICE,
          difficulty: Difficulty.EASY,
          gradeLevel: 7,
          text: seed.text,
          points: 1,
          tags: ['seed'],
          options: {
            create: seed.options.map((option, index) => ({ ...option, orderIndex: index })),
          },
        },
      });
    }
  }

  // --- Quiz contoh ---------------------------------------------------------
  const questions = await prisma.question.findMany({
    where: { subjectId: mtk.id, isActive: true },
    select: { id: true, points: true },
    take: 5,
  });

  const existingQuiz = await prisma.quiz.findFirst({
    where: { title: 'Ulangan Harian Matematika - Bab 1' },
    select: { id: true },
  });

  if (!existingQuiz && questions.length > 0) {
    const start = new Date(Date.now() + 60 * 60 * 1000);
    const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);

    await prisma.quiz.create({
      data: {
        title: 'Ulangan Harian Matematika - Bab 1',
        description: 'Latihan bilangan bulat dan bangun datar',
        subjectId: mtk.id,
        createdById: author.id,
        status: QuizStatus.DRAFT,
        joinCode: joinCode(),
        scheduledStartAt: start,
        scheduledEndAt: end,
        durationMinutes: 45,
        maxViolations: 3,
        shuffleQuestions: true,
        shuffleOptions: true,
        passingScore: 70,
        targets: { create: [{ classroomId: classrooms[0]!.id }] },
        questions: {
          create: questions.map((question, index) => ({
            questionId: question.id,
            orderIndex: index,
            points: question.points,
          })),
        },
      },
    });
  }

  const totals = await prisma.$transaction([
    prisma.user.count({ where: { role: Role.STUDENT } }),
    prisma.user.count({ where: { role: Role.TEACHER } }),
    prisma.classroom.count(),
    prisma.question.count(),
    prisma.quiz.count(),
  ]);

  console.info('Seed selesai:');
  console.info(`  Admin        : ${admin.email} / ${adminPassword}`);
  console.info(`  Guru         : ${teacherSeeds[0]!.email} / Guru#12345 (${totals[1]} akun)`);
  console.info(`  Siswa        : siswa<NIS>@smpn5.sch.id / Siswa#12345 (${totals[0]} akun)`);
  console.info(`  Kelas        : ${totals[2]}`);
  console.info(`  Bank soal    : ${totals[3]}`);
  console.info(`  Quiz         : ${totals[4]}`);
}

main()
  .catch((error) => {
    console.error('Seed gagal:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
