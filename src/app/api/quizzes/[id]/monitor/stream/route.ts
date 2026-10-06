import { prisma } from '@/lib/prisma';
import { ApiError, handle } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { subscribe, type MonitorEvent } from '@/lib/services/event-bus';

export const dynamic = 'force-dynamic';
// Streaming memerlukan runtime Node, bukan edge, karena memakai Prisma.
export const runtime = 'nodejs';
export const maxDuration = 300;

type RouteContext = { params: Promise<{ id: string }> };

const HEARTBEAT_MS = 20_000;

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

  const quiz = await prisma.quiz.findUnique({
    where: { id },
    select: { id: true, createdById: true, title: true, status: true },
  });
  if (!quiz) throw ApiError.notFound('Quiz tidak ditemukan');
  assertOwnerOrAdmin(auth, quiz.createdById);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          closed = true;
        }
      };

      send('connected', { quizId: id, status: quiz.status, at: new Date().toISOString() });

      const unsubscribe = subscribe(id, (event: MonitorEvent) => {
        send(event.type, { ...event.payload, at: event.at });
      });

      // Komentar SSE berkala menjaga koneksi tetap hidup melewati proxy yang
      // memutus koneksi idle.
      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          closed = true;
        }
      }, HEARTBEAT_MS);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Controller mungkin sudah tertutup saat klien memutus koneksi.
        }
      };

      request.signal.addEventListener('abort', cleanup);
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
