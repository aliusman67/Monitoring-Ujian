/**
 * Seed data pengembangan (skema DBML baru): roles, violation_types, tahun
 * ajaran, kelas, admin/guru/siswa (+ profil siswa/guru), bank soal berbasis
 * question_groups, satu quiz terjadwal dengan snapshot penuh, dan satu quiz
 * completed dengan jawaban + esai tergrading sebagai fixture portal.
 *
 * Aman dijalankan berulang kali — upsert berdasarkan kolom unik, dan entitas
 * tanpa kolom unik dicek dulu dengan findFirst.
 */

import {
  ParticipantStatus,
  PrismaClient,
  QuestionType,
  QuizStatus,
  ViolationsStatus,
} from '@prisma/client';
import bcrypt from 'bcryptjs';
import { VIOLATION_TYPES } from '../src/lib/violation-catalog';

const prisma = new PrismaClient();

const ACADEMIC_YEAR = '2025/2026';

const SUBJECTS = [
  'Pendidikan Agama dan Budi Pekerti',
  'Pendidikan Pancasila',
  'Bahasa Indonesia',
  'Matematika',
  'Ilmu Pengetahuan Alam',
  'Ilmu Pengetahuan Sosial',
  'Bahasa Inggris',
  'Pendidikan Jasmani, Olahraga, dan Kesehatan',
  'Informatika',
  'Seni Budaya',
  'Prakarya',
  'Muatan Lokal',
];

async function main() {
  const adminUsername = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@smpn5.sch.id';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin#12345';
  // Cost 12: samakan dengan kebijakan runtime (src/lib/crypto.ts).
  const adminHash = await bcrypt.hash(adminPassword, 12);
  const teacherPassword = await bcrypt.hash('Guru#12345', 12);
  const studentPassword = await bcrypt.hash('Siswa#12345', 12);

  // --- Roles ---------------------------------------------------------------
  const roles: Record<string, { id: number }> = {};
  for (const name of ['admin', 'guru', 'siswa']) {
    roles[name] = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  // --- Violation types -----------------------------------------------------
  for (const type of VIOLATION_TYPES) {
    await prisma.violationType.upsert({
      where: { code: type.code },
      update: { label: type.label, category: type.category },
      create: type,
    });
  }

  // --- Mata pelajaran (master; tidak ada CRUD di dashboard) ----------------
  const subjectIds: Record<string, number> = {};
  for (const name of SUBJECTS) {
    const subject = await prisma.subject.upsert({ where: { name }, update: {}, create: { name } });
    subjectIds[name] = subject.id;
  }

  // --- Tahun ajaran --------------------------------------------------------
  // Partial unique index `academic_years_single_active` mengizinkan tepat satu
  // baris aktif. Bila DB punya tahun ajaran aktif bernama lain (mis. sisa
  // percobaan manual), upsert di bawah akan membuat dua baris aktif dan mati
  // dengan P2002 — jadi nonaktifkan yang lain dulu, meniru apa yang dilakukan
  // route /api/academic-years/{id}/activate di dalam transaksinya.
  await prisma.academicYear.updateMany({
    where: { name: { not: ACADEMIC_YEAR }, isActive: true },
    data: { isActive: false },
  });
  const year = await prisma.academicYear.upsert({
    where: { name: ACADEMIC_YEAR },
    update: { isActive: true },
    create: { name: ACADEMIC_YEAR, isActive: true },
  });

  // --- Admin ---------------------------------------------------------------
  const admin = await prisma.user.upsert({
    where: { username: adminUsername },
    update: {},
    create: {
      roleId: roles.admin!.id,
      name: 'Administrator Sekolah',
      username: adminUsername,
      email: adminEmail,
      passwordHash: adminHash,
    },
  });

  // --- Kelas ---------------------------------------------------------------
  interface ClassRow {
    id: number;
    academicYearId: number;
    name: string;
    status: 'active' | 'inactive';
    createdAt: Date;
  }
  const classNames = ['7A', '7B', '8A'];
  const classes: ClassRow[] = [];
  for (const name of classNames) {
    classes.push(
      await prisma.class.upsert({
        where: { academicYearId_name: { academicYearId: year.id, name } },
        update: {},
        create: { academicYearId: year.id, name },
      }),
    );
  }

  // --- Guru ----------------------------------------------------------------
  const teacherSeeds = [
    { name: 'Budi Santoso', nip: '198503152010011002', email: 'budi.guru@smpn5.sch.id' },
    { name: 'Siti Rahayu', nip: '199001202012012003', email: 'siti.guru@smpn5.sch.id' },
  ];

  const teachers = [];
  for (const seed of teacherSeeds) {
    const user = await prisma.user.upsert({
      where: { username: seed.nip },
      update: {},
      create: {
        roleId: roles.guru!.id,
        name: seed.name,
        username: seed.nip,
        email: seed.email,
        passwordHash: teacherPassword,
      },
    });
    await prisma.guru.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, nip: seed.nip },
    });
    teachers.push(user);
  }

  // --- Siswa ---------------------------------------------------------------
  const firstNames = ['Andi', 'Bella', 'Citra', 'Dimas', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Indah', 'Joko'];
  const lastNames = ['Pratama', 'Wijaya', 'Lestari', 'Nugroho', 'Safitri'];

  // Rotasi agama untuk demo: fitur quiz ber-agama butuh profil siswa dengan
  // agama beragam agar pemisahan peserta terlihat saat publish.
  const AGAMA_SEED = ['Islam', 'Islam', 'Islam', 'Kristen', 'Katolik', 'Hindu'];

  const studentsByClass: Array<Array<{ userId: number; siswaId: number }>> = [[], [], []];
  let studentIndex = 0;
  for (let c = 0; c < classes.length; c += 1) {
    for (let i = 0; i < 10; i += 1) {
      const nis = `2025${String(1000 + studentIndex).padStart(4, '0')}`;
      const name = `${firstNames[studentIndex % firstNames.length]} ${lastNames[studentIndex % lastNames.length]}`;

      const user = await prisma.user.upsert({
        where: { username: nis },
        update: {},
        create: {
          roleId: roles.siswa!.id,
          name,
          username: nis,
          email: `siswa${nis}@smpn5.sch.id`,
          passwordHash: studentPassword,
          gender: studentIndex % 2 === 0 ? 'L' : 'P',
          mustChangePw: true,
        },
      });
      const siswa = await prisma.siswa.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id, nis },
      });
      await prisma.studentClass.upsert({
        where: { studentId_classId: { studentId: siswa.id, classId: classes[c]!.id } },
        update: {},
        create: { studentId: siswa.id, classId: classes[c]!.id },
      });

      studentsByClass[c]!.push({ userId: user.id, siswaId: siswa.id });
      studentIndex += 1;
    }
  }

  // --- Bank soal -----------------------------------------------------------
  const author = teachers[0]!;
  let group = await prisma.questionGroup.findFirst({ where: { title: 'Matematika' } });
  if (!group) {
    group = await prisma.questionGroup.create({
      data: {
        title: 'Matematika',
        description: 'Bank soal matematika kelas 7 — bilangan bulat dan bangun datar',
        createdBy: author.id,
        subjectId: subjectIds['Matematika'],
      },
    });
  } else if (group.subjectId === null) {
    group = await prisma.questionGroup.update({
      where: { id: group.id },
      data: { subjectId: subjectIds['Matematika'] },
    });
  }

  const mcSeeds = [
    {
      content: 'Hasil dari 15 + 27 adalah ...',
      options: [
        { optionLabel: 'A', optionText: '32', isCorrect: false },
        { optionLabel: 'B', optionText: '42', isCorrect: true },
        { optionLabel: 'C', optionText: '41', isCorrect: false },
        { optionLabel: 'D', optionText: '52', isCorrect: false },
      ],
    },
    {
      content: 'Keliling persegi dengan sisi 8 cm adalah ...',
      options: [
        { optionLabel: 'A', optionText: '16 cm', isCorrect: false },
        { optionLabel: 'B', optionText: '24 cm', isCorrect: false },
        { optionLabel: 'C', optionText: '32 cm', isCorrect: true },
        { optionLabel: 'D', optionText: '64 cm', isCorrect: false },
      ],
    },
    {
      content: 'Bilangan 48 habis dibagi oleh ...',
      options: [
        { optionLabel: 'A', optionText: '5', isCorrect: false },
        { optionLabel: 'B', optionText: '6', isCorrect: true },
        { optionLabel: 'C', optionText: '7', isCorrect: false },
        { optionLabel: 'D', optionText: '9', isCorrect: false },
      ],
    },
    {
      content: 'Nilai dari 7 x 8 adalah ...',
      options: [
        { optionLabel: 'A', optionText: '54', isCorrect: false },
        { optionLabel: 'B', optionText: '56', isCorrect: true },
        { optionLabel: 'C', optionText: '63', isCorrect: false },
        { optionLabel: 'D', optionText: '64', isCorrect: false },
      ],
    },
    {
      content: 'Luas segitiga dengan alas 10 cm dan tinggi 6 cm adalah ...',
      options: [
        { optionLabel: 'A', optionText: '16 cm persegi', isCorrect: false },
        { optionLabel: 'B', optionText: '30 cm persegi', isCorrect: true },
        { optionLabel: 'C', optionText: '60 cm persegi', isCorrect: false },
        { optionLabel: 'D', optionText: '80 cm persegi', isCorrect: false },
      ],
    },
  ];

  const essaySeeds = [
    {
      content: 'Jelaskan langkah-langkah menyelesaikan persamaan 3x + 5 = 20!',
      explanation: 'Kurangi kedua ruas dengan 5 lalu bagi dengan 3, sehingga x = 5.',
    },
    {
      content: 'Sebuah persegi panjang memiliki panjang 12 cm dan lebar 5 cm. Hitunglah luas dan kelilingnya, lalu jelaskan cara perolehannya!',
      explanation: 'Luas = p x l = 60 cm²; Keliling = 2 x (p + l) = 34 cm.',
    },
  ];

  const existingQuestions = await prisma.question.count({ where: { questionGroupId: group.id } });
  if (existingQuestions === 0) {
    for (const seed of mcSeeds) {
      await prisma.question.create({
        data: {
          questionGroupId: group.id,
          type: QuestionType.multiple_choice,
          content: seed.content,
          points: 1,
          options: { create: seed.options },
        },
      });
    }
    for (const seed of essaySeeds) {
      await prisma.question.create({
        data: {
          questionGroupId: group.id,
          type: QuestionType.essay,
          content: seed.content,
          explanation: seed.explanation,
          points: 2,
        },
      });
    }
  }

  const bankQuestions = await prisma.question.findMany({
    where: { questionGroupId: group.id },
    include: { options: { orderBy: { optionLabel: 'asc' } } },
    orderBy: { id: 'asc' },
  });

  // --- Quiz terjadwal (snapshot penuh, peserta invited) ---------------------
  const scheduledTitle = 'Ulangan Harian Matematika - Bab 1';
  let scheduledQuiz = await prisma.quiz.findFirst({ where: { title: scheduledTitle } });
  if (!scheduledQuiz && bankQuestions.length > 0) {
    const start = new Date(Date.now() + 60 * 60 * 1000);
    const end = new Date(start.getTime() + 90 * 60 * 1000);

    scheduledQuiz = await prisma.quiz.create({
      data: {
        createdBy: author.id,
        academicYearId: year.id,
        title: scheduledTitle,
        description: 'Latihan bilangan bulat dan bangun datar',
        scheduledStartAt: start,
        scheduledEndAt: end,
        maxViolations: 3,
        randomizeQuestions: true,
        randomizeAnswers: true,
        passingScore: 70,
        status: QuizStatus.scheduled,
        targets: { create: [{ classId: classes[0]!.id }] },
        participants: {
          create: studentsByClass[0]!.map((s) => ({
            userId: s.userId,
            classId: classes[0]!.id,
            status: ParticipantStatus.invited,
          })),
        },
      },
    });

    // Snapshot soal + opsi (meniru pipeline publish)
    let order = 1;
    for (const q of bankQuestions) {
      await prisma.quizQuestion.create({
        data: {
          quizId: scheduledQuiz.id,
          sourceQuestionId: q.id,
          type: q.type,
          content: q.content,
          points: q.points,
          explanation: q.explanation,
          imageUrl: q.imageUrl,
          questionOrder: order,
          options: {
            create: q.options.map((o) => ({
              optionLabel: o.optionLabel,
              optionText: o.optionText,
              isCorrect: o.isCorrect,
              imageUrl: o.imageUrl,
            })),
          },
        },
      });
      order += 1;
    }
  }

  // --- Quiz completed (fixture hasil + esai tergrading) ---------------------
  const completedTitle = 'Penilaian Tengah Semester Matematika (Selesai)';
  const existingCompleted = await prisma.quiz.findFirst({ where: { title: completedTitle } });
  if (!existingCompleted && bankQuestions.length > 0) {
    const start = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 90 * 60 * 1000);

    const completed = await prisma.quiz.create({
      data: {
        createdBy: author.id,
        academicYearId: year.id,
        title: completedTitle,
        description: 'Fixture riwayat: sudah selesai dan dinilai',
        scheduledStartAt: start,
        scheduledEndAt: end,
        maxViolations: 3,
        randomizeQuestions: false,
        randomizeAnswers: false,
        passingScore: 70,
        status: QuizStatus.completed,
        startedAt: start,
        endedAt: end,
        targets: { create: [{ classId: classes[1]!.id }] },
      },
    });

    const snapshots = [];
    let order = 1;
    for (const q of bankQuestions) {
      const snap = await prisma.quizQuestion.create({
        data: {
          quizId: completed.id,
          sourceQuestionId: q.id,
          type: q.type,
          content: q.content,
          points: q.points,
          explanation: q.explanation,
          questionOrder: order,
          options: {
            create: q.options.map((o) => ({
              optionLabel: o.optionLabel,
              optionText: o.optionText,
              isCorrect: o.isCorrect,
            })),
          },
        },
        include: { options: true },
      });
      snapshots.push(snap);
      order += 1;
    }

    const maxPoints = snapshots.reduce((sum, s) => sum + Number(s.points), 0);
    const roster = studentsByClass[1]!;

    for (let p = 0; p < roster.length; p += 1) {
      // 8 siswa submitted, 2 terakhir absent (tidak ikut)
      const isAbsent = p >= roster.length - 2;
      const participant = await prisma.quizParticipant.create({
        data: {
          quizId: completed.id,
          userId: roster[p]!.userId,
          classId: classes[1]!.id,
          status: isAbsent ? ParticipantStatus.absent : ParticipantStatus.submitted,
          joinedAt: isAbsent ? null : start,
          startedAt: isAbsent ? null : start,
          submittedAt: isAbsent ? null : end,
        },
      });
      if (isAbsent) continue;

      let earned = 0;
      let position = 1;
      for (const snap of snapshots) {
        if (snap.type === QuestionType.multiple_choice) {
          // Pola jawaban deterministik: benar kecuali setiap soal ke-3 per peserta
          const isCorrectAnswer = (position + p) % 3 !== 0;
          const correctOption = snap.options.find((o) => o.isCorrect);
          const wrongOption = snap.options.find((o) => !o.isCorrect);
          const chosen = isCorrectAnswer ? correctOption : wrongOption;
          const awarded = isCorrectAnswer ? Number(snap.points) : 0;
          earned += awarded;
          await prisma.quizAnswer.create({
            data: {
              quizParticipantId: participant.id,
              quizQuestionId: snap.id,
              position,
              optionOrder: snap.options.map((o) => o.id),
              selectedOptionId: chosen?.id,
              isCorrect: isCorrectAnswer,
              pointsAwarded: awarded,
              answeredAt: new Date(start.getTime() + position * 60_000),
            },
          });
        } else {
          // Esai tergrading manual: poin sebagian / penuh bervariasi
          const ratio = ((p + position) % 3) / 2 + 0.5; // 0.5 | 1 | 1.5 -> clamp 1
          const awarded = Math.min(Number(snap.points), Number(snap.points) * Math.min(ratio, 1));
          earned += awarded;
          await prisma.quizAnswer.create({
            data: {
              quizParticipantId: participant.id,
              quizQuestionId: snap.id,
              position,
              answerText: `Jawaban peserta nomor ${p + 1} untuk soal esai ${position}.`,
              isCorrect: awarded === Number(snap.points),
              pointsAwarded: awarded,
              answeredAt: new Date(start.getTime() + position * 60_000),
            },
          });
        }
        position += 1;
      }

      const score = maxPoints > 0 ? Math.round((earned / maxPoints) * 100 * 100) / 100 : 0;
      await prisma.quizParticipant.update({
        where: { id: participant.id },
        data: { score },
      });

      // Contoh pelanggaran untuk beberapa peserta (monitoring fixture)
      if (p % 3 === 0) {
        await prisma.violation.create({
          data: {
            quizId: completed.id,
            quizParticipantId: participant.id,
            typeCode: 'TAB_SWITCH',
            action: ViolationsStatus.warning,
            clientEventId: `seed-${participant.id}-tab-1`,
            occurredAt: new Date(start.getTime() + 10 * 60_000),
            metadata: { severity: 'HIGH', source: 'seed' },
          },
        });
        await prisma.quizParticipant.update({
          where: { id: participant.id },
          data: { violationCount: 1, lastViolationAt: new Date(start.getTime() + 10 * 60_000) },
        });
      }
    }
  }

  const totals = await prisma.$transaction([
    prisma.user.count({ where: { roleId: roles.siswa!.id } }),
    prisma.user.count({ where: { roleId: roles.guru!.id } }),
    prisma.class.count(),
    prisma.question.count(),
    prisma.quiz.count(),
  ]);

  console.info('Seed selesai:');
  console.info(`  Admin        : ${adminUsername} / ${adminPassword} (email ${adminEmail})`);
  console.info(`  Guru         : ${teacherSeeds[0]!.nip} / Guru#12345 (${totals[1]} akun)`);
  console.info(`  Siswa        : <NIS> / Siswa#12345 (${totals[0]} akun, mis. 20251000)`);
  console.info(`  Kelas        : ${totals[2]} (${ACADEMIC_YEAR})`);
  console.info(`  Bank soal    : ${totals[3]}`);
  console.info(`  Quiz         : ${totals[4]} (1 terjadwal + 1 completed)`);
}

main()
  .catch((error) => {
    console.error('Seed gagal:', error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
