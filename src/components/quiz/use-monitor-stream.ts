'use client';

/**
 * Sumber data halaman Monitoring: GET /api/quizzes/{id}/monitor dengan
 * EventSource pada /api/quizzes/{id}/monitor/stream. Setiap event SSE memicu
 * refresh (dikoalesikan); bila koneksi SSE gagal, fallback ke polling 10 detik
 * dengan percobaan reconnect berkala.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, api } from '@/lib/api-client';
import type { MonitorData } from './types';

const FALLBACK_POLL_MS = 10_000;
const SSE_RETRY_MS = 30_000;
const COALESCE_MS = 1_200;

const SSE_EVENTS = [
  'connected',
  'quiz.started',
  'quiz.ended',
  'participant.joined',
  'participant.started',
  'participant.submitted',
  'participant.kicked',
  'participant.terminated',
  'participant.heartbeat',
  'violation.recorded',
];

export type MonitorMode = 'connecting' | 'live' | 'polling';

export interface MonitorStreamState {
  data: MonitorData | null;
  loading: boolean;
  error: string | null;
  mode: MonitorMode;
  refresh: () => void;
}

export function useMonitorStream(quizId: number | null): MonitorStreamState {
  const [data, setData] = useState<MonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<MonitorMode>('connecting');

  const cancelledRef = useRef(false);
  const coalesceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchRef = useRef<() => Promise<void>>(async () => {});

  const fetchData = useCallback(async (initial = false) => {
    if (quizId === null) return;
    if (initial) setLoading(true);
    try {
      const result = await api.get<MonitorData>(`/api/quizzes/${quizId}/monitor`);
      if (cancelledRef.current) return;
      setData(result.data);
      setError(null);
    } catch (err) {
      if (cancelledRef.current) return;
      setError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal memuat data monitoring.',
      );
    } finally {
      if (!cancelledRef.current) setLoading(false);
    }
  }, [quizId]);

  fetchRef.current = () => fetchData();

  /** Refresh dengan koalesi agar burst event tidak memicu banjir request. */
  const scheduleFetch = useCallback(() => {
    if (coalesceRef.current) return;
    coalesceRef.current = setTimeout(() => {
      coalesceRef.current = null;
      void fetchRef.current();
    }, COALESCE_MS);
  }, []);

  const stopTimers = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (quizId === null || typeof window === 'undefined') return;
    cancelledRef.current = false;

    void fetchData(true);

    const startPolling = () => {
      if (pollTimerRef.current) return;
      setMode('polling');
      pollTimerRef.current = setInterval(() => void fetchRef.current(), FALLBACK_POLL_MS);
      // jadwalkan reconnect SSE setelah beberapa saat
      retryTimerRef.current = setTimeout(() => {
        stopTimers();
        openStream();
      }, SSE_RETRY_MS);
    };

    const openStream = () => {
      sourceRef.current?.close();
      const source = new EventSource(`/api/quizzes/${quizId}/monitor/stream`);
      sourceRef.current = source;
      source.onopen = () => setMode('live');
      source.onmessage = scheduleFetch;
      for (const name of SSE_EVENTS) {
        source.addEventListener(name, scheduleFetch);
      }
      source.onerror = () => {
        if (cancelledRef.current) return;
        source.close();
        sourceRef.current = null;
        startPolling();
      };
    };

    openStream();

    return () => {
      cancelledRef.current = true;
      sourceRef.current?.close();
      sourceRef.current = null;
      if (coalesceRef.current) {
        clearTimeout(coalesceRef.current);
        coalesceRef.current = null;
      }
      stopTimers();
    };
  }, [quizId, fetchData, scheduleFetch, stopTimers]);

  const refresh = useCallback(() => {
    void fetchRef.current();
  }, []);

  return { data, loading, error, mode, refresh };
}
