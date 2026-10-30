import { getRedis, getRedisSubscriber, key, NODE_ID, warnRedisThrottled } from '../redis';

/**
 * Bus event untuk live monitoring (Server-Sent Events).
 *
 * Dua lapisan di balik antarmuka yang sama:
 *   1. Dispatch lokal (Map in-memory) - selalu jalan, nol latensi untuk
 *      listener pada proses yang sama.
 *   2. Redis Pub/Sub (bila REDIS_URL diset) - event dari proses A sampai ke
 *      guru yang streaming di proses B. Payload ditandai NODE_ID pengirim dan
 *      diabaikan oleh pengirim itu sendiri karena ia sudah dispatch lokal,
 *      sehingga tidak ada duplikasi/frame loop.
 *
 * Redis mati atau tidak dikonfigurasi => hanya instance yang memegang request
 * siswa yang bisa menerbitkan event ke listener di proses yang sama. Endpoint
 * polling `/monitor` tetap fallback resmi untuk klien.
 */

export type MonitorEventType =
  | 'participant.joined'
  | 'participant.started'
  | 'participant.submitted'
  | 'participant.kicked'
  | 'participant.terminated'
  | 'participant.heartbeat'
  | 'violation.recorded'
  | 'quiz.started'
  | 'quiz.ended';

export interface MonitorEvent {
  type: MonitorEventType;
  quizId: number;
  payload: Record<string, unknown>;
  at: string;
}

type Listener = (event: MonitorEvent) => void;

const globalForBus = globalThis as unknown as {
  __monitorBus?: Map<number, Set<Listener>>;
};

const channels: Map<number, Set<Listener>> = (globalForBus.__monitorBus ??= new Map());

const channelName = (quizId: number) => key('monitor', String(quizId));

function dispatchLocal(event: MonitorEvent): void {
  const listeners = channels.get(event.quizId);
  if (!listeners?.size) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch (error) {
      console.error('[event-bus] listener gagal:', error);
    }
  }
}

let subscriberWired = false;

/** Pasang handler 'message' pada koneksi subscriber - cukup sekali per proses. */
function ensureSubscriber(): boolean {
  const sub = getRedisSubscriber();
  if (!sub) return false;
  if (!subscriberWired) {
    subscriberWired = true;
    sub.on('message', (channel: string, raw: string) => {
      try {
        const parsed = JSON.parse(raw) as { node: string; event: MonitorEvent };
        // Event dari proses sendiri sudah di-dispatch lokal saat publish.
        if (parsed.node === NODE_ID) return;
        dispatchLocal(parsed.event);
      } catch (error) {
        console.warn('[event-bus] pesan Redis tidak dapat dibaca:', (error as Error).message);
      }
    });
    // Setelah Redis sempat down lalu pulih: langganan hilang dari sisi server,
    // ioredis mengembalikan (autoResubscribe), tetapi pastikan juga quiz yang
    // masih punya listener lokal ikut di-resubscribe.
    sub.on('ready', () => {
      for (const quizId of channels.keys()) {
        sub.subscribe(channelName(quizId)).catch(() => undefined);
      }
    });
  }
  return true;
}

export function subscribe(quizId: number, listener: Listener): () => void {
  const listeners = channels.get(quizId) ?? new Set<Listener>();
  const wasEmpty = listeners.size === 0;
  listeners.add(listener);
  channels.set(quizId, listeners);

  // Langganan Redis hanya dibuat saat ada pendengar lokal pertama di quiz ini
  // (hemat koneksi) dan dilepas saat pendengar terakhir pergi.
  if (wasEmpty && ensureSubscriber()) {
    getRedisSubscriber()
      ?.subscribe(channelName(quizId))
      .catch((error) => warnRedisThrottled('[event-bus] subscribe Redis gagal:', (error as Error).message));
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      channels.delete(quizId);
      if (getRedisSubscriber()) {
        getRedisSubscriber()!
          .unsubscribe(channelName(quizId))
          .catch(() => undefined);
      }
    }
  };
}

export function publish(quizId: number, type: MonitorEventType, payload: Record<string, unknown> = {}): void {
  const event: MonitorEvent = { type, quizId, payload, at: new Date().toISOString() };

  dispatchLocal(event);

  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;

  // Fire-and-forget: kegagalan publish tidak boleh membatalkan request bisnis
  // yang event-nya cuma indikator monitoring.
  redis
    .publish(channelName(quizId), JSON.stringify({ node: NODE_ID, event }))
    .catch((error) => warnRedisThrottled('[event-bus] publish Redis gagal:', (error as Error).message));
}

/** Alias semantik untuk event tingkat quiz (start/end). */
export function publishQuizEvent(quizId: number, type: MonitorEventType, payload: Record<string, unknown> = {}): void {
  publish(quizId, type, payload);
}

export function subscriberCount(quizId: number): number {
  return channels.get(quizId)?.size ?? 0;
}
