'use client';

/**
 * Sumber data Ruang Tunggu guru: SSE /api/quizzes/{id}/waiting-room/stream
 * (snapshot penuh saat connect/reconnect + delta per perubahan) menggantikan
 * polling 5 detik. Bila SSE gagal, fallback ke polling GET /waiting-room tiap
 * 10 detik dengan percobaan reconnect SSE berkala.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, api } from '@/lib/api-client';
import type { WaitingRoomData } from './types';

const FALLBACK_POLL_MS = 10_000;
const SSE_RETRY_MS = 30_000;

export type WaitingRoomMode = 'connecting' | 'live' | 'polling';

interface Delta {
  counts: WaitingRoomData['counts'];
  upserts: WaitingRoomData['participants'];
}

/** Upsert per id, urutan tetap id naik (sama dengan GET). Idempotent. */
export function applyDelta(current: WaitingRoomData, delta: Delta): WaitingRoomData {
  const byId = new Map(current.participants.map((p) => [p.id, p]));
  for (const row of delta.upserts) byId.set(row.id, row);
  const participants = [...byId.values()].sort((a, b) => a.id - b.id);
  return { ...current, counts: { ...current.counts, ...delta.counts, total: participants.length }, participants };
}

export function useWaitingRoomStream(quizId: number | null) {
  const [data, setData] = useState<WaitingRoomData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<WaitingRoomMode>('connecting');

  const cancelled = useRef(false);
  const source = useRef<EventSource | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchOnce = useCallback(
    async (initial = false) => {
      if (quizId === null) return;
      if (initial) setLoading(true);
      try {
        const result = await api.get<WaitingRoomData>(`/api/quizzes/${quizId}/waiting-room`);
        if (cancelled.current) return;
        setData(result.data);
        setError(null);
      } catch (err) {
        if (cancelled.current) return;
        setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat ruang tunggu.');
      } finally {
        if (!cancelled.current) setLoading(false);
      }
    },
    [quizId],
  );

  useEffect(() => {
    if (quizId === null || typeof window === 'undefined') return;
    cancelled.current = false;
    let failures = 0;

    const stopTimers = () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
      if (retryTimer.current) clearTimeout(retryTimer.current);
      pollTimer.current = null;
      retryTimer.current = null;
    };

    const startPolling = () => {
      if (pollTimer.current) return;
      setMode('polling');
      void fetchOnce();
      pollTimer.current = setInterval(() => void fetchOnce(), FALLBACK_POLL_MS);
      retryTimer.current = setTimeout(() => {
        stopTimers();
        failures = 0;
        open();
      }, SSE_RETRY_MS);
    };

    const open = () => {
      source.current?.close();
      setMode('connecting');
      const es = new EventSource(`/api/quizzes/${quizId}/waiting-room/stream`);
      source.current = es;

      es.onopen = () => {
        failures = 0;
        setMode('live');
      };
      es.addEventListener('snapshot', (event) => {
        try {
          setData(JSON.parse((event as MessageEvent<string>).data) as WaitingRoomData);
          setError(null);
          setLoading(false);
        } catch {
          // frame rusak: abaikan, snapshot berikutnya menggantikan
        }
      });
      es.addEventListener('delta', (event) => {
        try {
          const delta = JSON.parse((event as MessageEvent<string>).data) as Delta;
          setData((current) => (current ? applyDelta(current, delta) : current));
        } catch {
          // abaikan
        }
      });
      es.addEventListener('reconnect', () => {
        // Server menutup stream (umur maksimum): buka lagi, snapshot baru menyusul.
        es.close();
        if (!cancelled.current) open();
      });
      es.onerror = () => {
        if (cancelled.current) return;
        failures += 1;
        // EventSource reconnect sendiri; setelah 3 kegagalan beruntun tutup & fallback.
        if (failures >= 3 || es.readyState === EventSource.CLOSED) {
          es.close();
          source.current = null;
          startPolling();
        }
      };
    };

    void fetchOnce(true);
    open();

    return () => {
      cancelled.current = true;
      source.current?.close();
      source.current = null;
      stopTimers();
    };
  }, [quizId, fetchOnce]);

  const reload = useCallback(() => void fetchOnce(true), [fetchOnce]);

  return { data, loading, error, mode, reload };
}
