import { prisma } from '../prisma';
import { subscribe, type MonitorEvent } from './event-bus';

/**
 * Hub realtime Waiting Room (SSE) - pengganti polling 5 detik.
 *
 * Satu `Room` per quiz per proses. Room memegang SATU listener event-bus
 * (bukan satu per koneksi) dan SATU snapshot ter-cache, sehingga biaya DB
 * bergantung pada jumlah PERUBAHAN, bukan jumlah siswa yang menonton:
 *
 *   - Siswa : `snapshot` ringkas (quiz + counts + preview peserta yang sudah
 *             join). Dihitung sekali, di-serialize sekali, ditulis ke semua
 *             koneksi. Trailing-debounce agar burst join (ratusan siswa
 *             membuka tautan bersamaan) hanya memicu ~1 recompute/detik.
 *   - Guru  : `snapshot` penuh saat connect/reconnect (menggantikan state,
 *             jadi tidak ada duplikasi/kehilangan), lalu `delta` (upsert per
 *             id + counts) yang di-batch dalam satu query.
 *
 * Semantik state-based (bukan log event): setiap koneksi baru selalu diawali
 * snapshot, jadi tidak diperlukan Last-Event-ID/replay. Pesan Pub/Sub yang
 * hilang (Redis mati / multi-instance tanpa Redis) ditutup oleh reconcile
 * berkala.
 */

export const STUDENT_PREVIEW_LIMIT = 8;
const STUDENT_DEBOUNCE_MS = 800;
const TEACHER_DEBOUNCE_MS = 400;
const HEARTBEAT_MS = 20_000;
const RECONCILE_MS = 30_000;
const MAX_CACHE_AGE_MS = RECONCILE_MS;

const WAITING_EVENTS = new Set<MonitorEvent['type']>([
  'participant.joined',
  'participant.started',
  'participant.submitted',
  'participant.kicked',
  'participant.terminated',
  'quiz.started',
  'quiz.ended',
]);
const QUIZ_LEVEL_EVENTS = new Set<MonitorEvent['type']>(['quiz.started', 'quiz.ended']);

const encoder = new TextEncoder();
const KEEPALIVE = encoder.encode(': keep-alive\n\n');

export function frame(event: string, data: string): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${data}\n\n`);
}

/** Antrean tulis maksimum (chunk) sebelum klien lambat diputus. */
const MAX_QUEUED_CHUNKS = 4;
/** Umur maksimum stream (ms) dengan jitter, agar reconnect tidak serentak. */
export function streamLifetimeMs(): number {
  return 15 * 60_000 + Math.floor(Math.random() * 120_000);
}

/**
 * Bungkus attach/detach hub menjadi Response SSE. Cleanup idempoten: dipicu
 * abort klien, penutupan oleh hub (kedaluwarsa/lambat/diganti), atau error.
 */
export async function sseResponse(
  request: Request,
  attach: (sink: StreamSink) => Promise<void>,
  detach: (sink: StreamSink) => void,
): Promise<Response> {
  let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;

  const sink: StreamSink = {
    expiresAt: Date.now() + streamLifetimeMs(),
    write(bytes) {
      if (closed) return false;
      const desired = controllerRef.desiredSize;
      if (desired !== null && desired < -MAX_QUEUED_CHUNKS) return false;
      controllerRef.enqueue(bytes);
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      detach(sink);
      try {
        controllerRef.close();
      } catch {
        // stream sudah ditutup klien
      }
    },
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      controller.enqueue(encoder.encode('retry: 5000\n\n'));
    },
    cancel() {
      if (closed) return;
      closed = true;
      detach(sink);
    },
  });
  request.signal.addEventListener('abort', () => sink.close());

  try {
    await attach(sink);
  } catch (error) {
    sink.close();
    throw error;
  }

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

/** Tujuan tulis satu koneksi SSE. `write` false = koneksi mati/lambat. */
export interface StreamSink {
  write(bytes: Uint8Array): boolean;
  close(): void;
  /** epoch ms; setelah ini hub menutup stream agar klien reconnect + auth ulang. */
  expiresAt: number;
}

export interface StudentSnapshot {
  quiz: { id: number; title: string; status: string; scheduledStartAt: Date; scheduledEndAt: Date };
  counts: { joined: number; total: number };
  /** Hanya peserta yang SUDAH bergabung, urut nama - cukup untuk avatar UI. */
  participants: { name: string; joined: true }[];
}

export async function loadStudentSnapshot(quizId: number): Promise<StudentSnapshot | null> {
  const [quiz, total, joined, preview] = await Promise.all([
    prisma.quiz.findUnique({
      where: { id: quizId },
      select: { id: true, title: true, status: true, scheduledStartAt: true, scheduledEndAt: true },
    }),
    prisma.quizParticipant.count({ where: { quizId } }),
    prisma.quizParticipant.count({ where: { quizId, joinedAt: { not: null } } }),
    prisma.quizParticipant.findMany({
      where: { quizId, joinedAt: { not: null } },
      select: { user: { select: { name: true } } },
      orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
      take: STUDENT_PREVIEW_LIMIT,
    }),
  ]);
  if (!quiz) return null;
  return {
    quiz,
    counts: { joined, total },
    participants: preview.map((row) => ({ name: row.user.name, joined: true as const })),
  };
}

const participantFields = {
  id: true,
  status: true,
  joinedAt: true,
  classId: true,
  user: { select: { id: true, name: true, username: true, avatarUrl: true } },
} as const;

export async function loadTeacherSnapshot(quizId: number) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: { id: true, title: true, status: true, scheduledStartAt: true, scheduledEndAt: true, createdBy: true },
  });
  if (!quiz) return null;
  const [participants, counts] = await Promise.all([
    prisma.quizParticipant.findMany({ where: { quizId }, select: participantFields, orderBy: { id: 'asc' } }),
    countsByStatus(quizId),
  ]);
  return {
    quiz,
    counts: { ...counts, total: participants.length },
    participants: participants.map((p) => ({
      id: p.id,
      status: p.status,
      joinedAt: p.joinedAt,
      classId: p.classId,
      user: p.user,
    })),
  };
}

async function countsByStatus(quizId: number) {
  const rows = (await prisma.quizParticipant.groupBy({
    by: ['status'],
    where: { quizId },
    _count: true,
    orderBy: { status: 'asc' },
  })) as unknown as Array<{ status: string; _count: number }>;
  const of = (status: string) => rows.find((row) => row.status === status)?._count ?? 0;
  const total = rows.reduce((sum, row) => sum + row._count, 0);
  return { invited: of('invited'), joined: of('joined'), inProgress: of('in_progress'), total };
}

interface Room {
  quizId: number;
  students: Map<number, StreamSink>;
  teachers: Set<StreamSink>;
  unsubscribe: () => void;
  heartbeat: ReturnType<typeof setInterval>;
  reconcile: ReturnType<typeof setInterval>;
  // cache snapshot siswa
  studentJson: string | null;
  studentFrame: Uint8Array | null;
  computedAt: number;
  dirty: boolean;
  computing: Promise<void> | null;
  studentTimer: ReturnType<typeof setTimeout> | null;
  // antrean delta guru
  pendingIds: Set<number>;
  teacherFull: boolean;
  teacherTimer: ReturnType<typeof setTimeout> | null;
}

const globalForHub = globalThis as unknown as { __waitingRooms?: Map<number, Room> };
const rooms: Map<number, Room> = (globalForHub.__waitingRooms ??= new Map());

export function waitingRoomStats() {
  let students = 0;
  let teachers = 0;
  for (const room of rooms.values()) {
    students += room.students.size;
    teachers += room.teachers.size;
  }
  return { rooms: rooms.size, students, teachers };
}

export function studentStreamCount(quizId: number): number {
  return rooms.get(quizId)?.students.size ?? 0;
}

export function teacherStreamCount(quizId: number): number {
  return rooms.get(quizId)?.teachers.size ?? 0;
}

function getRoom(quizId: number): Room {
  const existing = rooms.get(quizId);
  if (existing) return existing;

  const room: Room = {
    quizId,
    students: new Map(),
    teachers: new Set(),
    unsubscribe: () => undefined,
    heartbeat: setInterval(() => tick(room), HEARTBEAT_MS),
    reconcile: setInterval(() => void reconcile(room), RECONCILE_MS),
    studentJson: null,
    studentFrame: null,
    computedAt: 0,
    dirty: true,
    computing: null,
    studentTimer: null,
    pendingIds: new Set(),
    teacherFull: false,
    teacherTimer: null,
  };
  room.heartbeat.unref?.();
  room.reconcile.unref?.();
  room.unsubscribe = subscribe(quizId, (event) => onEvent(room, event));
  rooms.set(quizId, room);
  return room;
}

function maybeDispose(room: Room) {
  if (room.students.size > 0 || room.teachers.size > 0) return;
  clearInterval(room.heartbeat);
  clearInterval(room.reconcile);
  if (room.studentTimer) clearTimeout(room.studentTimer);
  if (room.teacherTimer) clearTimeout(room.teacherTimer);
  room.unsubscribe();
  rooms.delete(room.quizId);
}

/** Tulis ke satu sink; koneksi yang gagal/lambat/kedaluwarsa ditutup. */
function safeWrite(sink: StreamSink, bytes: Uint8Array): boolean {
  try {
    if (sink.write(bytes)) return true;
  } catch {
    // jatuh ke close
  }
  try {
    sink.close();
  } catch {
    // sudah tertutup
  }
  return false;
}

/** Heartbeat + penutupan stream yang sudah melewati umur maksimum. */
function tick(room: Room) {
  const now = Date.now();
  for (const sink of [...room.students.values(), ...room.teachers]) {
    if (sink.expiresAt <= now) {
      safeWrite(sink, frame('reconnect', '{}'));
      try {
        sink.close();
      } catch {
        // sudah tertutup
      }
    } else {
      safeWrite(sink, KEEPALIVE);
    }
  }
}

function onEvent(room: Room, event: MonitorEvent) {
  if (!WAITING_EVENTS.has(event.type)) return;

  room.dirty = true;
  if (room.students.size > 0) scheduleStudents(room);

  if (room.teachers.size > 0) {
    if (QUIZ_LEVEL_EVENTS.has(event.type)) {
      room.teacherFull = true;
    } else {
      const id = Number(event.payload.participantId);
      if (Number.isInteger(id)) room.pendingIds.add(id);
    }
    scheduleTeachers(room);
  }
}

// --- siswa -------------------------------------------------------------------

function scheduleStudents(room: Room) {
  if (room.studentTimer) return;
  room.studentTimer = setTimeout(() => {
    room.studentTimer = null;
    void refreshStudents(room, true);
  }, STUDENT_DEBOUNCE_MS);
}

/** Single-flight: banyak pemanggil serentak berbagi satu recompute. */
function refreshStudents(room: Room, broadcast: boolean): Promise<void> {
  if (room.computing) return room.computing;
  room.dirty = false;
  room.computing = (async () => {
    try {
      const snapshot = await loadStudentSnapshot(room.quizId);
      const json = JSON.stringify(snapshot);
      const changed = json !== room.studentJson;
      room.studentJson = json;
      room.studentFrame = frame('snapshot', json);
      room.computedAt = Date.now();
      if (changed && broadcast) {
        for (const sink of room.students.values()) safeWrite(sink, room.studentFrame);
      }
    } catch (error) {
      room.dirty = true;
      console.error('[waiting-room] gagal memuat snapshot siswa:', (error as Error).message);
    } finally {
      room.computing = null;
      // event masuk saat query berjalan: jadwalkan ulang.
      if (room.dirty && room.students.size > 0) scheduleStudents(room);
    }
  })();
  return room.computing;
}

async function reconcile(room: Room) {
  if (room.students.size > 0) {
    room.dirty = true;
    await refreshStudents(room, true);
  }
  if (room.teachers.size > 0) {
    room.teacherFull = true;
    scheduleTeachers(room);
  }
}

/** Frame snapshot siswa terbaru (cache bila segar, bila tidak hitung sekali). */
async function currentStudentFrame(room: Room): Promise<Uint8Array | null> {
  const stale = room.dirty || Date.now() - room.computedAt > MAX_CACHE_AGE_MS;
  if (stale || !room.studentFrame) await refreshStudents(room, true);
  return room.studentFrame;
}

export async function attachStudent(quizId: number, participantId: number, sink: StreamSink): Promise<void> {
  const room = getRoom(quizId);
  const previous = room.students.get(participantId);
  room.students.set(participantId, sink);
  if (previous && previous !== sink) {
    try {
      previous.close();
    } catch {
      // sudah tertutup
    }
  }
  const initial = await currentStudentFrame(room);
  // Sink bisa sudah dilepas selama menunggu snapshot.
  if (initial && room.students.get(participantId) === sink) safeWrite(sink, initial);
}

export function detachStudent(quizId: number, participantId: number, sink: StreamSink): void {
  const room = rooms.get(quizId);
  if (!room) return;
  if (room.students.get(participantId) === sink) room.students.delete(participantId);
  maybeDispose(room);
}

// --- guru --------------------------------------------------------------------

function scheduleTeachers(room: Room) {
  if (room.teacherTimer) return;
  room.teacherTimer = setTimeout(() => {
    room.teacherTimer = null;
    void flushTeachers(room);
  }, TEACHER_DEBOUNCE_MS);
}

async function flushTeachers(room: Room) {
  if (room.teachers.size === 0) {
    room.pendingIds.clear();
    room.teacherFull = false;
    return;
  }
  const full = room.teacherFull;
  const ids = [...room.pendingIds];
  room.teacherFull = false;
  room.pendingIds.clear();
  try {
    let bytes: Uint8Array | null = null;
    if (full) {
      const snapshot = await loadTeacherSnapshot(room.quizId);
      if (snapshot) bytes = frame('snapshot', JSON.stringify(snapshot));
    } else if (ids.length > 0) {
      const [rows, counts] = await Promise.all([
        prisma.quizParticipant.findMany({
          where: { quizId: room.quizId, id: { in: ids } },
          select: participantFields,
        }),
        countsByStatus(room.quizId),
      ]);
      bytes = frame(
        'delta',
        JSON.stringify({
          counts,
          upserts: rows.map((p) => ({
            id: p.id,
            status: p.status,
            joinedAt: p.joinedAt,
            classId: p.classId,
            user: p.user,
          })),
        }),
      );
    }
    if (bytes) for (const sink of [...room.teachers]) safeWrite(sink, bytes);
  } catch (error) {
    // Gagal sesaat: minta snapshot penuh pada putaran berikutnya.
    room.teacherFull = true;
    scheduleTeachers(room);
    console.error('[waiting-room] gagal memuat delta guru:', (error as Error).message);
  }
}

export async function attachTeacher(quizId: number, sink: StreamSink): Promise<void> {
  const room = getRoom(quizId);
  room.teachers.add(sink);
  const snapshot = await loadTeacherSnapshot(quizId);
  if (snapshot && room.teachers.has(sink)) safeWrite(sink, frame('snapshot', JSON.stringify(snapshot)));
}

export function detachTeacher(quizId: number, sink: StreamSink): void {
  const room = rooms.get(quizId);
  if (!room) return;
  room.teachers.delete(sink);
  maybeDispose(room);
}

// --- ringkasan untuk polling fallback ------------------------------------------

const SUMMARY_TTL_MS = 2_000;
const summaryCache = new Map<number, { at: number; value: StudentSnapshot | null }>();
const summaryInflight = new Map<number, Promise<StudentSnapshot | null>>();

/**
 * Snapshot ringkas siswa untuk jalur polling fallback (`?summary=1`):
 * cache 2 detik + single-flight, sehingga ribuan poll hanya menghasilkan
 * satu set query per 2 detik per quiz.
 */
export async function getStudentSummary(quizId: number): Promise<StudentSnapshot | null> {
  const hit = summaryCache.get(quizId);
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return hit.value;
  let pending = summaryInflight.get(quizId);
  if (!pending) {
    pending = loadStudentSnapshot(quizId)
      .then((value) => {
        summaryCache.set(quizId, { at: Date.now(), value });
        if (summaryCache.size > 500) {
          const cutoff = Date.now() - SUMMARY_TTL_MS;
          for (const [id, entry] of summaryCache) if (entry.at < cutoff) summaryCache.delete(id);
        }
        return value;
      })
      .finally(() => summaryInflight.delete(quizId));
    summaryInflight.set(quizId, pending);
  }
  return pending;
}
