/**
 * Spesifikasi OpenAPI 3.0 untuk Exam Monitoring API.
 * Disajikan mentah (tanpa selubung { success, data }) di
 *   GET /api/docs/openapi.json
 * dan dirender interaktif oleh Swagger UI di halaman /docs.
 *
 * Sumber kebenaran tetap kode + docs/API.md; dokumen ini dipelihara manual —
 * perbarui di sini bila menambah/mengubah endpoint.
 */

const okData = (description: string, schema: Record<string, unknown>) => ({
  description,
  content: {
    'application/json': {
      schema: { type: 'object', properties: { success: { type: 'boolean', enum: [true] }, data: schema } },
    },
  },
});

const paginated = (description: string, itemSchema: Record<string, unknown>) => ({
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
    },
  },
});

const created = (description: string, schema: Record<string, unknown>) => okData(description, schema);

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

const idPath = (description = 'UUID resource') => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', format: 'uuid' },
});

const participantPath = {
  name: 'participantId',
  in: 'path',
  required: true,
  description: 'UUID baris quiz_participants milik siswa yang bersangkutan',
  schema: { type: 'string', format: 'uuid' },
};

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Exam Monitoring API',
    version: '0.1.0',
    description: `Backend aplikasi web & mobile monitoring ujian sekolah (Next.js 15 App Router, Prisma, PostgreSQL 16).

## Jalur autentikasi
1. **Cookie session (web)** — POST \`/api/auth/login\` menyetel cookie httpOnly; request non-GET wajib mengirim header \`x-csrf-token\` (nilai dari respons login).
2. **JWT Bearer (mobile/API)** — POST \`/api/auth/token\` → akses 30 menit, refresh 30 hari dengan rotasi + deteksi reuse.

Di Swagger UI gunakan tombol **Authorize** dengan access token (skema \`bearerAuth\`). Catatan: request via UI ini tidak membawa CSRF header — jalur cookie untuk 'Try it out' terbatas pada GET; pakai curl untuk jalur web.

## Tanda tangan request (HMAC)
Endpoint pengerjaan ujian & lifecycle quiz dapat mewajibkan header \`x-signature\`, \`x-signature-timestamp\`, \`x-signature-nonce\` (+ opsional \`x-signature-key-id\`). Mode ditegakkan server via env \`SIGNATURE_ENFORCE\` (off|warn|jwt|all). Spec kanonik 'v1' & helper klien: lihat docs/API.md.

## Bentuk respons
Sukses: \`{ "success": true, "data": … , "meta"?: … }\` · Gagal: \`{ "success": false, "error": { "code", "message", "details"? } }\``,
  },
  servers: [{ url: '/', description: 'Instance yang menyajikan halaman ini (dev: http://localhost:3000)' }],
  tags: [
    { name: 'Auth', description: 'Login dua jalur, refresh rotasi, password' },
    { name: 'Dashboard', description: 'Ringkasan beranda sesuai role' },
    { name: 'Users', description: 'Manajemen pengguna (admin) & daftar (guru)' },
    { name: 'Master', description: 'Mata pelajaran & kelas' },
    { name: 'Questions', description: 'Bank soal + import/template' },
    { name: 'Quizzes', description: 'Pengelolaan quiz: CRUD, publish, lifecycle' },
    { name: 'Monitoring', description: 'Live monitoring guru (JSON + SSE)' },
    { name: 'Results', description: 'Hasil, leaderboard, export' },
    { name: 'Student', description: 'Sisi peserta: join, soal, jawaban, pelanggaran, submit, hasil' },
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
              code: { type: 'string', enum: ['VALIDATION_ERROR', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'UNPROCESSABLE', 'RATE_LIMITED', 'SIGNATURE_INVALID', 'PAYLOAD_TOO_LARGE', 'INTERNAL_ERROR'] },
              message: { type: 'string' },
              details: { type: 'object', additionalProperties: true },
            },
          },
        },
      },
      Role: { type: 'string', enum: ['ADMIN', 'TEACHER', 'STUDENT'] },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string' },
          fullName: { type: 'string' },
          role: { $ref: '#/components/schemas/Role' },
          nis: { type: 'string', nullable: true },
          nip: { type: 'string', nullable: true },
          phone: { type: 'string', nullable: true },
          gender: { type: 'string', nullable: true, enum: ['L', 'P', null] },
          avatarUrl: { type: 'string', nullable: true },
          isActive: { type: 'boolean' },
          mustChangePw: { type: 'boolean' },
          lastLoginAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          classrooms: { type: 'array', items: { $ref: '#/components/schemas/ClassroomBrief' } },
        },
      },
      ClassroomBrief: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          gradeLevel: { type: 'integer' },
          academicYear: { type: 'string' },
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
      Subject: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          name: { type: 'string' },
          isActive: { type: 'boolean' },
          _count: { type: 'object', properties: { questions: { type: 'integer' }, quizzes: { type: 'integer' } } },
        },
      },
      Classroom: {
        allOf: [
          { $ref: '#/components/schemas/ClassroomBrief' },
          {
            type: 'object',
            properties: {
              isActive: { type: 'boolean' },
              homeroomTeacher: { type: 'object', nullable: true, properties: { id: { type: 'string' }, fullName: { type: 'string' }, email: { type: 'string' } } },
              _count: { type: 'object', properties: { enrollments: { type: 'integer' } } },
            },
          },
        ],
      },
      QuestionType: { type: 'string', enum: ['MULTIPLE_CHOICE', 'MULTIPLE_ANSWER', 'TRUE_FALSE', 'SHORT_ANSWER'] },
      QuestionListItem: {
        type: 'object',
        description: 'Ringkasan bank soal — TANPA opsi/kunci di list.',
        properties: {
          id: { type: 'string', format: 'uuid' },
          type: { $ref: '#/components/schemas/QuestionType' },
          difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
          gradeLevel: { type: 'integer', nullable: true },
          text: { type: 'string' },
          points: { type: 'integer' },
          tags: { type: 'array', items: { type: 'string' } },
          isActive: { type: 'boolean' },
          subject: { $ref: '#/components/schemas/Subject' },
          createdBy: { type: 'object', properties: { id: { type: 'string' }, fullName: { type: 'string' } } },
          _count: { type: 'object', properties: { options: { type: 'integer' } } },
        },
      },
      QuizStatus: { type: 'string', enum: ['DRAFT', 'SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED'] },
      ParticipantStatus: { type: 'string', enum: ['INVITED', 'JOINED', 'IN_PROGRESS', 'SUBMITTED', 'KICKED', 'DISQUALIFIED', 'ABANDONED'] },
      ViolationCategoryGroup: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['FOCUS', 'NAVIGATION', 'INPUT', 'CAMERA', 'OTHER'] },
          label: { type: 'string' },
          count: { type: 'integer' },
          items: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' }, label: { type: 'string' }, count: { type: 'integer' } } } },
        },
      },
      CreateQuizBody: {
        type: 'object',
        required: ['title', 'scheduledStartAt', 'scheduledEndAt', 'durationMinutes', 'classroomIds'],
        properties: {
          title: { type: 'string', minLength: 3, maxLength: 200 },
          description: { type: 'string', nullable: true, maxLength: 2000 },
          subjectId: { type: 'string', format: 'uuid', nullable: true },
          scheduledStartAt: { type: 'string', format: 'date-time' },
          scheduledEndAt: { type: 'string', format: 'date-time' },
          durationMinutes: { type: 'integer', minimum: 1, maximum: 600 },
          maxViolations: { type: 'integer', minimum: 0, maximum: 100, default: 3, description: '0 = diskualifikasi otomatis dimatikan' },
          autoKickOnMax: { type: 'boolean', default: true },
          shuffleQuestions: { type: 'boolean', default: false },
          shuffleOptions: { type: 'boolean', default: false },
          showResult: { type: 'boolean', default: true },
          passingScore: { type: 'integer', minimum: 0, maximum: 100, default: 70 },
          classroomIds: { type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1 },
          questions: {
            type: 'array',
            default: [],
            items: {
              type: 'object',
              required: ['questionId'],
              properties: {
                questionId: { type: 'string', format: 'uuid' },
                points: { type: 'integer', minimum: 1, maximum: 100, description: 'Override bobot soal; kosong = pakai default' },
              },
            },
          },
        },
      },
      CreateQuestionBody: {
        type: 'object',
        required: ['text', 'type'],
        properties: {
          subjectId: { type: 'string', format: 'uuid', nullable: true },
          type: { $ref: '#/components/schemas/QuestionType' },
          difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'], default: 'MEDIUM' },
          gradeLevel: { type: 'integer', minimum: 1, maximum: 12, nullable: true },
          text: { type: 'string', minLength: 3, maxLength: 5000 },
          imageUrl: { type: 'string', maxLength: 500, nullable: true },
          points: { type: 'integer', minimum: 1, maximum: 100, default: 1 },
          explanation: { type: 'string', maxLength: 5000, nullable: true },
          answerKey: { type: 'string', maxLength: 2000, nullable: true, description: 'SHORT_ANSWER: varian jawaban dipisah |' },
          tags: { type: 'array', items: { type: 'string' } },
          options: {
            type: 'array',
            maxItems: 6,
            items: {
              type: 'object',
              required: ['label', 'text'],
              properties: {
                label: { type: 'string', pattern: '^[A-Ea-e]$' },
                text: { type: 'string', maxLength: 2000 },
                imageUrl: { type: 'string', nullable: true },
                isCorrect: { type: 'boolean' },
              },
            },
          },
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
          }),
        },
      },
    },

    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login jalur web (cookie session + CSRF)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } }, example: { email: 'admin@smpn5.sch.id', password: 'Admin#12345' } } } },
        responses: {
          200: okData('Session dibuat; cookie exam_session diset. Simpan csrfToken untuk request non-GET.', {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              session: { type: 'object', properties: { expiresAt: { type: 'string', format: 'date-time' }, csrfToken: { type: 'string' } } },
            },
          }),
          401: error('UNAUTHORIZED'),
          403: error('FORBIDDEN', 'akun dinonaktifkan'),
          429: error('RATE_LIMITED', '20/IP & 8/akun per 5 menit'),
        },
      },
    },
    '/api/auth/token': {
      post: {
        tags: ['Auth'],
        summary: 'Login jalur mobile/API (access + refresh token)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' }, deviceId: { type: 'string', maxLength: 128 } } }, example: { email: 'siswa20251000@smpn5.sch.id', password: 'Siswa#12345', deviceId: 'android-123' } } } },
        responses: {
          200: okData('Pakai accessToken sebagai Authorization: Bearer; tukar refreshToken di /api/auth/refresh.', {
            type: 'object',
            properties: { user: { $ref: '#/components/schemas/User' }, tokens: { $ref: '#/components/schemas/Tokens' } },
          }),
          401: error('UNAUTHORIZED'),
          403: error('FORBIDDEN', 'akun dinonaktifkan'),
          429: error('RATE_LIMITED'),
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
          200: okData('Pasangan token baru; token lama otomatis dicabut.', { type: 'object', properties: { tokens: { $ref: '#/components/schemas/Tokens' } } }),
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
        responses: { 200: okData('Berhasil keluar', { type: 'object', properties: { message: { type: 'string' } } }) },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Profil pengguna aktif (kedua jalur)',
        responses: { 200: okData('Profil + kelas + strategi auth', { allOf: [{ $ref: '#/components/schemas/User' }, { type: 'object', properties: { mustChangePassword: { type: 'boolean' }, authStrategy: { type: 'string', enum: ['jwt', 'session'] } } }] }), 401: error('UNAUTHORIZED') },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Minta tautan reset (respons selalu generik — anti enumerasi)',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string' } } } } } },
        responses: { 200: okData('Pesan generik', { type: 'object', properties: { message: { type: 'string' } } }), 429: error('RATE_LIMITED', '10/IP & 3/email per 15 menit') },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Pakai token reset — cabut semua session & refresh token user',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['token', 'password'], properties: { token: { type: 'string' }, password: { type: 'string', minLength: 8, maxLength: 72, description: 'wajib memuat huruf + angka' } } } } } },
        responses: { 200: okData('Password diperbarui', { type: 'object', properties: { message: { type: 'string' } } }), 422: error('UNPROCESSABLE', 'token tidak valid/kedaluwarsa/terpakai'), 429: error('RATE_LIMITED') },
      },
    },
    '/api/auth/change-password': {
      post: {
        tags: ['Auth'],
        summary: 'Ganti password sendiri (session lain & refresh token dicabut)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 8 } } } } } },
        responses: { 200: okData('Berhasil', { type: 'object', properties: { message: { type: 'string' } } }), 422: error('UNPROCESSABLE', 'password lama salah / sama dengan lama') },
      },
    },

    '/api/dashboard/overview': {
      get: {
        tags: ['Dashboard'],
        summary: 'Beranda: welcome + statistik + kartu quiz (bentuk ikut role)',
        responses: {
          200: okData('ADMIN: agregat sekolah · TEACHER: hanya data milik sendiri · STUDENT: hanya partisipasi sendiri', { type: 'object', properties: { welcome: { type: 'object' }, stats: { type: 'object' } } }),
          401: error('UNAUTHORIZED'),
        },
      },
    },

    '/api/users': {
      get: {
        tags: ['Users'],
        summary: 'Daftar pengguna (GURU/ADMIN)',
        parameters: [...paginationParams, { name: 'role', in: 'query', schema: { $ref: '#/components/schemas/Role' } }, { name: 'classroomId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'isActive', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } }],
        responses: { 200: paginated('Daftar terpilah', { $ref: '#/components/schemas/User' }) },
      },
      post: {
        tags: ['Users'],
        summary: 'Buat pengguna (ADMIN) — field wajib mengikuti role (discriminated union)',
        requestBody: { required: true, content: { 'application/json': { schema: { oneOf: [
          { type: 'object', required: ['role', 'fullName', 'email', 'nis'], properties: { role: { type: 'string', enum: ['STUDENT'] }, fullName: { type: 'string' }, email: { type: 'string' }, nis: { type: 'string', minLength: 3, maxLength: 30 }, classroomId: { type: 'string', format: 'uuid' }, password: { type: 'string' } }, title: 'Siswa' },
          { type: 'object', required: ['role', 'fullName', 'email', 'nip'], properties: { role: { type: 'string', enum: ['TEACHER', 'ADMIN'] }, fullName: { type: 'string' }, email: { type: 'string' }, nip: { type: 'string', minLength: 3, maxLength: 30 }, password: { type: 'string' } }, title: 'Guru/Admin' },
        ] }, example: { role: 'STUDENT', fullName: 'Andi Pratama', email: 'andi@smpn5.sch.id', nis: '20251234' } } } },
        responses: { 201: created('Terkirim; tanpa password => default = NIS/NIP + wajib ganti', { $ref: '#/components/schemas/User' }), 409: error('CONFLICT', 'email/NIS/NIP sudah terpakai') },
      },
    },
    '/api/users/{id}': {
      get: { tags: ['Users'], summary: 'Detail pengguna (GURU/ADMIN)', parameters: [idPath()], responses: { 200: okData('Detail + summary', { $ref: '#/components/schemas/User' }), 404: error('NOT_FOUND') } },
      patch: {
        tags: ['Users'],
        summary: 'Ubah pengguna (ADMIN) — ganti password/nonaktif ⇒ cabut akses; nis hanya untuk STUDENT, nip tidak untuk STUDENT',
        parameters: [idPath()],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, fullName: { type: 'string' }, phone: { type: 'string', nullable: true }, gender: { type: 'string', enum: ['L', 'P'], nullable: true }, avatarUrl: { type: 'string', nullable: true }, nis: { type: 'string', nullable: true }, nip: { type: 'string', nullable: true }, classroomId: { type: 'string', format: 'uuid', nullable: true }, isActive: { type: 'boolean' }, password: { type: 'string', minLength: 8 } } } } } },
        responses: { 200: okData('Tersimpan', { $ref: '#/components/schemas/User' }), 403: error('FORBIDDEN'), 422: error('VALIDATION_ERROR', 'nis/nip tidak sesuai role'), 409: error('CONFLICT') },
      },
      delete: { tags: ['Users'], summary: 'Nonaktifkan pengguna (ADMIN) — soft delete + cabut semua session/refresh token', parameters: [idPath()], responses: { 200: okData('Dinonaktifkan', { type: 'object' }), 403: error('FORBIDDEN', 'tidak dapat menonaktifkan diri sendiri') } },
    },
    '/api/users/import': {
      post: {
        tags: ['Users'],
        summary: 'Import massal (ADMIN, multipart) — file ≤5MB & ≤5.000 baris; defaultPassword lewat FIELD body, bukan URL',
        parameters: [{ name: 'role', in: 'query', required: true, schema: { $ref: '#/components/schemas/Role' } }, { name: 'upsert', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'false' } }],
        requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary', description: 'CSV/XLSX — kolom: nama, email, nis|nip, [password], [jenis_kelamin], [telepon], [kelas]' }, defaultPassword: { type: 'string', description: 'opsional; divalidasi kebijakan password' } } } } } },
        responses: {
          200: okData('Rincian per baris; kolom password pada baris gagal diraedaksi', { type: 'object', properties: { totalRows: { type: 'integer' }, successRows: { type: 'integer' }, failedRows: { type: 'integer' }, errors: { type: 'array', maxItems: 201, items: { type: 'object', properties: { row: { type: 'integer' }, message: { type: 'string' }, data: { type: 'object', additionalProperties: true } } } }, importJobId: { type: 'string' } } }),
        },
      },
    },
    '/api/users/template': {
      get: { tags: ['Users'], summary: 'Unduh template import (ADMIN)', parameters: [{ name: 'role', in: 'query', schema: { $ref: '#/components/schemas/Role' } }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } }], responses: { 200: { description: 'Berkas biner (Content-Disposition: attachment)' } } },
    },

    '/api/subjects': {
      get: { tags: ['Master'], summary: 'Daftar mata pelajaran (GURU/ADMIN)', parameters: paginationParams, responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/Subject' }) } },
      post: { tags: ['Master'], summary: 'Tambah mapel (ADMIN)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['code', 'name'], properties: { code: { type: 'string', maxLength: 20 }, name: { type: 'string', maxLength: 100 } } } } } }, responses: { 201: created('Terkirim', { $ref: '#/components/schemas/Subject' }), 409: error('CONFLICT', 'kode duplikat') } },
    },
    '/api/subjects/{id}': {
      get: { tags: ['Master'], summary: 'Detail mapel (GURU/ADMIN)', parameters: [idPath('UUID mapel')], responses: { 200: okData('Detail', { $ref: '#/components/schemas/Subject' }), 404: error('NOT_FOUND') } },
      patch: { tags: ['Master'], summary: 'Ubah mapel (ADMIN)', parameters: [idPath()], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' }, isActive: { type: 'boolean' } } } } } }, responses: { 200: okData('Tersimpan', { $ref: '#/components/schemas/Subject' }) } },
      delete: { tags: ['Master'], summary: 'Nonaktifkan mapel (ADMIN; soft delete)', parameters: [idPath()], responses: { 200: okData('Dinonaktifkan', { type: 'object' }) } },
    },

    '/api/classrooms': {
      get: { tags: ['Master'], summary: 'Daftar kelas (GURU/ADMIN) + jumlah siswa + wali', parameters: paginationParams, responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/Classroom' }) } },
      post: { tags: ['Master'], summary: 'Tambah kelas (ADMIN) — homeroomId wajib role TEACHER', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'gradeLevel', 'academicYear'], properties: { name: { type: 'string', maxLength: 50 }, gradeLevel: { type: 'integer', minimum: 1, maximum: 12 }, academicYear: { type: 'string', example: '2025/2026' }, homeroomId: { type: 'string', format: 'uuid', nullable: true } } } } } }, responses: { 201: created('Terkirim', { $ref: '#/components/schemas/Classroom' }), 409: error('CONFLICT', 'name+tahun ajaran duplikat'), 422: error('UNPROCESSABLE', 'wali bukan guru') } },
    },
    '/api/classrooms/{id}': {
      get: { tags: ['Master'], summary: 'Detail kelas (GURU/ADMIN)', parameters: [idPath('UUID kelas')], responses: { 200: okData('Detail + daftar siswa', { $ref: '#/components/schemas/Classroom' }) } },
      patch: { tags: ['Master'], summary: 'Ubah kelas (ADMIN)', parameters: [idPath()], responses: { 200: okData('Tersimpan', { $ref: '#/components/schemas/Classroom' }) } },
      delete: { tags: ['Master'], summary: 'Nonaktifkan kelas (ADMIN) — ditolak bila masih target quiz SCHEDULED/ONGOING', parameters: [idPath()], responses: { 200: okData('Dinonaktifkan', { type: 'object' }), 409: error('CONFLICT') } },
    },
    '/api/classrooms/{id}/students': {
      get: { tags: ['Master'], summary: 'Daftar siswa kelas (GURU/ADMIN)', parameters: [idPath()], responses: { 200: okData('Daftar', { type: 'array', items: { $ref: '#/components/schemas/User' } }) } },
      post: { tags: ['Master'], summary: 'Daftarkan siswa (ADMIN) — semua id wajib role STUDENT; idempoten', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['studentIds'], properties: { studentIds: { type: 'array', items: { type: 'string', format: 'uuid' } } } } } } }, responses: { 200: okData('Didaftarkan', { type: 'object' }), 422: error('UNPROCESSABLE', 'id bukan siswa') } },
      delete: { tags: ['Master'], summary: 'Keluarkan siswa (ADMIN)', parameters: [idPath()], responses: { 200: okData('Dikeluarkan', { type: 'object' }) } },
    },

    '/api/questions': {
      get: {
        tags: ['Questions'],
        summary: 'Daftar bank soal (GURU/ADMIN) — list tidak memuat opsi/kunci',
        parameters: [...paginationParams, { name: 'subjectId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'type', in: 'query', schema: { $ref: '#/components/schemas/QuestionType' } }, { name: 'difficulty', in: 'query', schema: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] } }],
        responses: { 200: paginated('Daftar', { $ref: '#/components/schemas/QuestionListItem' }) },
      },
      post: { tags: ['Questions'], summary: 'Buat soal + opsi (GURU/ADMIN). Aturan: PG/TF tepat 1 benar; MULTIPLE_ANSWER ≥2; SHORT_ANSWER pakai answerKey, tanpa opsi', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuestionBody' }, example: { subjectId: '…', type: 'MULTIPLE_CHOICE', difficulty: 'MEDIUM', gradeLevel: 7, text: 'Hasil dari 15 + 27 adalah …', points: 1, options: [{ label: 'A', text: '32', isCorrect: false }, { label: 'B', text: '42', isCorrect: true }] } } } }, responses: { 201: created('Terkirim (detail lengkap)', { type: 'object' }), 422: error('VALIDATION_ERROR') } },
    },
    '/api/questions/{id}': {
      get: { tags: ['Questions'], summary: 'Detail soal termasuk kunci (GURU/ADMIN — siswa tidak bisa mencapai)', parameters: [idPath('UUID soal')], responses: { 200: okData('Detail', { type: 'object' }), 403: error('FORBIDDEN') } },
      put: { tags: ['Questions'], summary: 'Ganti soal (pemilik/ADMIN) — 409 bila dipakai quiz ONGOING; opsi di-replace', parameters: [idPath()], responses: { 200: okData('Tersimpan', { type: 'object' }), 409: error('CONFLICT') } },
      delete: { tags: ['Questions'], summary: 'Nonaktifkan/hapus soal (pemilik/ADMIN) — soft bila direferensi', parameters: [idPath()], responses: { 200: okData('Selesai', { type: 'object' }) } },
    },
    '/api/questions/import': {
      post: { tags: ['Questions'], summary: 'Import soal (GURU/ADMIN, multipart) — kolom: mapel, type, difficulty, text, points, opsi_a..opsi_e, jawaban_benar, penjelasan, tags', requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }, responses: { 200: okData('Outcome import (redaksi berlaku)', { type: 'object' }) } },
    },
    '/api/questions/template': {
      get: { tags: ['Questions'], summary: 'Unduh template import soal (GURU/ADMIN)', parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } }], responses: { 200: { description: 'Berkas biner' } } },
    },

    '/api/quizzes': {
      get: {
        tags: ['Quizzes'],
        summary: 'Daftar quiz — TEACHER dipaksakan scope miliknya sendiri (query createdById tidak bisa menimpa); ADMIN bebas',
        parameters: [...paginationParams, { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/QuizStatus' } }, { name: 'subjectId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'classroomId', in: 'query', schema: { type: 'string', format: 'uuid' } }, { name: 'createdById', in: 'query', description: 'HANYA berlaku untuk ADMIN', schema: { type: 'string', format: 'uuid' } }, { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } }],
        responses: { 200: paginated('Daftar; tiap item membawa effectiveStatus (terkoreksi jadwal)', { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, status: { $ref: '#/components/schemas/QuizStatus' }, effectiveStatus: { $ref: '#/components/schemas/QuizStatus' }, joinCode: { type: 'string' }, scheduledStartAt: { type: 'string' }, scheduledEndAt: { type: 'string' }, durationMinutes: { type: 'integer' }, maxViolations: { type: 'integer' }, questionCount: { type: 'integer' }, participantCount: { type: 'integer' }, classrooms: { type: 'array', items: { $ref: '#/components/schemas/ClassroomBrief' } } } }) },
      },
      post: { tags: ['Quizzes'], summary: 'Buat quiz (GURU/ADMIN) — lahir sebagai DRAFT; publikasi terpisah. Durasi harus ≤ rentang jadwal (422)', requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuizBody' } } } }, responses: { 201: created('Draft dibuat', { type: 'object' }), 422: error('UNPROCESSABLE', 'kelas/soal tidak valid atau durasi melebihi jadwal') } },
    },
    '/api/quizzes/{id}': {
      get: { tags: ['Quizzes'], summary: 'Detail quiz + soal lengkap dengan kunci (pemilik/ADMIN)', parameters: [idPath('UUID quiz')], responses: { 200: okData('Detail', { type: 'object' }), 403: error('FORBIDDEN', 'bukan pemilik') } },
      patch: { tags: ['Quizzes'], summary: 'Ubah quiz (pemilik/ADMIN) — ditolak 409 saat ONGOING/COMPLETED; classroomIds divalidasi ada & aktif; bentrok jadwal diverifikasi ulang', parameters: [idPath()], requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateQuizBody' } } } }, responses: { 200: okData('Tersimpan', { type: 'object' }), 409: error('CONFLICT') } },
      delete: { tags: ['Quizzes'], summary: 'Hapus (DRAFT tanpa peserta) atau batalkan (COMPLETED→CANCELLED) — pemilik/ADMIN', parameters: [idPath()], responses: { 200: okData('{ cancelled: true|false }', { type: 'object' }), 409: error('CONFLICT', 'quiz masih ONGOING') } },
    },
    '/api/quizzes/{id}/questions': {
      get: { tags: ['Quizzes'], summary: 'Susunan soal quiz (pemilik/ADMIN)', parameters: [idPath()], responses: { 200: okData('Susunan', { type: 'object', properties: { questions: { type: 'array', items: { type: 'object' } }, totalQuestions: { type: 'integer' }, totalPoints: { type: 'integer' } } }) } },
      put: { tags: ['Quizzes'], summary: 'Replace-all susunan + bobot (pemilik/ADMIN) — 409 saat terkunci; duplikat soal 422', parameters: [idPath()], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['questions'], properties: { questions: { type: 'array', minItems: 1, items: { type: 'object', required: ['questionId'], properties: { questionId: { type: 'string', format: 'uuid' }, points: { type: 'integer', minimum: 1, maximum: 100 } } } } } } } } }, responses: { 200: okData('Tersimpan', { type: 'object' }), 409: error('CONFLICT') } },
    },
    '/api/quizzes/{id}/publish': {
      post: { tags: ['Quizzes'], summary: 'DRAFT → SCHEDULED (pemilik/ADMIN) — validasi ulang kelengkapan & bentrok; materialisasi peserta INVITED', parameters: [idPath()], responses: { 200: okData('Terjadwal', { type: 'object', properties: { message: { type: 'string' }, status: { type: 'string' }, invitedParticipants: { type: 'integer' } } }), 409: error('CONFLICT', 'sudah dipublikasikan / bentrok jadwal + details.conflicts'), 422: error('UNPROCESSABLE', 'belum ada soal/kelas, jadwal lewat') } },
    },
    '/api/quizzes/{id}/start': {
      post: { tags: ['Quizzes'], summary: 'Mulai ujian (pemilik/ADMIN) — semua JOINED → IN_PROGRESS atomik dengan deadline per peserta', parameters: [idPath()], responses: { 200: okData('Berjalan', { type: 'object', properties: { message: { type: 'string' }, status: { type: 'string', enum: ['ONGOING'] }, startedAt: { type: 'string' }, deadlineAt: { type: 'string' }, startedParticipants: { type: 'integer' } } }), 409: error('CONFLICT', 'status bukan SCHEDULED') } },
    },
    '/api/quizzes/{id}/end': {
      post: { tags: ['Quizzes'], summary: 'Akhiri & kunci nilai (pemilik/ADMIN) — IN_PROGRESS/JOINED → ABANDONED dengan nilai tersimpan', parameters: [idPath()], responses: { 200: okData('Selesai', { type: 'object', properties: { message: { type: 'string' }, status: { type: 'string', enum: ['COMPLETED'] }, endedAt: { type: 'string' }, autoClosedParticipants: { type: 'integer' } } }), 409: error('CONFLICT') } },
    },
    '/api/quizzes/{id}/waiting-room': {
      get: {
        tags: ['Monitoring'],
        summary: 'Daftar hadir/belum + joinCode + canStart (pemilik/ADMIN; didesain untuk polling)',
        parameters: [idPath()],
        responses: {
          200: okData('Waiting room', {
            type: 'object',
            properties: {
              summary: { type: 'object', properties: { invited: { type: 'integer' }, joined: { type: 'integer' }, missing: { type: 'integer' }, canStart: { type: 'boolean' } } },
              joinCode: { type: 'string' },
              participants: { type: 'array', items: { type: 'object' } },
            },
          }),
        },
      },
    },
    '/api/quizzes/{id}/monitor': {
      get: {
        tags: ['Monitoring'],
        summary: 'Tabel live per peserta (pemilik/ADMIN) — satu groupBy agregat, query konstan; menutup peserta expired sebelum menyusun tabel',
        parameters: [idPath()],
        responses: {
          200: okData('Baris peserta + summary agregat', {
            type: 'object',
            properties: {
              quiz: { type: 'object' },
              summary: { type: 'object', properties: { total: { type: 'integer' }, inProgress: { type: 'integer' }, submitted: { type: 'integer' }, kicked: { type: 'integer' }, notJoined: { type: 'integer' }, totalAlerts: { type: 'integer' }, flagged: { type: 'integer' } } },
              participants: { type: 'array', items: { type: 'object', properties: { participantId: { type: 'string' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, score: { type: 'number' }, answeredCount: { type: 'integer' }, totalQuestions: { type: 'integer' }, progressPercent: { type: 'integer' }, totalAlerts: { type: 'integer' }, violationCategories: { type: 'array', items: { $ref: '#/components/schemas/ViolationCategoryGroup' } }, remainingSeconds: { type: 'integer', nullable: true }, isStale: { type: 'boolean' }, canKick: { type: 'boolean' } } } },
              serverTime: { type: 'string' },
            },
          }),
          429: error('RATE_LIMITED', '120/menit/guru — pakai SSE'),
        },
      },
    },
    '/api/quizzes/{id}/monitor/stream': {
      get: {
        tags: ['Monitoring'],
        summary: 'SSE live (pemilik/ADMIN) — event: participant.joined/started/submitted/kicked/disqualified/heartbeat, violation.recorded, quiz.started/ended; keep-alive comment tiap 20 dtk',
        parameters: [idPath()],
        responses: {
          200: { description: 'text/event-stream — kerangka SSE: `event: <tipe>\\ndata: <json>\\n\\n`', content: { 'text/event-stream': { schema: { type: 'string' } } } },
          422: error('UNPROCESSABLE', 'kap 12 stream aktif per quiz penuh'),
          429: error('RATE_LIMITED', '10 koneksi baru/user/5 menit'),
        },
      },
    },
    '/api/quizzes/{id}/participants/{participantId}': {
      get: { tags: ['Monitoring'], summary: 'Detail satu peserta: identitas, hasil, kategori + linimasa pelanggaran, jawaban (pemilik/ADMIN; keanggotaan quiz diverifikasi dua arah)', parameters: [idPath(), participantPath], responses: { 200: okData('Detail peserta', { type: 'object', properties: { participant: { type: 'object' }, result: { type: 'object' }, violations: { type: 'object', properties: { total: { type: 'integer' }, categories: { type: 'array', items: { $ref: '#/components/schemas/ViolationCategoryGroup' } }, timeline: { type: 'array', items: { type: 'object' } } } }, answers: { type: 'array', items: { type: 'object' } } } }), 404: error('NOT_FOUND', 'peserta bukan milik quiz ini') } },
    },
    '/api/quizzes/{id}/participants/{participantId}/kick': {
      post: { tags: ['Monitoring'], summary: 'Keluarkan peserta (pemilik/ADMIN) — atomik; sudah terminal ⇒ 409 dengan status sebenarnya, tidak ada event palsu', parameters: [idPath(), participantPath], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', minLength: 3, maxLength: 255 } } } } } }, responses: { 200: okData('Peserta KICKED', { type: 'object' }), 409: error('CONFLICT') } },
    },
    '/api/quizzes/{id}/results': {
      get: { tags: ['Results'], summary: 'Statistik + leaderboard (pemilik/ADMIN) — skor sama ⇒ submit lebih cepat di atas; tanpa kunci jawaban', parameters: [idPath()], responses: { 200: okData('Hasil', { type: 'object', properties: { quiz: { type: 'object' }, statistics: { type: 'object' }, leaderboard: { type: 'array', items: { type: 'object', properties: { rank: { type: 'integer' }, score: { type: 'number' }, totalAlerts: { type: 'integer' }, violationCategories: { type: 'array', items: { $ref: '#/components/schemas/ViolationCategoryGroup' } } } } } } }) } },
    },
    '/api/quizzes/{id}/export': {
      get: { tags: ['Results'], summary: 'Unduh hasil (pemilik/ADMIN) — xlsx multi-sheet; csv hanya sheet Hasil dengan guard formula injection', parameters: [idPath(), { name: 'format', in: 'query', schema: { type: 'string', enum: ['xlsx', 'csv'], default: 'xlsx' } }, { name: 'includeViolations', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'true' } }, { name: 'includeAnswers', in: 'query', schema: { type: 'string', enum: ['true', 'false'], default: 'false' } }], responses: { 200: { description: 'Berkas biner; audit quiz.export dicatat', content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } }, 'text/csv': { schema: { type: 'string', format: 'binary' } } } }, 429: error('RATE_LIMITED', '20/user/15 menit') } },
    },

    '/api/student/quizzes': {
      get: { tags: ['Student'], summary: 'Daftar quiz siswa ini + saran action (JOIN|CONTINUE|VIEW_RESULT|LOCKED) — DRAFT tidak pernah keluar', parameters: paginationParams, responses: { 200: paginated('Daftar', { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, status: { $ref: '#/components/schemas/QuizStatus' }, action: { type: 'string', enum: ['JOIN', 'CONTINUE', 'VIEW_RESULT', 'LOCKED'] }, participation: { type: 'object', nullable: true, description: 'skor disembunyikan bila showResult mati atau belum selesai' } } }) } },
    },
    '/api/student/quizzes/join': {
      post: {
        tags: ['Student'],
        summary: 'Masuk via kode join (SISWA) — wajib kelas target; terlambat saat ONGOING langsung IN_PROGRESS dengan deadline dipotong scheduledEndAt; signature dapat diwajibkan (mode jwt/all)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['joinCode'], properties: { joinCode: { type: 'string', minLength: 4, maxLength: 10, description: 'case-insensitive' }, deviceId: { type: 'string', maxLength: 128 } } }, example: { joinCode: 'K7M2QP' } } } },
        responses: {
          200: okData('Peserta terdaftar', { type: 'object', properties: { participantId: { type: 'string' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, deadlineAt: { type: 'string', nullable: true }, remainingSeconds: { type: 'integer', nullable: true }, totalViolations: { type: 'integer' }, quiz: { type: 'object' }, serverTime: { type: 'string' } } }),
          403: error('FORBIDDEN', 'bukan siswa di kelas target'),
          404: error('NOT_FOUND', 'kode tidak ditemukan'),
          409: error('CONFLICT', 'sudah selesai/dikeluarkan'),
          422: error('UNPROCESSABLE', 'DRAFT / sudah berakhir / jadwal lewat'),
          429: error('RATE_LIMITED', '15/siswa/5 menit — anti-sweep kode'),
        },
      },
    },
    '/api/student/participants/{participantId}/questions': {
      get: { tags: ['Student'], summary: 'Soal pengerjaan (SISWA, milik sendiri) — tanpa isCorrect/answerKey/explanation; urutan terkunci per peserta (questionOrder)', parameters: [participantPath], responses: { 200: okData('Payload soal', { type: 'object', properties: { questions: { type: 'array', items: { type: 'object', properties: { number: { type: 'integer' }, quizQuestionId: { type: 'string' }, questionId: { type: 'string' }, type: { $ref: '#/components/schemas/QuestionType' }, text: { type: 'string' }, points: { type: 'integer' }, options: { type: 'array', items: { type: 'object' } }, savedAnswer: { type: 'object', nullable: true } } } }, remainingSeconds: { type: 'integer', nullable: true }, answeredCount: { type: 'integer' }, totalQuestions: { type: 'integer' } } }), 422: error('UNPROCESSABLE', 'belum dimulai / waktu habis') } },
    },
    '/api/student/participants/{participantId}/answers': {
      post: {
        tags: ['Student'],
        summary: 'Autosave (SISWA) — upsert idempoten ≤200; dinilai server-side; guard atomik menolak tulis bila sesi terminal; skor berjalan dibatasi recompute 1×/12 dtk',
        parameters: [participantPath],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['answers'], properties: { answers: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'object', required: ['questionId'], properties: { questionId: { type: 'string', format: 'uuid' }, selectedOptionId: { type: 'string', format: 'uuid', nullable: true }, selectedOptionIds: { type: 'array', maxItems: 6, items: { type: 'string', format: 'uuid' } }, textAnswer: { type: 'string', maxLength: 2000, nullable: true }, isFlagged: { type: 'boolean', default: false }, timeSpentSeconds: { type: 'integer', minimum: 0, maximum: 86400, default: 0 } } } } } }, example: { answers: [{ questionId: '…', selectedOptionId: '…' }] } } } },
        responses: { 200: okData('Tersimpan + yang ditolak per item', { type: 'object', properties: { saved: { type: 'integer' }, rejected: { type: 'array', items: { type: 'object' } }, answeredCount: { type: 'integer' }, remainingSeconds: { type: 'integer', nullable: true } } }), 401: error('SIGNATURE_INVALID', 'bila mode jwt/all tanpa tanda tangan'), 422: error('UNPROCESSABLE', 'sesi ditutup/waktu habis'), 429: error('RATE_LIMITED', '30/menit/peserta') },
      },
    },
    '/api/student/participants/{participantId}/violations': {
      post: {
        tags: ['Student'],
        summary: 'Rekam pelanggaran (SISWA) — tunggal/batch ≤50; metadata ≤20 kunci/2KB primitif; screenshotUrl http/https; detectedAt dipangkas ke jendela sesi; dapat memicu auto-disqualify',
        parameters: [participantPath],
        requestBody: { required: true, content: { 'application/json': { schema: { oneOf: [
          { type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['TAB_SWITCH', 'WINDOW_BLUR', 'FULLSCREEN_EXIT', 'PAGE_RELOAD', 'PAGE_LEAVE_ATTEMPT', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'RIGHT_CLICK', 'DEVTOOLS_OPEN', 'PRINT_SCREEN', 'FACE_NOT_DETECTED', 'MULTIPLE_FACES', 'CAMERA_BLOCKED', 'NETWORK_DISCONNECT', 'OTHER'] }, severity: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] }, durationMs: { type: 'integer', minimum: 0, maximum: 86400000 }, metadata: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] } }, screenshotUrl: { type: 'string', format: 'uri' }, detectedAt: { type: 'string', format: 'date-time' } }, title: 'Tunggal' },
          { type: 'object', required: ['violations'], properties: { violations: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object' } } }, title: 'Batch' },
        ] }, example: { type: 'TAB_SWITCH', durationMs: 4200 } } } },
        responses: { 200: okData('Rekor + toleransi', { type: 'object', properties: { recorded: { type: 'integer' }, totalViolations: { type: 'integer' }, maxViolations: { type: 'integer' }, remainingAllowance: { type: 'integer', nullable: true }, warningLevel: { type: 'string', enum: ['NORMAL', 'FINAL_WARNING', 'EXCEEDED'] }, disqualified: { type: 'boolean' }, message: { type: 'string', nullable: true } } }), 429: error('RATE_LIMITED', '120/menit/peserta') },
      },
    },
    '/api/student/participants/{participantId}/heartbeat': {
      post: { tags: ['Student'], summary: 'Heartbeat (SISWA, saran tiap 15 dtk) — sinkron sisa waktu server; menutup sesi ABANDONED saat deadline lewat (event hanya bila transisi nyata)', parameters: [participantPath], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { currentQuestionIndex: { type: 'integer', minimum: 0 } } }, example: { currentQuestionIndex: 0 } } } }, responses: { 200: okData('Status sesi', { type: 'object', properties: { status: { $ref: '#/components/schemas/ParticipantStatus' }, active: { type: 'boolean' }, remainingSeconds: { type: 'integer' }, totalViolations: { type: 'integer' }, maxViolations: { type: 'integer' }, serverTime: { type: 'string' } } }), 429: error('RATE_LIMITED', '30/menit/peserta') } },
    },
    '/api/student/participants/{participantId}/submit': {
      post: {
        tags: ['Student'],
        summary: 'Kumpulkan (SISWA) — jawaban terakhir boleh disertakan & tetap diterima walau telat (=> ABANDONED); finalize atomik, skor terkunci',
        parameters: [participantPath],
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { answers: { type: 'array', maxItems: 200, items: { type: 'object' } }, reason: { type: 'string', enum: ['MANUAL', 'TIMEOUT'], default: 'MANUAL' } } } } } },
        responses: { 200: okData('Ter-submit; result=null bila guru mematikan showResult', { type: 'object', properties: { participantId: { type: 'string' }, status: { $ref: '#/components/schemas/ParticipantStatus' }, submittedAt: { type: 'string' }, totalViolations: { type: 'integer' }, message: { type: 'string' }, result: { type: 'object', nullable: true } } }), 409: error('CONFLICT', 'sudah dikumpulkan/ditutup'), 422: error('UNPROCESSABLE', 'belum dimulai') },
      },
    },
    '/api/student/participants/{participantId}/result': {
      get: {
        tags: ['Student'],
        summary: 'Hasil milik siswa — gerbang 3 lapis: selesai → showResult guru → kunci/pembahasan hanya keluar bila quiz COMPLETED/jadwal lewat (anti bocor saat ONGOING)',
        parameters: [participantPath],
        responses: {
          200: okData('Bila quiz masih live: review=null, message menjelaskan', {
            type: 'object',
            properties: {
              status: { $ref: '#/components/schemas/ParticipantStatus' },
              violations: { type: 'object' },
              result: { type: 'object', nullable: true },
              review: { type: 'array', nullable: true, items: { type: 'object' } },
            },
          }),
          403: error('FORBIDDEN', 'hasil milik peserta lain'),
          422: error('UNPROCESSABLE', 'belum mengumpulkan'),
        },
      },
    },

    '/api/docs/openapi.json': {
      get: { tags: ['Utility'], summary: 'Dokumen OpenAPI 3.0 mentah (spek ini sendiri)', security: [], responses: { 200: { description: 'JSON spek', content: { 'application/json': { schema: { type: 'object' } } } } } },
    },
  },
};

export type OpenApiSpec = typeof openApiSpec;
