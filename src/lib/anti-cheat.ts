'use client';

/**
 * Penangkap event integritas untuk pengerjaan ujian via web.
 *
 * Setiap kejadian diubah menjadi kode pelanggaran (sama dengan katalog di
 * tabel violation_types) dan dikirim berbatch ke endpoint violations dengan
 * clientEventId unik (crypto.randomUUID) sehingga pengiriman ganda tidak
 * menggandakan catatan di server.
 */

import { api } from './api-client';

export interface AntiCheatEvent {
  typeCode: string;
  clientEventId: string;
  occurredAt: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface AntiCheatHandle {
  stop: () => void;
  flush: () => Promise<void>;
  requestFullscreen: () => Promise<void>;
  checkCamera: () => Promise<void>;
}

const FLUSH_INTERVAL_MS = 2_000;

/**
 * Deteksi perangkat pointer kasar (HP/tablet) untuk perilaku anti-cheat
 * mobile-aware. Di perangkat sentuh:
 *   - Fullscreen API tidak ada (iOS Safari) atau ditolak tanpa user gesture
 *     (Android Chrome) -> memaksakan = pelanggaran palsu saat mulai ujian.
 *   - Event `blur` dipicu kejadian sehari-hari (notifikasi, panggilan masuk,
 *     layar terkunci, permission dialog) -> bukan sinyal kecurangan.
 * Desktop (pointer fine) tidak terpengaruh: semua penegakan tetap berjalan.
 */
export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

export function startAntiCheat(params: { participantId: number; enabled?: boolean }): AntiCheatHandle {
  const queue: AntiCheatEvent[] = [];
  let stopped = false;
  const coarse = isCoarsePointer();
  const fullscreenSupported = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  // FULLSCREEN_EXIT hanya bermakna bila fullscreen PERNAH aktif; kegagalan
  // MASUK fullscreen (API tidak ada / ditolak) bukan pelanggaran.
  let enteredFullscreen = false;

  const push = (typeCode: string, metadata?: Record<string, string | number | boolean | null>) => {
    if (stopped) return;
    queue.push({
      typeCode,
      clientEventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      metadata,
    });
  };

  const flush = async () => {
    if (stopped || queue.length === 0) return;
    const batch = queue.splice(0, 50);
    try {
      await api.post(`/api/student/participants/${params.participantId}/violations`, {
        violations: batch,
      });
    } catch {
      // Gagal kirim (offline sesaat): kembalikan ke antrean agar tidak hilang.
      queue.unshift(...batch);
    }
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      push('TAB_SWITCH');
      void flush();
    }
  };
  const onBlur = () => push('WINDOW_BLUR');
  const onFullscreen = () => {
    if (document.fullscreenElement) {
      enteredFullscreen = true;
    } else if (enteredFullscreen) {
      push('FULLSCREEN_EXIT');
    }
  };
  const onCopy = (event: Event) => {
    event.preventDefault();
    push('COPY_ATTEMPT');
  };
  const onPaste = (event: Event) => {
    event.preventDefault();
    push('PASTE_ATTEMPT');
  };
  const onContextMenu = (event: Event) => {
    event.preventDefault();
    push('RIGHT_CLICK');
  };
  const onBeforeUnload = () => {
    const event: AntiCheatEvent = {
      typeCode: 'PAGE_LEAVE_ATTEMPT',
      clientEventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
    };
    const body = JSON.stringify({ violations: [event] });
    navigator.sendBeacon(
      `/api/student/participants/${params.participantId}/violations`,
      new Blob([body], { type: 'application/json' }),
    );
  };

  if (params.enabled !== false) {
    document.addEventListener('visibilitychange', onVisibility);
    // Di perangkat sentuh, WINDOW_BLUR hampir selalu positif palsu (notifikasi,
    // lockscreen, app switcher peek). TAB_SWITCH via visibilitychange TETAP
    // dicatat di semua perangkat: pindah app sungguh-sungguh terdeteksi.
    if (!coarse) window.addEventListener('blur', onBlur);
    if (!coarse && fullscreenSupported) document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('beforeunload', onBeforeUnload);
  }

  const timer = setInterval(() => void flush(), FLUSH_INTERVAL_MS);

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('beforeunload', onBeforeUnload);
    },
    flush,
    async requestFullscreen() {
      // Mobile-aware: di perangkat sentuh atau browser tanpa dukungan
      // fullscreen, lewati diam-diam — TIDAK ada pelanggaran dicatat.
      if (coarse || !fullscreenSupported) return;
      try {
        await document.documentElement.requestFullscreen();
        enteredFullscreen = true;
      } catch {
        // Gagal masuk fullscreen (mis. tanpa user gesture) bukan pelanggaran;
        // FULLSCREEN_EXIT hanya dicatat lewat onFullscreen setelah fullscreen
        // pernah aktif.
      }
    },
    async checkCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((track) => {
          track.addEventListener('ended', () => push('CAMERA_BLOCKED'));
          track.stop();
        });
      } catch {
        push('PERMISSION_REVOKED', { source: 'camera_self_check' });
      }
    },
  };
}
