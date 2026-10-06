/**
 * Bus event in-memory untuk live monitoring (Server-Sent Events).
 *
 * BATASAN: state ini hanya hidup di satu proses Node. Jika API di-deploy
 * multi-instance atau serverless, ganti implementasi `publish`/`subscribe`
 * dengan Redis Pub/Sub (atau Postgres LISTEN/NOTIFY) tanpa mengubah
 * pemanggilnya. Untuk dev via docker-compose (satu container) ini sudah cukup,
 * dan endpoint polling `/monitor` tetap tersedia sebagai fallback klien mobile.
 */

export type MonitorEventType =
  | 'participant.joined'
  | 'participant.started'
  | 'participant.submitted'
  | 'participant.kicked'
  | 'participant.disqualified'
  | 'participant.heartbeat'
  | 'violation.recorded'
  | 'quiz.started'
  | 'quiz.ended';

export interface MonitorEvent {
  type: MonitorEventType;
  quizId: string;
  payload: Record<string, unknown>;
  at: string;
}

type Listener = (event: MonitorEvent) => void;

const globalForBus = globalThis as unknown as {
  __monitorBus?: Map<string, Set<Listener>>;
};

const channels: Map<string, Set<Listener>> = (globalForBus.__monitorBus ??= new Map());

export function subscribe(quizId: string, listener: Listener): () => void {
  const listeners = channels.get(quizId) ?? new Set<Listener>();
  listeners.add(listener);
  channels.set(quizId, listeners);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) channels.delete(quizId);
  };
}

export function publish(
  quizId: string,
  type: MonitorEventType,
  payload: Record<string, unknown> = {},
): void {
  const listeners = channels.get(quizId);
  if (!listeners?.size) return;

  const event: MonitorEvent = { type, quizId, payload, at: new Date().toISOString() };
  for (const listener of listeners) {
    try {
      listener(event);
    } catch (error) {
      console.error('[event-bus] listener gagal:', error);
    }
  }
}

export function subscriberCount(quizId: string): number {
  return channels.get(quizId)?.size ?? 0;
}
