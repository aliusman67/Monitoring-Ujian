/**
 * Spesifikasi OpenAPI 3.0 untuk Exam Monitoring API.
 * Disajikan mentah (tanpa selubung { success, data }) di
 *   GET /api/docs/openapi.json
 * dan dirender interaktif oleh Swagger UI di halaman /docs.
 *
 * Sumber kebenaran tetap kode + docs/API.md; dokumen ini dipelihara manual —
 * perbarui di sini bila menambah/mengubah endpoint.
 *
 * Pasca-migrasi skema (DBML): seluruh id integer (kecuali answerId grading =
 * string BigInt), enum lowercase, tanpa joinCode/durasi individual —
 * deadline pengerjaan adalah scheduledEndAt quiz.
 */

const okData = (description: string, schema: Record<string, unknown>, example?: unknown) => ({
  description,
  content: {
    'application/json': {
      schema: { type: 'object', properties: { success: { type: 'boolean', enum: [true] }, data: schema } },
      ...(example === undefined ? {} : { example: { success: true, data: example } }),
    },
  },
});

const paginated = (
  description: string,
  itemSchema: Record<string, unknown>,
  exampleItems?: unknown[],
  meta?: Record<string, unknown>,
) => ({
  description,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          success: { type: 'boolean', enum: [true] },
          data: { type: 'array', items: itemSchema },
          meta: { $ref: '#/components/schemas/PageMeta' },
        },
      },
      ...(exampleItems === undefined
        ? {}
        : {
            example: {
              success: true,
              data: exampleItems,
              meta: meta ?? { page: 1, perPage: 20, total: exampleItems.length, totalPages: 1 },
            },
          }),
    },
  },
});

const created = (description: string, schema: Record<string, unknown>, example?: unknown) => okData(description, schema, example);

/* ------------------------------------------------------------------ *
 * Nilai contoh untuk `example` respons — id & timestamp konsisten
 * lintas endpoint agar output Swagger UI mudah ditelusuri
 * (satu quiz: list → monitor → results → side siswa).
 * ------------------------------------------------------------------ */
const X = {
  adminId: 1,
  guruId: 3,
  siswaId: 15,
  userId: 45,
  tahunAjaranId: 1,
  kelas7A: 2,
  groupId: 1,
  soalId: 7,
  quizId: 12,
  qqId: 40,
  pesertaId: 501,
  opsiA: 101,
  opsiB: 102,
  answerId: '77001',
  now: '2026-10-06T02:30:00.000Z',
  created: '2026-10-01T00:00:00.000Z',
  start: '2026-10-06T03:00:00.000Z',
  end: '2026-10-06T06:00:00.000Z',
};

const xUser = (over: Record<string, unknown> = {}) => ({
  id: X.userId,
  username: '20251010',
  name: 'Andi Pratama',
  email: 'siswa20251010@smpn5.sch.id',
  phone: null,
  gender: 'L',
  avatarUrl: null,
  status: 'active',
  createdAt: X.created,
  role: 'siswa',
  nis: '20251010',
  nip: null,
  classes: [{ id: X.kelas7A, name: '7A' }],
  ...over,
});

const xTeacher = (over: Record<string, unknown> = {}) =>
  xUser({
    id: X.guruId,
    username: '198503152010011002',
    name: 'Budi Santoso',
    email: 'budi.guru@smpn5.sch.id',
    role: 'guru',
    nis: null,
    nip: '198503152010011002',
    classes: [],
    ...over,
  });

const xClass = (over: Record<string, unknown> = {}) => ({
  id: X.kelas7A,
  name: '7A',
  status: 'active',
  academicYear: { id: X.tahunAjaranId, name: '2025/2026' },
  studentCount: 30,
  ...over,
});

const xQuestionBrief = (over: Record<string, unknown> = {}) => ({
  id: X.soalId,
  content: 'Hasil dari 15 + 27 adalah ...',
  type: 'multiple_choice',
  points: 1,
  createdAt: X.created,
  group: { id: X.groupId, title: 'Matematika Bab 1 — Bilangan' },
  optionCount: 2,
  ...over,
});

const xViolationTotals = [
  { code: 'TAB_SWITCH', label: 'Pindah tab', category: 'FOCUS', count: 2 },
];

const xViolationCats = [
  {
    category: 'FOCUS',
    label: 'Fokus halaman & aplikasi',
    count: 2,
    items: [{ typeCode: 'TAB_SWITCH', label: 'Pindah tab', count: 2 }],
  },
];

const xTokens = (over: Record<string, unknown> = {}) => ({
  tokenType: 'Bearer',
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0NSIsImlhdCI6MTc1OTY3MjYwMH0.demo',
  refreshToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJqdGkiOiI5LjVkOGYyYzFhIn0.demo',
  expiresIn: 1800,
  refreshExpiresAt: '2026-11-05T02:30:00.000Z',
  ...over,
});

const xAuthUser = (over: Record<string, unknown> = {}) => ({
  id: X.adminId,
  username: 'admin',
  name: 'Administrator Sekolah',
  email: 'admin@smpn5.sch.id',
  role: 'admin',
  avatarUrl: null,
  mustChangePassword: false,
  ...over,
});

const error = (...codes: string[]) => ({
  description: `Gagal — salah satu dari: ${codes.join(', ')}`,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiError' },
      example: {
        success: false,
        error: { code: codes[0], message: '…', details: {} },
      },
    },
  },
});

const paginationParams = [
  { $ref: '#/components/parameters/page' },
  { $ref: '#/components/parameters/perPage' },
  { $ref: '#/components/parameters/search' },
  { $ref: '#/components/parameters/sortBy' },
  { $ref: '#/components/parameters/sortDir' },
];

const idPath = (description = 'ID integer resource') => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'integer', minimum: 1 },
});

const participantPath = {
  name: 'participantId',
  in: 'path',
  required: true,
  description: 'ID integer baris quiz_participants milik siswa yang bersangkutan',
  schema: { type: 'integer', minimum: 1 },
};

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Exam Monitoring API',
    version: '0.2.0',
    description: `Backend aplikasi web & mobile monitoring ujian sekolah (Next.js 15 App Router, Prisma, PostgreSQL 16).

## Jalur autentikasi
1. **Cookie session (web)** — POST \`/api/auth/login\` \`{ identifier, password }\` menyetel cookie httpOnly; request non-GET wajib mengirim header \`x-csrf-token\` (nilai dari respons login / cookie \`exam_csrf\`).
2. **JWT Bearer (mobile/API)** — POST \`/api/auth/token\` → akses 30 menit, refresh 30 hari dengan rotasi + deteksi reuse.

\`identifier\` menerima username ATAU NIP guru (username siswa = NIS). Login via email belum dibutuhkan dan tidak diterima.

Di Swagger UI gunakan tombol **Authorize** dengan access token (skema \`bearerAuth\`). Catatan: request via UI ini tidak membawa CSRF header — jalur cookie untuk 'Try it out' terbatas pada GET; pakai curl untuk jalur web.

## Konvensi skema (pasca-migrasi DBML)
- **ID integer** di path/body/query/response. Pengecualian: \`answerId\` grading = string (BigInt). Id non-angka pada path → \`404 NOT_FOUND\`.
- **Enum lowercase**: role \`admin|guru|siswa\`; quiz \`draft|scheduled|ongoing|completed|cancelled\`; peserta \`invited|joined|in_progress|submitted|timed_out|kicked|terminated|absent\`; soal \`multiple_choice|essay\` — tipe \`essay\` hanya untuk data lama, pembuatan/impor soal baru wajib \`multiple_choice\` (essay ⇒ 422). Kode jenis pelanggaran tetap string UPPERCASE (data tabel \`violation_types\`).
- Tidak ada join code — peserta dimaterialisasi saat publish; tanpa durasi individual — deadline = \`scheduledEndAt\` quiz.

## Tanda tangan request (HMAC)
Mekanisme \`x-signature\`, \`x-signature-timestamp\`, \`x-signature-nonce\` (+ opsional \`x-signature-key-id\`) tersedia via env \`SIGNATURE_ENFORCE\` (off|warn|jwt|all); pada implementasi saat ini belum ada route yang menegakkannya. Spec kanonik 'v1' & helper klien: lihat docs/API.md.

## Bentuk respons
Sukses: \`{ "success": true, "data": … , "meta"?: … }\` · Gagal: \`{ "success": false, "error": { "code", "message", "details"? } }\``,
  },
  servers: [{ url: '/', description: 'http://localhost:3000' }],
  tags: [
    { name: 'Auth', description: 'Login dua jalur, refresh rotasi, password' },
    { name: 'Dashboard', description: 'Ringkasan beranda sesuai role' },
    { name: 'Users', description: 'Manajemen pengguna (admin)' },
    { name: 'Master', description: 'Tahun ajaran & kelas' },
    { name: 'Questions', description: 'Kelompok + bank soal, import/template' },
    { name: 'Quizzes', description: 'Pengelolaan quiz: CRUD, publish, lifecycle' },
    { name: 'Monitoring', description: 'Live monitoring guru (JSON + SSE)' },
    { name: 'Grading', description: 'Penilaian esai oleh guru' },
    { name: 'Results', description: 'Hasil, statistik, export' },
    { name: 'Student', description: 'Sisi peserta: join, start, soal, jawaban, pelanggaran, submit, hasil' },
    { name: 'Uploads', description: 'Unggahan gambar soal ke disk (multipart) + penyajiannya' },
    { name: 'Utility', description: 'Health check & docs' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token dari /api/auth/token' },
      cookieSession: { type: 'apiKey', in: 'cookie', name: 'exam_session', description: 'Jalur web; tambah header x-csrf-token pada request non-GET' },
    },
    parameters: {
      page: { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 10000, default: 1 } },
      perPage: { name: 'perPage', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
      search: { name: 'search', in: 'query', description: 'Pencocokan parsial (case-insensitive) pada field yang relevan', schema: { type: 'string', maxLength: 120 } },
      sortBy: { name: 'sortBy', in: 'query', description: 'Nama kolom — divalidasi allowlist per endpoint', schema: { type: 'string', maxLength: 40 } },
      sortDir: { name: 'sortDir', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
    },
    schemas: {
      PageMeta: {
        type: 'object',
        properties: {
          page: { type: 'integer' },
          perPage: { type: 'integer' },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
      ApiError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', enum: [false] },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', enum: ['VALIDATION_ERROR', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'UNPROCESSABLE', 'RATE_LIMITED', 'SIGNATURE_INVALID', 'PAYLOAD_TOO_LARGE', 'SESSION_ACTIVE', 'INTERNAL_ERROR'] },
              message: { type: 'string' },
              details: { type: 'object', additionalProperties: true },
            },
          },
        },
      },
      Role: { type: 'string', enum: ['admin', 'guru', 'siswa'] },
      UserStatus: { type: 'string', enum: ['active', 'inactive'] },
      AuthUser: {
        type: 'object',
        description: 'Ringkasan identitas pada respons login/token/refresh.',
        properties: {
          id: { type: 'integer' },
          username: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', nullable: true },
          role: { $ref: '#/components/schemas/Role' },
          avatarUrl: { type: 'string', nullable: true },
          mustChangePassword: { type: 'boolean' },
        },
      },
      QuizRingkas: {
        type: 'object',
        description: 'Kartu quiz ringkas (dashboard).',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          status: { $ref: '#/components/schemas/QuizStatus' },
          scheduledStartAt: { type: 'string', format: 'date-time' },
          scheduledEndAt: { type: 'string', format: 'date-time' },
          participantCount: { type: 'integer' },
        },
      },
      User: {
        type: 'object',
        description: 'DTO pengguna — passwordHash tidak pernah keluar.',
        properties: {
          id: { type: 'integer' },
          username: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', nullable: true },
          phone: { type: 'string', nullable: true },
          gender: { type: 'string', nullable: true, enum: ['L', 'P', null] },
          avatarUrl: { type: 'string', nullable: true },
          status: { $ref: '#/components/schemas/UserStatus' },
          createdAt: { type: 'string', format: 'date-time' },
          role: { $ref: '#/components/schemas/Role' },
          nis: { type: 'string', nullable: true },
          nip: { type: 'string', nullable: true },
          classes: { type: 'array', items: { $ref: '#/components/schemas/ClassBrief' } },
        },
      },
      ClassBrief: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
        },
      },
      Tokens: {
        type: 'object',
        properties: {
          tokenType: { type: 'string', enum: ['Bearer'] },
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
          expiresIn: { type: 'integer', description: 'Detik; umur access token (default 1800)' },
          refreshExpiresAt: { type: 'string', format: 'date-time' },
        },
      },
      AcademicYear: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string', example: '2025/2026' },
          isActive: { type: 'boolean' },
          classCount: { type: 'integer' },
        },
      },
      Class: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          status: { $ref: '#/components/schemas/UserStatus' },
          academicYear: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
          studentCount: { type: 'integer' },
        },
      },
      QuestionGroup: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          title: { type: 'string' },
          description: { type: 'string', nullable: true },
          status: { type: 'string', enum: ['active', 'archived'] },
          createdAt: { type: 'string', format: 'date-time' },
          creator: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
          questionCount: { type: 'integer' },
          subjectId: { type: 'integer', nullable: true },
          subject: { type: 'object', nullable: true, description: 'Mata pelajaran (null bila belum diset)', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
        },
      },
      QuestionType: { type: 'string', enum: ['multiple_choice', 'essay'] },
      QuestionListItem: {
        type: 'object',
        description: 'Ringkasan bank soal — TANPA opsi/kunci di list.',
        properties: {
          id: { type: 'integer' },
          content: { type: 'string' },
          type: { $ref: '#/components/schemas/QuestionType' },
          points: { type: 'number' },
          createdAt: { type: 'string', format: 'date-time' },
          group: { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' } } },
          optionCount: { type: 'integer' },
        },
      },
      QuestionOptionInput: {
        type: 'object',
        required: ['optionLabel', 'optionText'],
        properties: {
          optionLabel: { type: 'string', maxLength: 10, description: 'A/B/C/D/E — diupper-case server, wajib unik' },
          optionText: { type: 'string' },
          isCorrect: { type: 'boolean', default: false },
        },
      },
      QuizStatus: { type: 'string', enum: ['draft', 'scheduled', 'ongoing', 'completed', 'cancelled'] },
      ParticipantStatus: {
        type: 'string',
        enum: ['invited', 'joined', 'in_progress', 'submitted', 'timed_out', 'kicked', 'terminated', 'absent'],
        description: 'Mesin status: invited →(join)→ joined →(start)→ in_progress → submitted|timed_out|kicked|terminated; absent ditetapkan server saat quiz berakhir tanpa pernah join.',
      },
      ViolationCategoryGroup: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['FOCUS', 'NAVIGATION', 'INPUT', 'CAMERA', 'OTHER'] },
          label: { type: 'string' },
          count: { type: 'integer' },
          items: { type: 'array', items: { type: 'object', properties: { typeCode: { type: 'string' }, label: { type: 'string' }, count: { type: 'integer' } } } },
        },
      },
      QuizTarget: {
        type: 'object',
        description: 'Tepat satu dari classId / studentId (id tabel siswa).',
        properties: {
          classId: { type: 'integer', nullable: true },
          studentId: { type: 'integer', nullable: true },
        },
      },
      QuizQuestionPick: {
        type: 'object',
        required: ['sourceQuestionId'],
        properties: {
          sourceQuestionId: { type: 'integer', description: 'id tabel questions (bank soal)' },
          points: { type: 'number', minimum: 0.25, maximum: 1000, description: 'Override bobot soal; kosong = pakai default bank' },
        },
      },
      CreateQuizBody: {
        type: 'object',
        required: ['title', 'scheduledStartAt', 'scheduledEndAt', 'targets', 'questions'],
        properties: {
          title: { type: 'string', minLength: 3, maxLength: 200 },
          description: { type: 'string', nullable: true, maxLength: 2000 },
          scheduledStartAt: { type: 'string', format: 'date-time', description: 'ISO string atau epoch ms' },
          scheduledEndAt: { type: 'string', format: 'date-time', description: 'Deadline pengerjaan — harus > scheduledStartAt' },
          maxViolations: { type: 'integer', minimum: 0, maximum: 100, default: 3, description: '0 = auto-terminate dimatikan' },
          randomizeQuestions: { type: 'boolean', default: false },
          randomizeAnswers: { type: 'boolean', default: false },
          passingScore: { type: 'integer', minimum: 0, maximum: 100, default: 70 },
          showResultToStudent: { type: 'boolean', default: true },
          agama: { type: 'string', nullable: true, enum: ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Khonghucu', 'Kepercayaan'], description: 'Bila diisi, peserta difilter saat publish ke siswa beragama tsb (siswa tanpa agama tidak diikutkan); null = semua agama' },
          targets: { type: 'array', minItems: 1, maxItems: 100, items: { $ref: '#/components/schemas/QuizTarget' } },
          questions: { type: 'array', minItems: 1, maxItems: 200, items: { $ref: '#/components/schemas/QuizQuestionPick' } },
        },
      },
      CreateQuestionBody: {
        type: 'object',
        required: ['questionGroupId', 'type', 'content'],
        properties: {
          questionGroupId: { type: 'integer' },
          type: { $ref: '#/components/schemas/QuestionType' },
          content: { type: 'string', minLength: 3 },
          points: { type: 'number', minimum: 0.25, maximum: 1000, default: 1 },
          explanation: { type: 'string', maxLength: 5000, nullable: true },
          imageUrl: { type: 'string', maxLength: 500, nullable: true, description: 'URL hasil POST /api/uploads/question-image (/api/uploads/questions/<token>.<ext>) ATAU URL http(s) eksternal. Data URL base64 ditolak — unggah filenya, jangan tempel base64.' },
          options: {
            type: 'array',
            maxItems: 10,
            description: 'multiple_choice: ≥2 opsi, label unik, tepat satu isCorrect; essay: tanpa opsi — DITUTUP untuk pembuatan baru (POST essay ⇒ 422; PUT tidak bisa konversi MC → essay, esai lama tetap)',
            items: { $ref: '#/components/schemas/QuestionOptionInput' },
          },
        },
      },
      StudentAnswerItem: {
        type: 'object',
        required: ['quizQuestionId'],
        properties: {
          quizQuestionId: { type: 'integer', description: 'id snapshot quiz_questions dari payload GET questions' },
          selectedOptionId: { type: 'integer', nullable: true, description: 'Jawaban multiple_choice' },
          answerText: { type: 'string', maxLength: 20000, nullable: true, description: 'Jawaban essay' },
        },
      },
      ViolationEventItem: {
        type: 'object',
        required: ['typeCode'],
        properties: {
          typeCode: { type: 'string', maxLength: 50, description: "Kode dari tabel violation_types, mis. TAB_SWITCH, APP_BACKGROUND" },
          clientEventId: { type: 'string', maxLength: 100, description: 'Idempotensi per peserta — duplikat diabaikan (recorded tidak bertambah)' },
          occurredAt: { type: 'string', format: 'date-time', description: 'Jam klien; dipangkas ke jendela sesi, di luar itu pakai jam server' },
          durationMs: { type: 'integer', minimum: 0, maximum: 86400000, description: 'Dilipat ke metadata oleh server' },
          screenshotUrl: { type: 'string', format: 'uri', maxLength: 500, description: 'Dilipat ke metadata oleh server' },
          metadata: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] }, description: 'Maksimal 20 kunci / 2 KB' },
        },
      },
    },
    responses: { unauthorized: error('UNAUTHORIZED'), forbidden: error('FORBIDDEN'), notFound: error('NOT_FOUND'), validation: error('VALIDATION_ERROR', 'UNPROCESSABLE') },
  },

  paths: {
    '/api/health': {
      get: {
        tags: ['Utility'],
        summary: 'Liveness API, database, dan backend cache',
        security: [],
        responses: {
          200: okData('Status layanan', {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['healthy', 'degraded'] },
              database: { type: 'string', enum: ['up', 'down'] },
              cache: { type: 'string', enum: ['redis', 'memory'] },
              cacheConfigured: { type: 'boolean' },
              latencyMs: { type: 'integer' },
              timestamp: { type: 'string', format: 'date-time' },
            },
          }, {
            status: 'healthy',
            database: 'up',
            cache: 'memory',
            cacheConfigured: false,
            latencyMs: 18,
            timestamp: X.now,
          }),
        },
      },
    },

    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login jalur web (cookie session + CSRF)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['identifier', 'password'], properties: { identifier: { type: 'string', maxLength: 255, description: 'Username ATAU NIP (email belum diterima)' }, password: { type: 'string' } } }, example: { identifier: 'admin', password: 'Admin#12345' } } } },
        responses: {
          200: okData('Session dibuat; cookie exam_session + exam_csrf diset. Kirim csrfToken balik lewat header x-csrf-token pada request non-GET.', {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/AuthUser' },
              csrfToken: { type: 'string' },
              expiresAt: { type: 'string', format: 'date-time' },
            },
          }, {
            user: xAuthUser(),
            csrfToken: '3f9c2a7e8b1d4f60a5c7e9d1b3f5a7c9',
            expiresAt: X.end,
          }),
          401: error('UNAUTHORIZED'),
          403: error('FORBIDDEN', 'akun dinonaktifkan'),
          429: error('RATE_LIMITED', '20/IP & 8/identifier per 5 menit'),
          409: error('SESSION_ACTIVE', 'siswa: akun aktif di perangkat lain (details.retryAfterSeconds, details.device, details.lastActiveAt)'),
        },
      },
    },
    '/api/auth/token': {
      post: {
        tags: ['Auth'],
        summary: 'Login jalur mobile/API (access + refresh token)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['identifier', 'password'], properties: { identifier: { type: 'string', description: 'Username ATAU NIP (email belum diterima)' }, password: { type: 'string' }, deviceId: { type: 'string', maxLength: 255 } } }, example: { identifier: '20251010', password: 'Siswa#12345', deviceId: 'android-123' } } } },
        responses: {
          200: okData('Pakai accessToken sebagai Authorization: Bearer; tukar refreshToken di /api/auth/refresh.', {
            type: 'object',
            properties: { user: { $ref: '#/components/schemas/AuthUser' }, tokens: { $ref: '#/components/schemas/Tokens' } },
          }, {
            user: xAuthUser({ id: X.userId, username: '20251010', name: 'Andi Pratama', email: 'siswa20251010@smpn5.sch.id', role: 'siswa', mustChangePassword: true }),
            tokens: xTokens(),
          }),
          401: error('UNAUTHORIZED'),
          403: error('FORBIDDEN', 'akun dinonaktifkan'),
          429: error('RATE_LIMITED'),
          409: error('SESSION_ACTIVE', 'siswa: akun aktif di perangkat lain (details.retryAfterSeconds, details.device, details.lastActiveAt)'),
        },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotasi refresh token (deteksi reuse mencabut semua token user)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } } } } },
        responses: {
          200: okData('Pasangan token baru; baris auth_sessions lama dicabut & ditandai replaced_by_id.', { type: 'object', properties: { tokens: { $ref: '#/components/schemas/Tokens' } } }, {
            tokens: xTokens(),
          }),
          401: error('UNAUTHORIZED', 'token tidak valid / reuse terdeteksi'),
          403: error('FORBIDDEN'),
          429: error('RATE_LIMITED', '30/IP & 20/user per 5 menit'),
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Keluar — cabut session (web) dan/atau refresh token (mobile)',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { refreshToken: { type: 'string' }, allDevices: { type: 'boolean', default: false } } } } } },
        responses: { 200: okData('Berhasil keluar', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Berhasil keluar' }) },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Profil pengguna aktif (kedua jalur)',
        responses: { 200: okData('Profil + nis/nip + kelas siswa + strategi auth', {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            username: { type: 'string' },
            name: { type: 'string' },
            email: { type: 'string', nullable: true },
            phone: { type: 'string', nullable: true },
            gender: { type: 'string', nullable: true },
            avatarUrl: { type: 'string', nullable: true },
            status: { $ref: '#/components/schemas/UserStatus' },
            createdAt: { type: 'string', format: 'date-time' },
            lastLoginAt: { type: 'string', format: 'date-time', nullable: true },
            role: { $ref: '#/components/schemas/Role' },
            mustChangePassword: { type: 'boolean' },
            nis: { type: 'string', nullable: true },
            nip: { type: 'string', nullable: true },
            classes: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, status: { $ref: '#/components/schemas/UserStatus' } } } },
            agama: { type: 'string', nullable: true, description: 'Hanya untuk siswa ybs; null untuk role lain / belum diisi' },
            academicYear: { type: 'object', nullable: true, description: 'Tahun ajaran aktif — hanya untuk siswa; null untuk role lain', properties: { id: { type: 'integer' }, name: { type: 'string' } } },
            authStrategy: { type: 'string', enum: ['jwt', 'session'] },
          },
        }, {
          id: X.userId, username: '20251010', name: 'Andi Pratama',
          email: 'siswa20251010@smpn5.sch.id', phone: null, gender: 'L', avatarUrl: null,
          status: 'active', createdAt: X.created, lastLoginAt: X.now,
          role: 'siswa', mustChangePassword: true, nis: '20251010', nip: null,
          classes: [{ id: X.kelas7A, name: '7A', status: 'active' }],
          agama: 'Islam',
          academicYear: { id: 1, name: '2025/2026' },
          authStrategy: 'jwt',
        }), 401: error('UNAUTHORIZED') },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Minta tautan reset (respons selalu generik — anti enumerasi)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['identifier'], properties: { identifier: { type: 'string', description: 'Username ATAU NIP (email belum diterima)' } } } } } },
        responses: { 200: okData('Pesan generik', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Jika akun terdaftar, tautan reset password telah dikirim' }), 429: error('RATE_LIMITED', '10/IP & 3/identifier per 15 menit') },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Pakai token reset — cabut semua session & refresh token user',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['token', 'newPassword'], properties: { token: { type: 'string' }, newPassword: { type: 'string', minLength: 8, maxLength: 72, description: 'wajib memuat huruf + angka' } } } } } },
        responses: { 200: okData('Password diperbarui', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Password berhasil diperbarui. Silakan login kembali' }), 422: error('UNPROCESSABLE', 'token tidak valid/kedaluwarsa/terpakai'), 429: error('RATE_LIMITED') },
      },
    },
    '/api/auth/change-password': {
      post: {
        tags: ['Auth'],
        summary: 'Ganti password sendiri (session lain & refresh token dicabut)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } } } } } },
        responses: { 200: okData('Berhasil', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Password berhasil diubah' }), 422: error('UNPROCESSABLE', 'password lama salah / sama dengan lama') },
      },
    },

    '/api/dashboard/overview': {
      get: {
        tags: ['Dashboard'],
        summary: 'Beranda: kartu ringkasan + quiz ongoing/upcoming (bentuk ikut role)',
        responses: {
          200: okData('admin: agregat sekolah · guru: hanya milik sendiri · siswa: partisipasi sendiri', {
            type: 'object',
            properties: {
              role: { $ref: '#/components/schemas/Role' },
              cards: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, label: { type: 'string' }, value: { type: 'number', description: 'Integer kecuali kartu rata-rata nilai siswa' } } } },
              ongoing: { type: 'array', items: { $ref: '#/components/schemas/QuizRingkas' } },
              upcoming: { type: 'array', items: { $ref: '#/components/schemas/QuizRingkas' }, description: 'Kosong untuk role siswa' },
            },
          }, {
            role: 'admin',
            cards: [
              { key: 'students', label: 'Siswa aktif', value: 320 },
              { key: 'teachers', label: 'Guru aktif', value: 14 },
              { key: 'classes', label: 'Kelas aktif', value: 12 },
              { key: 'questions', label: 'Bank soal', value: 240 },
              { key: 'ongoing', label: 'Ujian berlangsung', value: 1 },
            ],
            ongoing: [{ id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'ongoing', scheduledStartAt: X.start, scheduledEndAt: X.end, participantCount: 30 }],
            upcoming: [],
          }),
          401: error('UNAUTHORIZED'),
        },
      },
    },

    '/api/users': {
      get: {
        tags: ['Users'],
        summary: 'Daftar pengguna (ADMIN)',
        parameters: [...paginationParams, { name: 'role', in: 'query', schema: { $ref: '#/components/schemas/Role' } }, { name: 'classId', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/UserStatus' } }],
        responses: { 200: paginated('Daftar terpilah', { $ref: '#/components/schemas/User' }, [
          xUser(),
          xTeacher(),
        ], { page: 1, perPage: 20, total: 33, totalPages: 2 }) },
      },
      post: {
        tags: ['Users'],
        summary: 'Buat pengguna (ADMIN) — siswa wajib nis (+classId opsional), guru/admin wajib nip; username default = nis/nip; password wajib',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['role', 'name', 'password'], properties: { role: { $ref: '#/components/schemas/Role' }, name: { type: 'string', minLength: 3, maxLength: 150 }, username: { type: 'string', minLength: 3, maxLength: 100 }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8, maxLength: 72 }, nis: { type: 'string', minLength: 3, maxLength: 50 }, nip: { type: 'string', minLength: 3, maxLength: 50 }, classId: { type: 'integer', description: 'Hanya untuk role siswa' }, agama: { type: 'string', nullable: true, enum: ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Khonghucu', 'Kepercayaan'], description: 'Hanya siswa; data sensitif' }, phone: { type: 'string', nullable: true }, gender: { type: 'string', enum: ['L', 'P'], nullable: true }, avatarUrl: { type: 'string', nullable: true } } }, example: { role: 'siswa', name: 'Andi Pratama', nis: '20251234', password: 'Siswa#12345', classId: 3 } } } },
        responses: { 201: created('Terkirim', { $ref: '#/components/schemas/User' }, xUser({ nis: '20251234', username: '20251234', classes: [{ id: X.kelas7A, name: '7A' }] })), 409: error('CONFLICT', 'username/email/nis/nip sudah terpakai'), 422: error('VALIDATION_ERROR', 'nis/nip tidak sesuai role; classId bukan untuk siswa') },
      },
    },
    '/api/users/{id}/temporary-password': {
      post: {
        tags: ['Users'],
        summary:
          'ADMIN — terbitkan password sementara (plaintext dikirim SATU kali di respons ini; hash bcrypt membuat password lama tidak dapat dilihat siapa pun). Set mustChangePw, cabut semua sesi, audit user.temporary_password, rate limit 5/15 menit',
        parameters: [idPath()],
        responses: {
          200: okData('Terbit', {
            type: 'object',
            properties: {
              userId: { type: 'integer' },
              name: { type: 'string' },
              temporaryPassword: { type: 'string', description: 'Hanya muncul sekali; tidak bisa diminta ulang' },
              mustChangeOnLogin: { type: 'boolean' },
              message: { type: 'string' },
            },
          }, { userId: X.userId, name: 'Andi Pratama', temporaryPassword: 'Kp7WmQz4Tn2X', mustChangeOnLogin: true, message: 'Sampaikan password ini lewat jalur pribadi …' }),
          422: error('UNPROCESSABLE', 'akun sendiri / akun nonaktif'),
        },
      },
    },
    '/api/users/{id}/reset-session': {
      post: {
        tags: ['Auth'],
        summary: 'Reset seluruh sesi login SISWA (GURU/ADMIN) — aturan satu sesi aktif; token & refresh sesi itu langsung ditolak (401 reason=reset) tanpa memicu deteksi reuse',
        parameters: [idPath('ID user siswa')],
        responses: {
          200: okData('Direset', { type: 'object', properties: { message: { type: 'string' }, revokedSessions: { type: 'integer' } } }, { message: 'Sesi login siswa telah direset', revokedSessions: 2 }),
          403: error('FORBIDDEN', 'bukan guru/admin'),
          404: error('NOT_FOUND'),
          422: error('UNPROCESSABLE', 'target bukan siswa'),
        },
      },
    },
    '/api/users/{id}': {
      get: { tags: ['Users'], summary: 'Detail pengguna (ADMIN) — + mustChangePw, lastLoginAt, deactivatedAt', parameters: [idPath()], responses: { 200: okData('Detail', { $ref: '#/components/schemas/User' }, xUser()), 404: error('NOT_FOUND') } },
      patch: {
        tags: ['Users'],
        summary: 'Ubah pengguna (ADMIN) — status inactive ⇒ cabut semua akses; classId = re-enroll; tidak bisa menonaktifkan diri sendiri',
        parameters: [idPath()],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, username: { type: 'string' }, email: { type: 'string', nullable: true }, phone: { type: 'string', nullable: true }, gender: { type: 'string', enum: ['L', 'P'], nullable: true }, avatarUrl: { type: 'string', nullable: true }, nis: { type: 'string', nullable: true }, nip: { type: 'string', nullable: true }, classId: { type: 'integer', nullable: true }, agama: { type: 'string', nullable: true, enum: ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Khonghucu', 'Kepercayaan'], description: 'Hanya siswa; null = kosongkan' }, status: { $ref: '#/components/schemas/UserStatus' }, password: { type: 'string', minLength: 8 } } } } } },
        responses: { 200: okData('Tersimpan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Pengguna diperbarui' }), 403: error('FORBIDDEN'), 404: error('NOT_FOUND'), 422: error('VALIDATION_ERROR', 'tidak dapat menonaktifkan akun sendiri') },
      },
      delete: { tags: ['Users'], summary: 'Nonaktifkan pengguna (ADMIN) — soft delete + cabut semua akses → 204; `?hard=true` hapus baris hanya bila tanpa riwayat ujian (409 bila ada)', parameters: [idPath()], responses: { 204: { description: 'Selesai' }, 409: error('CONFLICT', 'punya riwayat — gunakan soft delete'), 422: error('UNPROCESSABLE', 'tidak dapat menghapus diri sendiri') } },
    },
    '/api/users/import': {
      post: {
        tags: ['Users'],
        summary: 'Import massal (ADMIN, multipart) — file ≤5MB & ≤5.000 baris; defaultPassword lewat FIELD body (wajib), bukan URL',
        parameters: [{ name: 'role', in: 'query', required: true, schema: { $ref: '#/components/schemas/Role' } }, { name: 'upsert', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'false' } }],
        requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file', 'defaultPassword'], properties: { file: { type: 'string', format: 'binary', description: 'CSV/XLSX — kolom wajib: nis|nip + nama; opsional: email, jenis_kelamin, kelas, agama (siswa; nilai tak dikenal ⇒ baris dilewati)' }, defaultPassword: { type: 'string', description: 'divalidasi kebijakan password' } } } } } },
        responses: {
          200: okData('Rincian per baris; kolom sensitif pada baris gagal diraedaksi; errors ≤200 entri', { type: 'object', properties: { jobId: { type: 'integer' }, totalRows: { type: 'integer' }, successRows: { type: 'integer' }, failedRows: { type: 'integer' }, errors: { type: 'array', maxItems: 200, items: { type: 'object', properties: { row: { type: 'integer' }, message: { type: 'string' }, data: { type: 'object', additionalProperties: true } } } } } }, {
            jobId: 7,
            totalRows: 35,
            successRows: 34,
            failedRows: 1,
            errors: [{ row: 12, message: 'Kelas "9Z" tidak ditemukan pada tahun ajaran aktif', data: { nama: 'Citra Lestari', nis: '20251002' } }],
          }),
        },
      },
    },
    '/api/users/template': {
      get: { tags: ['Users'], summary: 'Unduh template import (ADMIN)', parameters: [{ name: 'role', in: 'query', schema: { $ref: '#/components/schemas/Role' } }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } }], responses: { 200: { description: 'Berkas biner (Content-Disposition: attachment)' } } },
    },

    '/api/academic-years': {
      get: { tags: ['Master'], summary: 'Daftar tahun ajaran + jumlah kelas (ADMIN)', responses: { 200: okData('Daftar', { type: 'array', items: { $ref: '#/components/schemas/AcademicYear' } }, [{ id: X.tahunAjaranId, name: '2025/2026', isActive: true, classCount: 12 }]) } },
      post: { tags: ['Master'], summary: 'Buat tahun ajaran (ADMIN) — lahir nonaktif; name wajib format YYYY/YYYY', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string', example: '2026/2027' } } } } } }, responses: { 201: created('Terkirim', { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, isActive: { type: 'boolean' } } }, { id: 2, name: '2026/2027', isActive: false }), 409: error('CONFLICT', 'name duplikat') } },
    },
    '/api/academic-years/{id}/activate': {
      patch: { tags: ['Master'], summary: 'Aktifkan satu tahun ajaran — yang lain otomatis nonaktif (invariant partial unique index) (ADMIN)', parameters: [idPath('ID tahun ajaran')], responses: { 200: okData('Berhasil', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Tahun ajaran diaktifkan' }) } },
    },

    '/api/classes': {
      get: { tags: ['Master'], summary: 'Daftar kelas (GURU/ADMIN — guru butuh untuk target quiz) + tahun ajaran + jumlah siswa', parameters: [...paginationParams, { name: 'academicYearId', in: 'query', schema: { type: 'integer' } }, { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/UserStatus' } }], responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/Class' }, [
        xClass(),
        xClass({ id: 3, name: '7B' }),
      ], { page: 1, perPage: 20, total: 3, totalPages: 1 }) } },
      post: { tags: ['Master'], summary: 'Buat satu kelas { name, academicYearId } atau batch { classes: [...] } ≤200 (ADMIN)', requestBody: { required: true, content: { 'application/json': { schema: { oneOf: [ { type: 'object', required: ['name', 'academicYearId'], properties: { name: { type: 'string', maxLength: 100 }, academicYearId: { type: 'integer' } }, title: 'Satu kelas' }, { type: 'object', required: ['classes'], properties: { classes: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'object', required: ['name', 'academicYearId'], properties: { name: { type: 'string' }, academicYearId: { type: 'integer' } } } } }, title: 'Batch' } ] }, example: { name: '8A', academicYearId: 1 } } } }, responses: { 201: created('Terkirim', { type: 'object' }, { id: 4, name: '8A', academicYear: { id: X.tahunAjaranId, name: '2025/2026' } }), 409: error('CONFLICT', 'name duplikat dalam tahun ajaran yang sama') } },
    },
    '/api/classes/{id}': {
      get: { tags: ['Master'], summary: 'Detail kelas + studentCount (GURU/ADMIN)', parameters: [idPath('ID kelas')], responses: { 200: okData('Detail', { $ref: '#/components/schemas/Class' }, xClass()) } },
      patch: { tags: ['Master'], summary: 'Ubah { name?, status? } (ADMIN) — tidak ada DELETE, nonaktifkan via status', parameters: [idPath()], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' }, status: { $ref: '#/components/schemas/UserStatus' } } } } } }, responses: { 200: okData('Tersimpan', { type: 'object' }, { id: X.kelas7A, name: '7A Reguler', status: 'active' }) } },
    },
    '/api/classes/{id}/students': {
      get: { tags: ['Master'], summary: 'Roster kelas (GURU/ADMIN — wizard quiz memilih siswa individu)', parameters: [idPath()], responses: { 200: okData('Daftar', { type: 'array', items: { type: 'object', properties: { siswaId: { type: 'integer' }, userId: { type: 'integer' }, nis: { type: 'string' }, name: { type: 'string' }, username: { type: 'string' }, gender: { type: 'string', nullable: true } } } }, [{ siswaId: X.siswaId, userId: X.userId, nis: '20251010', name: 'Andi Pratama', username: '20251010', gender: 'L' }]) } },
      post: { tags: ['Master'], summary: 'Daftarkan siswa (ADMIN) — studentIds = id tabel siswa; replaceExisting (default true) memindah dari kelas lain di tahun ajaran sama', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['studentIds'], properties: { studentIds: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'integer' } }, replaceExisting: { type: 'boolean', default: true } } } } } }, responses: { 200: okData('Roster terbaru', { type: 'array', items: { type: 'object' } }, [{ siswaId: X.siswaId, userId: X.userId, nis: '20251010', name: 'Andi Pratama', username: '20251010', gender: 'L' }]), 422: error('UNPROCESSABLE', 'sebagian id siswa tidak ditemukan') } },
      delete: { tags: ['Master'], summary: 'Keluarkan siswa (ADMIN) — query studentId', parameters: [idPath(), { name: 'studentId', in: 'query', required: true, schema: { type: 'integer' } }], responses: { 200: okData('Dikeluarkan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Siswa dikeluarkan dari kelas' }) } },
    },

    '/api/subjects': {
      get: { tags: ['Questions'], summary: 'Daftar mata pelajaran (GURU/ADMIN) — data master dari seeder, read-only', responses: { 200: okData('Daftar', { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } } }, [{ id: 4, name: 'Matematika' }]), 403: error('FORBIDDEN') } },
    },
    '/api/question-groups': {
      get: { tags: ['Questions'], summary: 'Daftar kelompok bank soal (GURU/ADMIN)', parameters: [...paginationParams, { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'archived'] } }], responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/QuestionGroup' }, [{ id: X.groupId, title: 'Matematika Bab 1 — Bilangan', description: null, status: 'active', createdAt: X.created, creator: { id: X.guruId, name: 'Budi Santoso' }, questionCount: 15, subjectId: 4, subject: { id: 4, name: 'Matematika' } }], { page: 1, perPage: 20, total: 2, totalPages: 1 }) } },
      post: { tags: ['Questions'], summary: 'Buat kelompok soal (GURU/ADMIN)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: { title: { type: 'string', minLength: 3, maxLength: 200 }, description: { type: 'string', maxLength: 2000, nullable: true }, subjectId: { type: 'integer', nullable: true, description: 'ID mata pelajaran (GET /api/subjects); 422 bila tidak ada' } } } } } }, responses: { 201: created('Terkirim', { type: 'object' }, { id: X.groupId, title: 'Matematika Bab 1 — Bilangan', description: null, status: 'active' }) } },
    },
    '/api/question-groups/{id}': {
      get: { tags: ['Questions'], summary: 'Detail kelompok soal (GURU/ADMIN)', parameters: [idPath('ID kelompok')], responses: { 200: okData('Detail', { $ref: '#/components/schemas/QuestionGroup' }, { id: X.groupId, title: 'Matematika Bab 1 — Bilangan', description: null, status: 'active', createdAt: X.created, creator: { id: X.guruId, name: 'Budi Santoso' }, questionCount: 15, subjectId: 4, subject: { id: 4, name: 'Matematika' } }), 404: error('NOT_FOUND') } },
      patch: { tags: ['Questions'], summary: 'Ubah judul/deskripsi/status/mapel (pemilik/ADMIN)', parameters: [idPath()], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string', nullable: true }, subjectId: { type: 'integer', nullable: true }, status: { type: 'string', enum: ['active', 'archived'] } } } } } }, responses: { 200: okData('Tersimpan', { type: 'object' }, { id: X.groupId, title: 'Matematika Bab 1', description: null, status: 'archived' }) } },
      delete: { tags: ['Questions'], summary: 'Hapus kelompok KOSONG (pemilik/ADMIN) — 409 bila masih berisi soal (arsipkan via status)', parameters: [idPath()], responses: { 204: { description: 'Terhapus' }, 409: error('CONFLICT', 'kelompok masih berisi soal') } },
    },

    '/api/questions': {
      get: {
        tags: ['Questions'],
        summary: 'Daftar bank soal (GURU/ADMIN) — list tidak memuat opsi/kunci',
        parameters: [...paginationParams, { name: 'groupId', in: 'query', schema: { type: 'integer' } }, { name: 'type', in: 'query', schema: { $ref: '#/components/schemas/QuestionType' } }],
        responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/QuestionListItem' }, [xQuestionBrief()], { page: 1, perPage: 20, total: 5, totalPages: 1, activeCount: 4, draftCount: 1 }) },
      },
      post: { tags: ['Questions'], summary: 'Buat soal + opsi (GURU/ADMIN) — hanya multiple_choice: ≥2 opsi, label unik, tepat satu benar. Tipe essay DITUTUP untuk soal baru ⇒ 422', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuestionBody' }, example: { questionGroupId: X.groupId, type: 'multiple_choice', content: 'Hasil dari 15 + 27 adalah …', points: 1, options: [{ optionLabel: 'A', optionText: '32', isCorrect: false }, { optionLabel: 'B', optionText: '42', isCorrect: true }] } } } }, responses: { 201: created('Terkirim (detail termasuk kunci)', { type: 'object' }, {
          id: X.soalId,
          type: 'multiple_choice',
          content: 'Hasil dari 15 + 27 adalah ...',
          points: 1,
          explanation: '15 + 27 = 42',
          options: [
            { id: X.opsiA, optionLabel: 'A', optionText: '32', isCorrect: false },
            { id: X.opsiB, optionLabel: 'B', optionText: '42', isCorrect: true },
          ],
        }), 422: error('VALIDATION_ERROR') } },
    },
    '/api/questions/{id}': {
      get: { tags: ['Questions'], summary: 'Detail soal termasuk kunci (GURU/ADMIN — siswa tidak bisa mencapai)', parameters: [idPath('ID soal')], responses: { 200: okData('Detail', { type: 'object' }, {
        id: X.soalId,
        type: 'multiple_choice',
        content: 'Hasil dari 15 + 27 adalah ...',
        points: 1,
        explanation: '15 + 27 = 42',
        imageUrl: null,
        createdAt: X.created,
        updatedAt: X.now,
        group: { id: X.groupId, title: 'Matematika Bab 1 — Bilangan', status: 'active' },
        options: [
          { id: X.opsiA, optionLabel: 'A', optionText: '32', isCorrect: false },
          { id: X.opsiB, optionLabel: 'B', optionText: '42', isCorrect: true },
        ],
      }), 404: error('NOT_FOUND') } },
      put: { tags: ['Questions'], summary: 'Ganti penuh soal + opsi (GURU/ADMIN) — opsi di-replace; quiz terpublish tidak terpengaruh (snapshot). Konversi MC → essay ditolak 422; esai lama tetap dapat diedit', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuestionBody' } } } }, responses: { 200: okData('Tersimpan', { type: 'object' }, { id: X.soalId, content: 'Hasil dari 15 + 27 adalah ...', points: 2 }), 422: error('VALIDATION_ERROR') } },
      delete: { tags: ['Questions'], summary: 'Hapus dari bank soal (GURU/ADMIN) → 204 — snapshot quiz tetap utuh', parameters: [idPath()], responses: { 204: { description: 'Terhapus' } } },
    },
    '/api/questions/import': {
      post: { tags: ['Questions'], summary: 'Import soal (GURU/ADMIN, multipart) — groupId kanonik di form-data (query = fallback); kolom: tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan; hanya pilihan ganda (baris esai ditolak per baris); baris invalid dilewati, nol baris valid ⇒ 422', parameters: [{ name: 'groupId', in: 'query', required: false, schema: { type: 'integer' } }], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, groupId: { type: 'string' } } } } } }, responses: { 200: okData('Outcome import (redaksi berlaku)', { type: 'object', properties: { jobId: { type: 'integer' }, totalRows: { type: 'integer' }, successRows: { type: 'integer' }, failedRows: { type: 'integer' }, errors: { type: 'array', items: { type: 'object' } } } }, {
          jobId: 8,
          totalRows: 20,
          successRows: 19,
          failedRows: 1,
          errors: [{ row: 8, message: 'Kunci jawaban belum diisi' }],
        }), 422: error('UNPROCESSABLE', 'tidak ada baris valid / berkas buruk') } },
    },
    '/api/questions/import/preview': {
      post: { tags: ['Questions'], summary: 'Pratinjau (dry-run) import soal (GURU/ADMIN, multipart) — tanpa write; validasi identik dengan impor', requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, groupId: { type: 'string' } } } } } }, responses: { 200: okData('Pratinjau per baris (maks 500 baris)', { type: 'object', properties: { fileName: { type: 'string' }, totalRows: { type: 'integer' }, validCount: { type: 'integer' }, invalidCount: { type: 'integer' }, firstInvalidRow: { type: 'integer', nullable: true }, truncated: { type: 'boolean' }, rows: { type: 'array', items: { type: 'object', properties: { rowNumber: { type: 'integer' }, title: { type: 'string' }, valid: { type: 'boolean' }, message: { type: 'string' }, points: { type: 'number' }, type: { type: 'string', nullable: true } } } } } }, {
          fileName: 'fungsi_kuadrat.xlsx',
          totalRows: 6,
          validCount: 5,
          invalidCount: 1,
          firstInvalidRow: 7,
          truncated: false,
          rows: [{ rowNumber: 7, title: 'Grafik parabola', valid: false, message: 'Kunci jawaban belum diisi', points: 1, type: 'multiple_choice' }],
        }), 422: error('UNPROCESSABLE', 'berkas/kolom tidak valid') } },
    },
    '/api/questions/template': {
      get: { tags: ['Questions'], summary: 'Unduh template import soal (GURU/ADMIN) — kolom: tipe, soal, opsi_a..opsi_e, kunci, poin, pembahasan', parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } }], responses: { 200: { description: 'Berkas biner' } } },
    },

    '/api/quizzes': {
      get: {
        tags: ['Quizzes'],
        summary: 'Daftar quiz — guru dipaksakan scope miliknya sendiri; admin semua',
        parameters: [...paginationParams, { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/QuizStatus' } }],
        responses: { 200: paginated('Daftar', { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, status: { $ref: '#/components/schemas/QuizStatus' }, scheduledStartAt: { type: 'string', format: 'date-time' }, scheduledEndAt: { type: 'string', format: 'date-time' }, maxViolations: { type: 'integer' }, passingScore: { type: 'integer' }, agama: { type: 'string', nullable: true }, createdAt: { type: 'string', format: 'date-time' }, creator: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } }, participantCount: { type: 'integer' } } }, [{
          id: X.quizId,
          title: 'Ulangan Harian Matematika - Bab 1',
          status: 'scheduled',
          scheduledStartAt: X.start,
          scheduledEndAt: X.end,
          maxViolations: 3,
          passingScore: 70,
          agama: null,
          createdAt: X.created,
          creator: { id: X.guruId, name: 'Budi Santoso' },
          participantCount: 30,
        }], { page: 1, perPage: 20, total: 1, totalPages: 1, statusCounts: { draft: 2, scheduled: 5, ongoing: 1, completed: 16 } }) },
      },
      post: { tags: ['Quizzes'], summary: 'Buat quiz (GURU/ADMIN) — lahir sebagai draft, langsung dengan targets + pick soal; konflik jadwal ⇒ 409 + details.conflicts', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuizBody' } } } }, responses: { 201: created('Draft dibuat', { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, status: { $ref: '#/components/schemas/QuizStatus' } } }, { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'draft' }), 409: error('CONFLICT', 'bentrok jadwal'), 422: error('UNPROCESSABLE', 'soal sumber tidak ditemukan') } },
    },
    '/api/quizzes/participant-count': {
      get: { tags: ['Quizzes'], summary: 'Estimasi jumlah peserta sebelum publish (GURU/ADMIN) — agregat saja, tanpa data agama per siswa; resolusi target sama dengan materializeParticipants', parameters: [{ name: 'classIds', in: 'query', schema: { type: 'string' }, description: 'csv id tabel classes' }, { name: 'studentIds', in: 'query', schema: { type: 'string' }, description: 'csv id tabel siswa' }, { name: 'agama', in: 'query', schema: { type: 'string' }, description: 'Filter agama sesuai quiz' }], responses: { 200: okData('Hitungan', { type: 'object', properties: { count: { type: 'integer' } } }, { count: 18 }) } },
    },
    '/api/quizzes/{id}': {
      get: { tags: ['Quizzes'], summary: 'Detail quiz + targets + susunan soal snapshot (pemilik/ADMIN)', parameters: [idPath('ID quiz')], responses: { 200: okData('Detail', { type: 'object' }, {
        id: X.quizId,
        title: 'Ulangan Harian Matematika - Bab 1',
        description: null,
        status: 'draft',
        scheduledStartAt: X.start,
        scheduledEndAt: X.end,
        startedAt: null,
        endedAt: null,
        maxViolations: 3,
        randomizeQuestions: true,
        randomizeAnswers: false,
        passingScore: 70,
        showResultToStudent: true,
        createdAt: X.created,
        creator: { id: X.guruId, name: 'Budi Santoso' },
        targets: [{ id: 5, classId: X.kelas7A, studentId: null, class: { id: X.kelas7A, name: '7A' }, student: null }],
        questionCount: 1,
        subjects: [{ id: 4, name: 'Matematika' }],
        questions: [{ id: X.qqId, sourceQuestionId: X.soalId, questionOrder: 1, type: 'multiple_choice', content: 'Hasil dari 15 + 27 adalah ...', points: 1 }],
      }), 403: error('FORBIDDEN', 'bukan pemilik') } },
      patch: { tags: ['Quizzes'], summary: 'Simpan wizard — BENTUK BODY PENUH seperti POST (pemilik/ADMIN); ditolak 409 saat ongoing/completed; targets & questions di-replace; bentrok jadwal diverifikasi ulang', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuizBody' } } } }, responses: { 200: okData('Tersimpan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Quiz disimpan' }), 409: error('CONFLICT') } },
      delete: { tags: ['Quizzes'], summary: 'Draft tanpa peserta → hapus permanen (204); sudah terpublish/berpeserta → batalkan (pemilik/ADMIN)', parameters: [idPath()], responses: { 200: okData('Dibatalkan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Quiz dibatalkan' }), 204: { description: 'Dihapus permanen (draft)' } } },
    },
    '/api/quizzes/{id}/questions': {
      get: { tags: ['Quizzes'], summary: 'Susunan soal quiz beserta opsi + kunci — HANYA guru pemilik/admin (pemilik/ADMIN)', parameters: [idPath()], responses: { 200: okData('Susunan snapshot', { type: 'array', items: { type: 'object' } }, [{
        id: X.qqId, sourceQuestionId: X.soalId, questionOrder: 1, type: 'multiple_choice', content: 'Hasil dari 15 + 27 adalah ...', points: 1,
        options: [{ id: X.opsiA, optionLabel: 'A', optionText: '32', isCorrect: false }, { id: X.opsiB, optionLabel: 'B', optionText: '42', isCorrect: true }],
      }]) } },
      put: { tags: ['Quizzes'], summary: 'Ganti susunan soal (pemilik/ADMIN) — hanya draft/scheduled (409 selain itu); snapshot disalin ulang dari bank', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['questions'], properties: { questions: { type: 'array', minItems: 1, maxItems: 200, items: { $ref: '#/components/schemas/QuizQuestionPick' } } } } } } }, responses: { 200: okData('Tersimpan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Susunan soal disimpan' }), 409: error('CONFLICT', 'quiz ongoing/completed') } },
    },
    '/api/quizzes/{id}/publish': {
      post: { tags: ['Quizzes'], summary: 'draft → scheduled (pemilik/ADMIN) — dalam 1 transaksi: refresh snapshot soal+opsi dari bank, kunci urutan, materialisasi peserta invited dari target (snapshot kelas)', parameters: [idPath()], responses: { 200: okData('Terpublish', { type: 'object', properties: { message: { type: 'string' }, participantCount: { type: 'integer' } } }, { message: 'Quiz dipublish', participantCount: 30 }), 409: error('CONFLICT', 'bukan draft / bentrok jadwal + details.conflicts'), 422: error('UNPROCESSABLE', 'belum ada soal/target, jendela sudah lewat') } },
    },
    '/api/quizzes/{id}/start': {
      post: { tags: ['Quizzes'], summary: 'scheduled → ongoing (pemilik/ADMIN) — semua peserta joined di-startAttempt (baris jawaban dibuat per peserta, urutan/acak milik masing-masing)', parameters: [idPath()], responses: { 200: okData('Berjalan', { type: 'object', properties: { message: { type: 'string' }, startedParticipants: { type: 'integer' } } }, { message: 'Ujian dimulai', startedParticipants: 28 }), 409: error('CONFLICT', 'status bukan scheduled'), 422: error('UNPROCESSABLE', 'jendela waktu sudah lewat') } },
    },
    '/api/quizzes/{id}/end': {
      post: { tags: ['Quizzes'], summary: 'ongoing → completed (pemilik/ADMIN) — batch: in_progress → timed_out, invited/joined → absent, skor dihitung ulang massal', parameters: [idPath()], responses: { 200: okData('Selesai', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Ujian diakhiri' }), 409: error('CONFLICT') } },
    },
    '/api/quizzes/{id}/waiting-room': {
      get: {
        tags: ['Monitoring'],
        summary: 'Daftar hadir peserta + counts (pemilik/ADMIN; didesain untuk polling)',
        parameters: [idPath()],
        responses: {
          200: okData('Waiting room', {
            type: 'object',
            properties: {
              quiz: { type: 'object' },
              counts: { type: 'object', properties: { invited: { type: 'integer' }, joined: { type: 'integer' }, inProgress: { type: 'integer' }, total: { type: 'integer' } } },
              participants: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, joinedAt: { type: 'string', format: 'date-time', nullable: true }, classId: { type: 'integer', nullable: true }, user: { type: 'object' } } } },
            },
          }, {
            quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'scheduled', scheduledStartAt: X.start, scheduledEndAt: X.end },
            counts: { invited: 18, joined: 10, inProgress: 2, total: 30 },
            participants: [{ id: X.pesertaId, status: 'joined', joinedAt: X.now, classId: X.kelas7A, user: { id: X.userId, name: 'Andi Pratama', username: '20251010', avatarUrl: null } }],
          }),
        },
      },
    },
    '/api/quizzes/{id}/monitor': {
      get: {
        tags: ['Monitoring'],
        summary: 'Tabel live per peserta + agregat pelanggaran (pemilik/ADMIN) — query konstan lewat groupBy',
        parameters: [idPath()],
        responses: {
          200: okData('Baris peserta + violationTotals + violationCategories', {
            type: 'object',
            properties: {
              quiz: { type: 'object' },
              participants: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, className: { type: 'string', nullable: true }, score: { type: 'number', nullable: true, description: '0-100; null sampai ada jawaban dinilai' }, violationCount: { type: 'integer' }, lastViolationAt: { type: 'string', format: 'date-time', nullable: true }, lastSeenAt: { type: 'string', format: 'date-time', nullable: true }, answeredCount: { type: 'integer' }, correctCount: { type: 'integer' }, isStale: { type: 'boolean', description: 'in_progress & lastSeenAt > 45 detik' }, kickReason: { type: 'string', nullable: true } } } },
              violationTotals: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, label: { type: 'string' }, category: { type: 'string' }, count: { type: 'integer' } } } },
              violationCategories: { type: 'array', items: { $ref: '#/components/schemas/ViolationCategoryGroup' } },
            },
          }, {
            quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'ongoing', scheduledStartAt: X.start, scheduledEndAt: X.end, startedAt: X.start, maxViolations: 3, questionCount: 5 },
            participants: [{
              id: X.pesertaId,
              status: 'in_progress',
              className: '7A',
              score: 60,
              violationCount: 2,
              lastViolationAt: X.now,
              lastSeenAt: X.now,
              answeredCount: 4,
              correctCount: 3,
              isStale: false,
              kickReason: null,
            }],
            violationTotals: xViolationTotals,
            violationCategories: xViolationCats,
          }),
        },
      },
    },
    '/api/quizzes/{id}/monitor/stream': {
      get: {
        tags: ['Monitoring'],
        summary: 'SSE live (pemilik/ADMIN) — event: quiz.started/ended, participant.joined/started/submitted/kicked/terminated/heartbeat, violation.recorded; keep-alive comment tiap 25 dtk; maks 12 stream per quiz (409)',
        parameters: [idPath()],
        responses: {
          200: { description: 'text/event-stream — frame: `event: <tipe>\\ndata: {"type","quizId","payload":{…},"at"}\\n\\n` (semua id integer)', content: { 'text/event-stream': { schema: { type: 'string' }, example: 'event: participant.joined\ndata: {"type":"participant.joined","quizId":12,"payload":{"participantId":501,"userId":45,"name":"Andi Pratama"},"at":"2026-10-06T02:30:00.000Z"}\n\n' } } },
          409: error('CONFLICT', 'kap 12 stream aktif per quiz penuh — gunakan polling'),
        },
      },
    },
    '/api/quizzes/{id}/participants/{participantId}': {
      get: { tags: ['Monitoring'], summary: 'Detail satu peserta: identitas datar + device + linimasa pelanggaran berlabel + jawaban terhadap snapshot (pemilik/ADMIN; keanggotaan quiz diverifikasi dua arah)', parameters: [idPath(), participantPath], responses: { 200: okData('Detail peserta', { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, violationCount: { type: 'integer' }, kickReason: { type: 'string', nullable: true }, user: { type: 'object' }, class: { type: 'object', nullable: true }, violations: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, typeCode: { type: 'string' }, action: { type: 'string', enum: ['warning', 'terminated'] }, clientEventId: { type: 'string', nullable: true }, occurredAt: { type: 'string', format: 'date-time' }, metadata: { type: 'object', nullable: true }, label: { type: 'string' }, category: { type: 'string' } } } }, answers: { type: 'array', items: { type: 'object' } } } }, {
        id: X.pesertaId,
        status: 'kicked',
        joinedAt: X.now,
        startedAt: X.start,
        submittedAt: null,
        lastSeenAt: X.now,
        violationCount: 3,
        score: 40,
        kickedAt: X.now,
        kickReason: 'Menyontek',
        deviceId: 'android-123',
        ipAddress: '10.0.0.5',
        userAgent: 'MonitorUjian/1.0 (Android 13)',
        user: { id: X.userId, name: 'Andi Pratama', username: '20251010', avatarUrl: null },
        class: { id: X.kelas7A, name: '7A' },
        violations: [{ id: 9001, typeCode: 'PASTE_ATTEMPT', action: 'warning', clientEventId: 'dev1-42', occurredAt: X.now, metadata: { durationMs: 120 }, label: 'Upaya menempel teks', category: 'INPUT' }],
        answers: [{ id: 77001, position: 1, selectedOptionId: X.opsiB, answerText: null, isCorrect: true, pointsAwarded: 1, answeredAt: X.now, quizQuestion: { id: X.qqId, type: 'multiple_choice', content: 'Hasil dari 15 + 27 adalah ...', points: 1, options: [] }, selectedOption: { optionLabel: 'B', optionText: '42' }, points: 1 }],
      }), 404: error('NOT_FOUND', 'peserta bukan milik quiz ini') } },
    },
    '/api/quizzes/{id}/participants/{participantId}/kick': {
      post: { tags: ['Monitoring'], summary: 'Keluarkan peserta (pemilik/ADMIN) → kicked — atomik; sudah terminal ⇒ 409, tidak ada event palsu', parameters: [idPath(), participantPath], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', minLength: 3, maxLength: 255 } } } } } }, responses: { 200: okData('Peserta dikeluarkan', { type: 'object', properties: { message: { type: 'string' } } }, { message: 'Peserta dikeluarkan' }), 409: error('CONFLICT', 'status sudah terminal') } },
    },

    '/api/quizzes/{id}/grading': {
      get: { tags: ['Grading'], summary: 'Antrean penilaian esai per peserta — hanya peserta dengan essayCount > 0 (pemilik/ADMIN)', parameters: [idPath()], responses: { 200: okData('Antrean', { type: 'array', items: { type: 'object', properties: { participantId: { type: 'integer' }, userName: { type: 'string' }, username: { type: 'string' }, className: { type: 'string', nullable: true }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, essayCount: { type: 'integer' }, gradedCount: { type: 'integer' }, pendingCount: { type: 'integer' } } } }, [{ participantId: X.pesertaId, userName: 'Andi Pratama', username: '20251010', className: '7A', status: 'submitted', score: null, essayCount: 2, gradedCount: 0, pendingCount: 2 }]) } },
    },
    '/api/quizzes/{id}/grading/{participantId}': {
      get: { tags: ['Grading'], summary: 'Lembar penilaian: seluruh jawaban sesuai position; answerId string (BigInt) untuk PATCH (pemilik/ADMIN)', parameters: [idPath(), participantPath], responses: { 200: okData('Lembar', { type: 'object', properties: { participant: { type: 'object' }, items: { type: 'array', items: { type: 'object', properties: { answerId: { type: 'string' }, position: { type: 'integer' }, type: { $ref: '#/components/schemas/QuestionType' }, content: { type: 'string' }, points: { type: 'number' }, explanation: { type: 'string', nullable: true }, answerText: { type: 'string', nullable: true }, selectedOptionLabel: { type: 'string', nullable: true }, selectedOptionText: { type: 'string', nullable: true }, options: { type: 'array', items: { type: 'object' } }, pointsAwarded: { type: 'number', nullable: true }, isCorrect: { type: 'boolean', nullable: true } } } } } }, {
        participant: { id: X.pesertaId, status: 'submitted', score: 75.5, user: { id: X.userId, name: 'Andi Pratama', username: '20251010' } },
        items: [{ answerId: X.answerId, position: 2, type: 'essay', content: 'Jelaskan …', points: 4, explanation: null, answerText: 'Teks jawaban siswa', selectedOptionLabel: null, selectedOptionText: null, options: [], pointsAwarded: null, isCorrect: null }],
      }), 404: error('NOT_FOUND') } },
    },
    '/api/quizzes/{id}/grading/answers/{answerId}': {
      patch: {
        tags: ['Grading'],
        summary: 'Nilai satu jawaban esai (pemilik/ADMIN) — poin di-clamp ke bobot soal; MC & peserta yang belum selesai sesi ⇒ 422; skor peserta dihitung ulang atomik',
        parameters: [idPath(), { name: 'answerId', in: 'path', required: true, description: 'id quiz_answers (BigInt) — kirim sebagai string persis dari lembar grading', schema: { type: 'string', pattern: '^[1-9][0-9]{0,18}$' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['pointsAwarded'], properties: { pointsAwarded: { type: 'number', minimum: 0 }, isCorrect: { type: 'boolean', nullable: true, description: 'default: poin penuh terhadap bobot = true' } } }, example: { pointsAwarded: 1.5, isCorrect: true } } } },
        responses: { 200: okData('Tersimpan', { type: 'object', properties: { message: { type: 'string' }, score: { type: 'number', nullable: true } } }, { message: 'Penilaian disimpan', score: 75.5 }), 404: error('NOT_FOUND', 'answer bukan milik quiz ini'), 422: error('UNPROCESSABLE', 'bukan esai / peserta masih mengerjakan') },
      },
    },
    '/api/quizzes/{id}/results': {
      get: { tags: ['Results'], summary: 'Statistik + daftar peserta terurut skor desc, NULL terakhir (pemilik/ADMIN) — essayPending = jumlah esai belum dinilai; skor null sampai dinilai', parameters: [idPath()], responses: { 200: okData('Hasil', { type: 'object', properties: { quiz: { type: 'object' }, stats: { type: 'object', properties: { participantCount: { type: 'integer' }, gradedCount: { type: 'integer' }, passedCount: { type: 'integer' }, average: { type: 'number', nullable: true }, highest: { type: 'number', nullable: true }, lowest: { type: 'number', nullable: true } } }, participants: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, isPassed: { type: 'boolean', nullable: true }, submittedAt: { type: 'string', format: 'date-time', nullable: true }, violationCount: { type: 'integer' }, essayPending: { type: 'integer' }, user: { type: 'object' }, className: { type: 'string', nullable: true } } } } } }, {
          quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'completed', passingScore: 70, showResultToStudent: true, scheduledStartAt: X.start, scheduledEndAt: X.end, endedAt: X.end },
          stats: { participantCount: 30, gradedCount: 27, passedCount: 18, average: 68.4, highest: 100, lowest: 20 },
          participants: [
            { id: X.pesertaId, status: 'submitted', score: 86.67, isPassed: true, submittedAt: X.end, violationCount: 2, essayPending: 0, user: { id: X.userId, name: 'Andi Pratama', username: '20251010' }, className: '7A' },
            { id: 502, status: 'absent', score: null, isPassed: null, submittedAt: null, violationCount: 0, essayPending: 0, user: { id: 46, name: 'Bella Wijaya', username: '20251011' }, className: '7A' },
          ],
        }) } },
    },
    '/api/quizzes/{id}/report': {
      get: { tags: ['Results'], summary: 'Laporan "Detail Riwayat Quiz" (pemilik/ADMIN) — agregat nilai, baris peserta berperingkat + enam kolom aktivitas (alih_tab/fullscreen/salin/tempel/klik_kanan/fokus), matriks pelanggaran per jenis, ringkasan alert vs diblokir. Angka disusun buildQuizReport, sumber yang sama dengan /export', parameters: [idPath()], responses: { 200: okData('Laporan', { type: 'object', properties: { quiz: { type: 'object', properties: { id: { type: 'integer' }, createdBy: { type: 'integer' }, title: { type: 'string' }, status: { type: 'string' }, scheduledStartAt: { type: 'string', format: 'date-time', nullable: true }, scheduledEndAt: { type: 'string', format: 'date-time', nullable: true }, endedAt: { type: 'string', format: 'date-time', nullable: true }, teacherName: { type: 'string', nullable: true }, classNames: { type: 'array', items: { type: 'string' } }, participantCount: { type: 'integer' }, questionCount: { type: 'integer' }, packetName: { type: 'string', nullable: true }, maxViolations: { type: 'integer' }, randomizeQuestions: { type: 'boolean' }, randomizeAnswers: { type: 'boolean' }, passingScore: { type: 'integer' } } }, stats: { type: 'object', properties: { average: { type: 'number', nullable: true }, highest: { type: 'number', nullable: true }, completed: { type: 'integer' }, stopped: { type: 'integer' }, totalWarnings: { type: 'integer' }, gradedCount: { type: 'integer' } } }, columns: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, label: { type: 'string' }, category: { type: 'string' }, count: { type: 'integer' } } } }, rows: { type: 'array', items: { type: 'object', properties: { participantId: { type: 'integer' }, rank: { type: 'integer' }, name: { type: 'string' }, nis: { type: 'string' }, className: { type: 'string', nullable: true }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, total: { type: 'integer' }, counts: { type: 'object', additionalProperties: { type: 'integer' } }, activity: { type: 'object', additionalProperties: { type: 'integer' } }, submittedAt: { type: 'string', format: 'date-time', nullable: true } } } }, summary: { type: 'object', properties: { alerts: { type: 'integer' }, blocked: { type: 'integer' }, total: { type: 'integer' }, participantsWithAlerts: { type: 'integer' }, stoppedParticipants: { type: 'integer' }, completedParticipants: { type: 'integer' } } } } }, {
          quiz: { id: X.quizId, createdBy: X.guruId, title: 'UTS Matematika — Persamaan Kuadrat', status: 'completed', scheduledStartAt: X.start, scheduledEndAt: X.end, endedAt: X.end, teacherName: 'Siti Rahmawati', classNames: ['XI IPA 1'], participantCount: 32, questionCount: 5, packetName: 'Fungsi Kuadrat', maxViolations: 3, randomizeQuestions: true, randomizeAnswers: true, passingScore: 70 },
          stats: { average: 76.9, highest: 100, completed: 31, stopped: 1, totalWarnings: 8, gradedCount: 31 },
          columns: [{ code: 'TAB_SWITCH', label: 'Pindah tab', category: 'FOCUS', count: 1 }, { code: 'FULLSCREEN_EXIT', label: 'Keluar dari fullscreen', category: 'NAVIGATION', count: 2 }],
          rows: [{ participantId: X.pesertaId, rank: 1, name: 'Aditya Pratama', nis: '20251001', className: 'XI IPA 1', status: 'submitted', score: 88, total: 1, counts: { TAB_SWITCH: 0, FULLSCREEN_EXIT: 1 }, activity: { alih_tab: 0, fullscreen: 1, salin: 0, tempel: 0, klik_kanan: 0, fokus: 0 }, submittedAt: X.end }],
          summary: { alerts: 4, blocked: 3, total: 7, participantsWithAlerts: 2, stoppedParticipants: 1, completedParticipants: 31 },
        }), 404: error('NOT_FOUND', 'quiz tidak ditemukan') } },
    },
    '/api/quizzes/{id}/export/preview': {
      get: {
        tags: ['Results'],
        summary:
          'Model dokumen ekspor sebagai JSON (pemilik/ADMIN) — dirender halaman /quizzes/{id}/export/preview dan diserialisasi identik oleh /export, jadi pratinjau == berkas',
        parameters: [idPath()],
        responses: {
          200: okData('Dokumen ekspor', { type: 'object' }, {
            fileNameBase: 'latihan-fungsi-kuadrat',
            reportId: 'QK-12',
            titleLine: 'QUIZKAN | LAPORAN HASIL QUIZ',
            identityLine: 'Latihan Fungsi Kuadrat · Fungsi Kuadrat · Dewi Lestari · ID quiz: QK-12',
            csvColumnCount: 13,
            csvRowCount: 32,
            csvHeader: ['peringkat', 'nis', 'nama', 'kelas', 'nilai', 'alih_tab', 'fullscreen', 'salin', 'tempel', 'klik_kanan', 'fokus', 'peringatan', 'status'],
          }),
          404: error('NOT_FOUND', 'quiz tidak ditemukan'),
        },
      },
    },
    '/api/quizzes/{id}/export': {
      get: { tags: ['Results'], summary: 'Unduh laporan (pemilik/ADMIN) — kolom: Rank, NIS, Nama siswa, Kelas, Nilai, Beralih tab, Fullscreen, Salin, Tempel, Klik kanan, Fokus, Peringatan, Status. XLSX 3 sheet (Hasil siswa berkepala laporan+agregat, Ringkasan, Aktivitas; +Jawaban bila includeAnswers); CSV satu tabel ber-pemisah TITIK KOMA + guard formula injection; PDF satu section per sheet', parameters: [idPath(), { name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv', 'pdf'], default: 'xlsx' } }, { name: 'includeViolations', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'true' } }, { name: 'includeAnswers', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'false' } }], responses: { 200: { description: 'Berkas biner; audit quiz.export dicatat', content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } }, 'text/csv': { schema: { type: 'string', format: 'binary' } }, 'application/pdf': { schema: { type: 'string', format: 'binary' } } } } } },
    },

    '/api/student/quizzes': {
      get: { tags: ['Student'], summary: 'Daftar kepesertaan siswa ini + saran action — baris peserta dibuat saat publish (tanpa join code); tidak berpaginasi', responses: { 200: okData('Daftar', { type: 'array', items: { type: 'object', properties: { participantId: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, joinedAt: { type: 'string', format: 'date-time', nullable: true }, startedAt: { type: 'string', format: 'date-time', nullable: true }, submittedAt: { type: 'string', format: 'date-time', nullable: true }, kickReason: { type: 'string', nullable: true }, violationCount: { type: 'integer', description: 'Total peringatan tercatat' }, action: { type: 'string', enum: ['join', 'wait', 'continue', 'view_result', 'locked'] }, quiz: { type: 'object' } } } }, [{
          participantId: X.pesertaId,
          status: 'invited',
          score: null,
          joinedAt: null,
          startedAt: null,
          submittedAt: null,
          kickReason: null,
          violationCount: 0,
          action: 'join',
          quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', description: null, status: 'scheduled', scheduledStartAt: X.start, scheduledEndAt: X.end, maxViolations: 3, showResultToStudent: true, passingScore: 70, questionCount: 5, totalPoints: 100, teacherName: 'Siti Rahmawati', subjects: [{ id: 4, name: 'Matematika' }], academicYear: { id: 1, name: '2025/2026' } },
        }]) } },
    },
    '/api/student/participants/{participantId}/waiting-room': {
      get: {
        tags: ['Student'],
        summary: 'Ruang tunggu sisi siswa (SISWA, milik sendiri; polling) — hanya nama & status bergabung peserta quiz yang sama. Deteksi Start: polling GET /api/student/quizzes sampai action=continue',
        parameters: [participantPath],
        responses: {
          200: okData('Ruang tunggu', { type: 'object', properties: { quiz: { type: 'object' }, counts: { type: 'object', properties: { joined: { type: 'integer' }, total: { type: 'integer' } } }, participants: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, joined: { type: 'boolean' } } } } } }, {
            quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'scheduled', scheduledStartAt: X.start, scheduledEndAt: X.end },
            counts: { joined: 1, total: 2 },
            participants: [{ name: 'Andi Pratama', joined: true }, { name: 'Bella Wijaya', joined: false }],
          }),
          404: error('NOT_FOUND', 'peserta bukan milik siswa ini'),
        },
      },
    },
    '/api/student/participants/{participantId}/join': {
      post: {
        tags: ['Student'],
        summary:
          'Masuk ruang tunggu (SISWA, milik sendiri) — invited → joined; tidak ada join code. Hanya dibuka 15 menit sebelum scheduledStartAt (quiz masih scheduled) dan ditutup total setelah scheduledEndAt lewat',
        parameters: [participantPath],
        requestBody: { content: { 'application/json': { schema: { type: 'object' }, example: {} } } },
        responses: {
          200: okData('Bergabung', { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, joinedAt: { type: 'string', format: 'date-time' } } }, {
            id: X.pesertaId,
            status: 'joined',
            joinedAt: X.now,
          }),
          404: error('NOT_FOUND', 'peserta bukan milik siswa ini'),
          409: error('CONFLICT', 'ujian sudah berakhir / sudah bergabung / jendela gabung belum terbuka (kurang dari 15 menit sebelum mulai) / batas waktu ujian terlewat (setelah scheduledEndAt)'),
        },
      },
    },
    '/api/student/participants/{participantId}/start': {
      post: {
        tags: ['Student'],
        summary: 'Mulai mengerjakan (SISWA) — quiz harus ongoing; membuat baris quiz_answers (position + option_order milik peserta); idempoten bila guru sudah start batch',
        parameters: [participantPath],
        requestBody: { content: { 'application/json': { schema: { type: 'object' }, example: {} } } },
        responses: {
          200: okData('Attempt dimulai', { type: 'object', properties: { participant: { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, startedAt: { type: 'string', format: 'date-time' } } }, serverTime: { type: 'string', format: 'date-time' }, scheduledEndAt: { type: 'string', format: 'date-time', description: 'Deadline — sisa waktu = scheduledEndAt − serverTime' } } }, {
            participant: { id: X.pesertaId, status: 'in_progress', startedAt: X.now },
            serverTime: X.now,
            scheduledEndAt: X.end,
          }),
          422: error('UNPROCESSABLE', 'ujian belum dimulai pengawas / status tidak boleh mulai'),
        },
      },
    },
    '/api/student/participants/{participantId}/questions': {
      get: { tags: ['Student'], summary: 'Soal pengerjaan (SISWA, milik sendiri) — tanpa isCorrect/explanation selamanya; urutan = position peserta, opsi = option_order; wajib sudah start (409)', parameters: [participantPath], responses: { 200: okData('Payload soal', { type: 'object', properties: { participant: { type: 'object' }, quiz: { type: 'object' }, serverTime: { type: 'string', format: 'date-time' }, items: { type: 'array', items: { type: 'object', properties: { quizQuestionId: { type: 'integer' }, position: { type: 'integer' }, type: { $ref: '#/components/schemas/QuestionType' }, content: { type: 'string' }, imageUrl: { type: 'string', nullable: true }, points: { type: 'number' }, options: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, optionLabel: { type: 'string' }, optionText: { type: 'string' }, imageUrl: { type: 'string', nullable: true } } } }, saved: { type: 'object', properties: { selectedOptionId: { type: 'integer', nullable: true }, answerText: { type: 'string', nullable: true } } } } } } } }, {
        participant: { id: X.pesertaId, status: 'in_progress', startedAt: X.now },
        quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'ongoing', scheduledEndAt: X.end, showResultToStudent: true, passingScore: 70 },
        serverTime: X.now,
        items: [{
          quizQuestionId: X.qqId,
          position: 1,
          type: 'multiple_choice',
          content: 'Hasil dari 15 + 27 adalah ...',
          imageUrl: null,
          points: 1,
          options: [
            { id: X.opsiA, optionLabel: 'A', optionText: '32', imageUrl: null },
            { id: X.opsiB, optionLabel: 'B', optionText: '42', imageUrl: null },
          ],
          saved: { selectedOptionId: null, answerText: null },
        }],
      }), 409: error('CONFLICT', 'mulai ujian terlebih dahulu') } },
    },
    '/api/student/participants/{participantId}/answers': {
      post: {
        tags: ['Student'],
        summary: 'Autosave (SISWA) — ≤200 item; hanya UPDATE baris jawaban hasil start; MC dinilai seketika dari snapshot, essay disimpan mentah; sesi terminal/jendela lewat ⇒ 409',
        parameters: [participantPath],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['answers'], properties: { answers: { type: 'array', minItems: 1, maxItems: 200, items: { $ref: '#/components/schemas/StudentAnswerItem' } } } }, example: { answers: [{ quizQuestionId: X.qqId, selectedOptionId: X.opsiB }, { quizQuestionId: 42, answerText: 'Jawaban esai…' }] } } } },
        responses: { 200: okData('Tersimpan (tanpa skor/benar-salah selama ujian)', { type: 'object', properties: { saved: { type: 'integer' }, rejected: { type: 'integer', description: 'quizQuestionId yang tidak ada pada attempt peserta' }, answeredCount: { type: 'integer', description: 'Jumlah soal terjawab pada attempt ini' }, remainingSeconds: { type: 'integer', description: 'Sisa waktu menurut jam server' } } }, { saved: 2, rejected: 0, answeredCount: 10, remainingSeconds: 1799 }), 409: error('CONFLICT', 'status sesi bukan in_progress / waktu habis'), 413: error('PAYLOAD_TOO_LARGE') },
      },
    },
    '/api/student/participants/{participantId}/violations': {
      post: {
        tags: ['Student'],
        summary: 'Rekam pelanggaran (SISWA) — batch 1-50, body ≤128KB; idempoten via clientEventId; saat violationCount mencapai maxViolations sesi → terminated (event SSE participant.terminated)',
        parameters: [participantPath],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['violations'], properties: { violations: { type: 'array', minItems: 1, maxItems: 50, items: { $ref: '#/components/schemas/ViolationEventItem' } } } }, examples: {
          web: { summary: 'Web: pindah tab', value: { violations: [{ typeCode: 'TAB_SWITCH', clientEventId: 'dev1-20261006-0001', durationMs: 4200 }] } },
          mobile: { summary: 'Mobile: siswa pindah aplikasi', value: { violations: [{ typeCode: 'APP_BACKGROUND', clientEventId: 'dev1-20261006-0002', metadata: { platform: 'android', model: 'SM-A032F', osVersion: 'Android 13' } }] } },
        } } } },
        responses: { 200: okData('Rekor + auto-terminate (keluar aplikasi < toleransi diabaikan)', { type: 'object', properties: { recorded: { type: 'integer', description: '0 bila semua clientEventId duplikat' }, ignored: { type: 'integer', description: 'APP_BACKGROUND dengan durationMs < APP_EXIT_TOLERANCE_MS (default 500) — diabaikan server' }, violationCount: { type: 'integer' }, terminated: { type: 'boolean' } } }, {
          recorded: 1,
          violationCount: 3,
          terminated: true,
        }), 409: error('CONFLICT', 'status sesi terminal'), 413: error('PAYLOAD_TOO_LARGE'), 422: error('UNPROCESSABLE', 'typeCode tidak dikenal') },
      },
    },
    '/api/student/participants/{participantId}/heartbeat': {
      post: { tags: ['Student'], summary: 'Heartbeat (SISWA, saran tiap 15 dtk) — tulis last_seen_at di-throttle >20 dtk; menutup sesi timed_out saat scheduledEndAt lewat (event participant.submitted reason=timed_out)', parameters: [participantPath], requestBody: { content: { 'application/json': { schema: { type: 'object' }, example: {} } } }, responses: { 200: okData('Status sesi + sisa waktu server', { type: 'object', properties: { status: { $ref: '#/components/schemas/ParticipantStatus' }, serverTime: { type: 'string', format: 'date-time' }, remainingSeconds: { type: 'integer' } } }, { status: 'in_progress', serverTime: X.now, remainingSeconds: 1799 }) } },
    },
    '/api/student/participants/{participantId}/submit': {
      post: {
        tags: ['Student'],
        summary: 'Kumpulkan (SISWA) — jawaban terakhir opsional disimpan dulu; telat dari jendela ⇒ status timed_out; skor null sampai quiz selesai & showResultToStudent (atau esai belum dinilai)',
        parameters: [participantPath],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { answers: { type: 'array', maxItems: 200, items: { $ref: '#/components/schemas/StudentAnswerItem' } } } } } } },
        responses: { 200: okData('Ter-submit', { type: 'object', properties: { status: { type: 'string', enum: ['submitted', 'timed_out'] }, score: { type: 'number', nullable: true }, submittedAt: { type: 'string', format: 'date-time' } } }, {
          status: 'submitted',
          score: null,
          submittedAt: X.end,
        }), 409: error('CONFLICT', 'sudah terkumpul / bukan in_progress') },
      },
    },
    '/api/student/participants/{participantId}/result': {
      get: {
        tags: ['Student'],
        summary: 'Hasil milik siswa — review (kunci + pembahasan) serta isCorrect/pointsAwarded per soal hanya keluar bila quiz selesai DAN showResultToStudent (canReview); skor null menunggu grading esai',
        parameters: [participantPath],
        responses: {
          200: okData('Hasil + items', {
            type: 'object',
            properties: {
              participant: { type: 'object', properties: { id: { type: 'integer' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number', nullable: true }, isPassed: { type: 'boolean', nullable: true }, submittedAt: { type: 'string', format: 'date-time', nullable: true }, violationCount: { type: 'integer' }, kickReason: { type: 'string', nullable: true } } },
              quiz: { type: 'object' },
              canReview: { type: 'boolean' },
              items: { type: 'array', items: { type: 'object', properties: { position: { type: 'integer' }, type: { $ref: '#/components/schemas/QuestionType' }, content: { type: 'string' }, points: { type: 'number' }, selectedOptionLabel: { type: 'string', nullable: true }, answerText: { type: 'string', nullable: true }, isCorrect: { type: 'boolean', nullable: true }, pointsAwarded: { type: 'number', nullable: true }, review: { type: 'object', nullable: true, description: '{ explanation, options[+isCorrect] } — null selama canReview false' } } } },
            },
          }, {
            participant: { id: X.pesertaId, status: 'submitted', score: 86.67, isPassed: true, submittedAt: X.end, violationCount: 2, kickReason: null, startedAt: X.start, lastViolation: { typeCode: 'APP_BACKGROUND', label: 'Aplikasi pindah ke latar belakang', occurredAt: X.now } },
            quiz: { id: X.quizId, title: 'Ulangan Harian Matematika - Bab 1', status: 'completed', endedAt: X.end, scheduledEndAt: X.end, passingScore: 70, showResultToStudent: true, subjects: [{ id: 4, name: 'Matematika' }] },
            canReview: true,
            items: [{ position: 1, type: 'multiple_choice', content: 'Hasil dari 15 + 27 adalah ...', points: 1, selectedOptionLabel: 'B', answerText: null, isCorrect: true, pointsAwarded: 1, review: { explanation: '15 + 27 = 42', options: [{ optionLabel: 'A', optionText: '32', isCorrect: false }, { optionLabel: 'B', optionText: '42', isCorrect: true }] } }],
          }),
          404: error('NOT_FOUND', 'hasil milik peserta lain'),
        },
      },
    },

    '/api/docs/openapi.json': {
      get: { tags: ['Utility'], summary: 'Dokumen OpenAPI 3.0 mentah (spek ini sendiri) — khusus admin', security: [{ bearerAuth: [] }, { cookieSession: [] }], responses: { 200: { description: 'JSON spek', content: { 'application/json': { schema: { type: 'object' } } } }, 401: { description: 'Belum login' }, 403: { description: 'Hanya role admin' } } },
    },

    '/api/uploads/question-image': {
      post: {
        tags: ['Uploads'],
        summary: 'Unggah gambar soal (multipart) — admin/guru; mengembalikan URL untuk imageUrl',
        security: [{ bearerAuth: [] }, { cookieSession: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: { file: { type: 'string', format: 'binary', description: 'PNG/JPG/WEBP/GIF dikenali dari magic bytes; maks UPLOAD_MAX_BYTES (default 5 MB). Browser sebaiknya sudah resize ≤1600px + kompres WebP q0.85.' } },
              },
            },
          },
        },
        responses: {
          200: okData(
            'Tersimpan',
            { type: 'object', properties: { url: { type: 'string' }, mime: { type: 'string' }, bytes: { type: 'integer' } } },
            { url: '/api/uploads/questions/3f2a9c1d4e5b6a7c8d9e0f1a2b3c4d5e.webp', mime: 'image/webp', bytes: 148233 },
          ),
          413: error('PAYLOAD_TOO_LARGE', 'Gambar melebihi batas ukuran'),
          422: error('UNPROCESSABLE', 'Bukan gambar yang didukung (magic bytes tidak cocok)'),
        },
      },
    },

    '/api/uploads/questions/{file}': {
      get: {
        tags: ['Uploads'],
        summary: 'Sajikan gambar terunggah (publik-read; nama token acak tak dapat ditenumerasi)',
        security: [],
        parameters: [{ name: 'file', in: 'path', required: true, schema: { type: 'string', pattern: '^[0-9a-f]{32}\\.(png|jpg|webp|gif)$' } }],
        responses: {
          200: { description: 'Binari gambar + Cache-Control immutable', content: { 'image/webp': { schema: { type: 'string', format: 'binary' } }, 'image/png': { schema: { type: 'string', format: 'binary' } }, 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } },
          404: error('NOT_FOUND', 'Berkas tidak ditemukan'),
        },
      },
    },
  },
};

export type OpenApiSpec = typeof openApiSpec;
