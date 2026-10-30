'use client';

/**
 * Penangkap event integritas untuk pengerjaan ujian via web.
 *
 * Setiap kejadian diubah menjadi kode pelanggaran (sama dengan katalog di
 * tabel violation_types) dan dikirim berbatch ke endpoint violations dengan
 * clientEventId unik (crypto.randomUUID) sehingga pengiriman ganda tidak
 * menggandakan catatan di server.
 */

import { ApiRequestError, api } from './api-client';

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
// Batas antrean saat offline: event tertua dibuang, memori tidak tumbuh liar.
const QUEUE_MAX = 500;

/** Kosongkan clipboard (best-effort) — dipakai setelah tangkapan layar PrintScreen. */
function clearClipboard(): void {
  try {
    void navigator.clipboard?.writeText('').catch(() => undefined);
  } catch {
    /* tanpa izin clipboard / non-secure context: abaikan */
  }
}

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
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
  };

  const flush = async () => {
    if (stopped || queue.length === 0) return;
    const batch = queue.splice(0, 50);
    try {
      await api.post(`/api/student/participants/${params.participantId}/violations`, {
        violations: batch,
      });
    } catch (error) {
      // Bedakan kegagalan SEMENTARA (offline/jaringan/5xx) — kembalikan ke
      // antrean — dari penolakan PERMANEN server (4xx): kode tak dikenal,
      // sesi berakhir, auth gugur. Batch 4xx yang di-unshift selamanya
      // membuat retry tak berujung tiap 2 detik dan mengunci antrean event
      // valid di belakangnya (gejala: pelanggaran tercatat di layar siswa
      // tapi tidak pernah masuk log).
      const status = error instanceof ApiRequestError ? error.status : 0;
      const permanent = status >= 400 && status < 500 && status !== 429;
      if (!permanent) queue.unshift(...batch);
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
  // Pencobaan lewat KEYBOARD tidak selalu membangkitkan event copy/paste:
  // Ctrl+C tanpa seleksi aktif dan Ctrl+V tanpa field fokus diam saja, jadi
  // hanya keydown yang bisa menangkap "siswa MENCOBA". preventDefault di sini
  // sekaligus membatalkan kejadian aslinya (event copy/paste tidak fire ->
  // tidak ada pencatatan ganda lewat listener di atas).
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'PrintScreen') {
      // Chrome/Edge/Firefox mengirim keydown meski OS mengambil screenshot;
      // tangkapan biasanya masuk clipboard -> kosongkan best-effort.
      push('PRINT_SCREEN', { source: 'print_screen_key' });
      clearClipboard();
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;
    const k = event.key.toLowerCase();
    if (k === 'p') {
      // Dialog print = jalur "tangkapan layar" paling andal di web: tangkap
      // sebelum browser membuka dialog. beforeprint di bawah menangkap varian
      // dari menu browser (keydown di atas sudah membatalkan versi shortcut).
      event.preventDefault();
      push('PRINT_SCREEN', { source: 'print_dialog' });
      return;
    }
    if (k === 'c' || k === 'x') {
      event.preventDefault();
      push('COPY_ATTEMPT', { source: 'keyboard' });
      return;
    }
    if (k === 'v') {
      event.preventDefault();
      push('PASTE_ATTEMPT', { source: 'keyboard' });
    }
  };
  // safety-net: print dimulai lewat menu browser (bukan shortcut).
  const onBeforePrint = () => push('PRINT_SCREEN', { source: 'print' });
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
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('beforeprint', onBeforePrint);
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
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('beforeprint', onBeforePrint);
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
