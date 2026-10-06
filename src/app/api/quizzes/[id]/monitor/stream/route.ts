import { ApiError, assertId, handle } from '@/lib/http';
import { assertOwnerOrAdmin, requireStaff } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { subscribe, subscriberCount } from '@/lib/services/event-bus';

export const dynamic = 'force-dynamic';

const MAX_STREAMS_PER_QUIZ = 12;
const KEEPALIVE_MS = 25_000;

/**
 * GET /api/quizzes/{id}/monitor/stream - Server-Sent Events live monitoring.
 * Cookie session same-origin bekerja langsung dengan EventSource biasa.
 */
export const GET = handle(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  const auth = await requireStaff(request);
  const { id } = await context.params;
  const quizId = assertId(id);

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: { id: true, createdBy: true },
  });
  if (!quiz) throw ApiError.notFound();
  assertOwnerOrAdmin(auth, quiz.createdBy);

  if (subscriberCount(quizId) >= MAX_STREAMS_PER_QUIZ) {
    throw ApiError.conflict('Terlalu banyak stream monitoring untuk quiz ini; gunakan polling');
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      send('connected', { quizId, at: new Date().toISOString() });

      const unsubscribe = subscribe(quizId, (event) => {
        send(event.type, event);
      });

      const keepalive = setInterval(() => {
        controller.enqueue(encoder.encode(': keep-alive\n\n'));
      }, KEEPALIVE_MS);

      const cleanup = () => {
        clearInterval(keepalive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // stream sudah ditutup klien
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
      'X-Accel-Buffering': 'no',
    },
  });
});
