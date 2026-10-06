import { prisma } from '@/lib/prisma';
import { ApiError, assertUuid, clientIp, handle } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { subscribe, type MonitorEvent } from '@/lib/services/event-bus';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';
// Streaming memerlukan runtime Node, bukan edge, karena memakai Prisma.
export const runtime = 'nodejs';
export const maxDuration = 300;

type RouteContext = { params: Promise<{ id: string }> };

const HEARTBEAT_MS = 20_000;
/**
 * Batas stream aktif per quiz. Setiap stream memegang satu interval 20 detik
 * dan satu listener pada event bus; tanpa batas, koneksi yang terus dibuka
 * (EventSource auto-reconnect + Wi-Fi sekolah yang putus-nyambung) menumpuk
 * sumber daya secara monotonik.
 */
const MAX_ACTIVE_STREAMS_PER_QUIZ = 12;

const activeStreams = new Map<string, number>();

/**
 * GET /api/quizzes/{id}/monitor/stream - Server-Sent Events untuk live monitoring.
 *
 * Mengirim event saat peserta join, mulai, submit, dikeluarkan, atau memicu
 * pelanggaran. Klien web memakai EventSource; klien mobile dapat tetap
 * melakukan polling ke /monitor bila SSE tidak praktis di jaringan sekolah.
 *
 * Catatan deployment: event bus bersifat in-memory per proses. Pada deployment
 * multi-instance, pengganti berbasis Redis diperlukan - lihat
 * src/lib/services/event-bus.ts.
 */
export const GET = handle(async (request: Request, { params }: RouteContext) => {
  const auth = await requireStaff(request);
  const { id } = await params;
  assertUuid(id, 'Quiz tidak ditemukan');

  // Satu koneksi SSE tahan lama = satu slot proses; batasi pembukaannya.
  await rateLimit(`sse:${auth.user.id}:${clientIp(request) ?? 'x'}`, 10, 300);

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, createdById: true, title: true, status: true },
  });
  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  const active = activeStreams.get(id) ?? 0;
  if (active >= MAX_ACTIVE_STREAMS_PER_QUIZ) {
    throw ApiError.unprocessable(
      `Terlalu banyak koneksi monitoring aktif untuk quiz ini (maks ${MAX_ACTIVE_STREAMS_PER_QUIZ}). Tutup tab monitoring yang tidak terpakai`,
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let cleanedUp = false;
      let unsubscribe: (() => void) | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;

      // cleanup WAJIB selalu melepas interval dan listener, termasuk ketika
      // aliran berhenti karena enqueue gagal (klien memutus koneksi tanpa
      // abort yang terdeteksi). Pada versi sebelumnya cleanup di-guard flag
      // `closed` sehingga jalur gagal- enqueue meloloskan listener+interval
      // selamanya (kebocoran memori per koneksi yang putus).
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (heartbeat !== null) clearInterval(heartbeat);
        if (unsubscribe) unsubscribe();
        const remaining = (activeStreams.get(id) ?? 1) - 1;
        if (remaining <= 0) activeStreams.delete(id);
        else activeStreams.set(id, remaining);
        try {
          controller.close();
        } catch {
          // Controller mungkin sudah tertutup saat klien memutus koneksi.
        }
      };

      const send = (event: string, data: unknown): boolean => {
        if (cleanedUp) return false;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          return true;
        } catch {
          // Gagal tulis = klien sudah pergi; matikan sumber daya sekarang juga.
          cleanup();
          return false;
        }
      };

      activeStreams.set(id, (activeStreams.get(id) ?? 0) + 1);

      // Subscribe SEBELUM frame pertama: bila 'connected' gagal terkirim,
      // cleanup sudah memegang kontrol atas listener yang baru dibuat.
      unsubscribe = subscribe(id, (event: MonitorEvent) => {
        send(event.type, { ...event.payload, at: event.at });
      });

      if (!send('connected', { quizId: id, status: quiz.status, at: new Date().toISOString() })) {
        return;
      }

      // Komentar SSE berkala menjaga koneksi tetap hidup melewati proxy yang
      // memutus koneksi idle.
      heartbeat = setInterval(() => {
        if (cleanedUp) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          cleanup();
        }
      }, HEARTBEAT_MS);

      // Abort bisa terjadi sebelum maupun sesudah; idempoten.
      if (request.signal.aborted) cleanup();
      else request.signal.addEventListener('abort', cleanup, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Cegah buffering oleh reverse proxy seperti nginx.
      'X-Accel-Buffering': 'no',
    },
  });
});
