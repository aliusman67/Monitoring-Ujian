'use client';

/**
 * Pengerjaan ujian (exam runner): navigator soal sesuai position peserta,
 * autosave jawaban (debounce 2 detik), heartbeat 15 detik, timer terhadap
 * scheduledEndAt dengan kalibrasi jam server, dan penangkap anti-cheat.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RichText } from '@/components/ui/RichText';
import { useParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ParticipantStatusBadge } from '@/components/ui/Badge';
import { ApiRequestError, api } from '@/lib/api-client';
import { isCoarsePointer, startAntiCheat, type AntiCheatHandle } from '@/lib/anti-cheat';
import { cn } from '@/lib/cn';

interface ExamQuestion {
  quizQuestionId: number;
  position: number;
  type: string;
  content: string;
  imageUrl: string | null;
  points: number;
  options: Array<{ id: number; optionLabel: string; optionText: string; imageUrl: string | null }>;
  saved: { selectedOptionId: number | null; answerText: string | null };
}

interface ExamPayload {
  participant: { id: number; status: string; startedAt: string };
  quiz: { id: number; title: string; status: string; scheduledEndAt: string; showResultToStudent: boolean; passingScore: number };
  serverTime: string;
  items: ExamQuestion[];
}

export default function ExamRunnerPage() {
  const params = useParams<{ participantId: string }>();
  const router = useRouter();
  const participantId = Number(params.participantId);

  const [payload, setPayload] = useState<ExamPayload | null>(null);
  const [items, setItems] = useState<ExamQuestion[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState<number>(Date.now());
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);
  // Bottom-sheet navigator soal (khusus layar < lg).
  const [navOpen, setNavOpen] = useState(false);

  const offsetRef = useRef(0);
  const dirtyRef = useRef<ExamQuestion[]>([]);
  const antiCheatRef = useRef<AntiCheatHandle | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<ExamPayload>(`/api/student/participants/${participantId}/questions`);
      offsetRef.current = Date.now() - new Date(data.serverTime).getTime();
      setPayload(data);
      setItems(data.items);
      setError(null);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setLocked(err.body.message);
        return;
      }
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat soal');
    }
  }, [participantId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Anti-cheat + heartbeat + clock
  useEffect(() => {
    if (!payload) return undefined;
    const handle = startAntiCheat({ participantId });
    antiCheatRef.current = handle;
    // Mobile-aware (kebijakan disetujui product owner): di perangkat sentuh
    // jangan paksa fullscreen & kamera — iOS tidak punya Fullscreen API dan
    // Android menolak tanpa user gesture; prompt kamera memicu blur. Semua-
    // nya akan mencatat pelanggaran palsu. Desktop: perilaku lama tetap.
    if (!isCoarsePointer()) {
      void handle.checkCamera();
      void handle.requestFullscreen();
    }

    const clock = setInterval(() => setNow(Date.now() - offsetRef.current), 1_000);
    const heartbeat = setInterval(async () => {
      try {
        const { data } = await api.post<{ status: string; remainingSeconds: number }>(
          `/api/student/participants/${participantId}/heartbeat`,
          {},
        );
        if (data.status !== 'in_progress') {
          setLocked(data.status === 'timed_out' ? 'Waktu pengerjaan telah habis' : `Sesi berakhir (${data.status})`);
        }
      } catch {
        // heartbeat gagal bukan akhir sesi; autosave akan mencoba lagi
      }
    }, 15_000);

    return () => {
      clearInterval(clock);
      clearInterval(heartbeat);
      void handle.flush();
      handle.stop();
    };
  }, [payload, participantId]);

  // Autosave debounce
  useEffect(() => {
    if (dirtyRef.current.length === 0) return undefined;
    const timer = setTimeout(async () => {
      const batch = dirtyRef.current.splice(0, 200);
      try {
        await api.post(`/api/student/participants/${participantId}/answers`, {
          answers: batch.map((item) => ({
            quizQuestionId: item.quizQuestionId,
            selectedOptionId: item.saved.selectedOptionId,
            answerText: item.saved.answerText,
          })),
        });
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409) {
          setLocked(err.body.message);
        } else {
          dirtyRef.current.unshift(...batch);
        }
      }
    }, 2_000);
    return () => clearTimeout(timer);
  }, [items, participantId]);

  const serverNow = now;
  const remainingMs = payload ? new Date(payload.quiz.scheduledEndAt).getTime() - serverNow : 0;
  const remainingLabel = useMemo(() => {
    if (remainingMs <= 0) return '00:00:00';
    const total = Math.floor(remainingMs / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  }, [remainingMs]);

  useEffect(() => {
    if (payload && remainingMs <= 0 && !locked) {
      setLocked('Waktu pengerjaan telah habis');
    }
  }, [remainingMs, payload, locked]);

  function updateItem(index: number, patch: Partial<ExamQuestion['saved']>) {
    setItems((prev) => {
      const next = [...prev];
      const item = { ...next[index]!, saved: { ...next[index]!.saved, ...patch } };
      next[index] = item;
      dirtyRef.current = [...dirtyRef.current.filter((d) => d.quizQuestionId !== item.quizQuestionId), item];
      return next;
    });
  }

  async function submit() {
    setSubmitting(true);
    try {
      const pending = dirtyRef.current.splice(0, 200);
      await api.post(`/api/student/participants/${participantId}/submit`, {
        answers: pending.map((item) => ({
          quizQuestionId: item.quizQuestionId,
          selectedOptionId: item.saved.selectedOptionId,
          answerText: item.saved.answerText,
        })),
      });
      router.push(`/u/${participantId}/result`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengumpulkan jawaban');
      setSubmitting(false);
    }
  }

  if (locked) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <p className="text-base font-semibold text-brand">Sesi berakhir</p>
        <p className="mt-2 text-[13px] text-muted">{locked}</p>
        <Button className="mt-4" onClick={() => router.push(`/u/${participantId}/result`)}>
          Lihat halaman hasil
        </Button>
      </Card>
    );
  }

  const current = items[active];

  // Grid nomor soal: dipakai bersama oleh kolom desktop (>= lg) dan
  // bottom-sheet mobile. Klik nomor sekaligus menutup sheet.
  const navigatorGrid = (
    <div className="grid grid-cols-5 gap-2 lg:grid-cols-4">
      {items.map((item, index) => {
        const answered =
          item.saved.selectedOptionId !== null || (item.saved.answerText ?? '').trim().length > 0;
        return (
          <button
            key={item.quizQuestionId}
            type="button"
            onClick={() => {
              setActive(index);
              setNavOpen(false);
            }}
            className={cn(
              'flex h-9 items-center justify-center rounded-field border text-[13px] font-semibold',
              index === active
                ? 'border-primary bg-primary text-white'
                : answered
                  ? 'border-primary/40 bg-primary-soft text-primary-strong'
                  : 'border-line bg-surface text-muted',
            )}
          >
            {item.position}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-brand">{payload?.quiz.title ?? 'Memuat…'}</h1>
          <p className="text-[13px] text-muted">
            {payload ? `${items.length} soal · sisa waktu ` : ''}
            <span className={cn('font-semibold', remainingMs < 5 * 60_000 ? 'text-danger' : 'text-ink')}>
              {payload ? remainingLabel : '--:--:--'}
            </span>
          </p>
        </div>
        <Button onClick={() => setConfirmSubmit(true)} disabled={!payload}>
          Kumpulkan jawaban
        </Button>
      </div>

      {error ? <Card className="p-4 text-[13px] text-danger">{error}</Card> : null}

      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        {/* Desktop (>= lg): kolom navigator tetap. Di bawah lg navigator
            pindah ke bottom-sheet yang dibuka dari bar sticky di bawah. */}
        <Card className="hidden h-fit p-3 lg:block">
          <p className="px-1 pb-2 text-xs font-semibold text-muted">NAVIGATOR SOAL</p>
          {navigatorGrid}
        </Card>

        {current ? (
          <Card className="flex flex-col gap-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted">
                SOAL {current.position} · {current.type === 'essay' ? 'Esai' : 'Pilihan ganda'} ·{' '}
                {current.points} poin
              </span>
              <ParticipantStatusBadge status="in_progress" />
            </div>
            <RichText text={current.content} />
            {current.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={current.imageUrl} alt="Lampiran soal" className="max-h-64 max-w-full rounded-field object-contain" />
            ) : null}

            {current.type === 'multiple_choice' ? (
              <div className="flex flex-col gap-2">
                {current.options.map((option) => (
                  <label
                    key={option.id}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-field border px-3 py-2.5 text-[13px]',
                      current.saved.selectedOptionId === option.id
                        ? 'border-primary bg-primary-soft text-ink'
                        : 'border-line bg-surface text-ink hover:border-line-strong',
                    )}
                  >
                    <input
                      type="radio"
                      name={`q-${current.quizQuestionId}`}
                      checked={current.saved.selectedOptionId === option.id}
                      onChange={() => updateItem(active, { selectedOptionId: option.id })}
                      className="mt-0.5 accent-[#059669]"
                    />
                    <span>
                      <strong className="mr-1">{option.optionLabel}.</strong>
                      {option.optionText}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <Textarea
                label="Jawaban Anda"
                value={current.saved.answerText ?? ''}
                onChange={(event) => updateItem(active, { answerText: event.target.value })}
                placeholder="Tulis jawaban esai Anda di sini…"
              />
            )}

            <div className="flex items-center justify-between">
              <Button variant="secondary" size="sm" disabled={active === 0} onClick={() => setActive((v) => v - 1)}>
                Sebelumnya
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={active === items.length - 1}
                onClick={() => setActive((v) => v + 1)}
              >
                Berikutnya
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-6 text-[13px] text-muted">Memuat soal…</Card>
        )}
      </div>

      {/* Bar sticky bawah (khusus <lg): sisa waktu tetap terlihat saat
          menggulir soal panjang + akses cepat navigator & kumpulkan. */}
      <div className="sticky bottom-0 z-30 -mx-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <span
          className={cn(
            'text-[13px] font-semibold tabular-nums',
            remainingMs < 5 * 60_000 ? 'text-danger' : 'text-ink',
          )}
        >
          {payload ? remainingLabel : '--:--:--'}
        </span>
        <span className="text-xs text-muted">
          Soal {current ? current.position : '–'}
          {payload ? `/${items.length}` : ''}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setNavOpen(true)} disabled={!payload}>
            Navigator
          </Button>
          <Button size="sm" onClick={() => setConfirmSubmit(true)} disabled={!payload}>
            Kumpulkan
          </Button>
        </div>
      </div>

      {/* Bottom-sheet navigator soal (khusus <lg) — pola overlay mengikuti
          ParticipantDrawer; pilih nomor sekaligus menutup sheet. */}
      {navOpen ? (
        <>
          <button
            type="button"
            aria-label="Tutup navigator soal"
            onClick={() => setNavOpen(false)}
            className="fixed inset-0 z-40 bg-brand/30 lg:hidden"
          />
          <div
            role="dialog"
            aria-label="Navigator soal"
            className="fixed inset-x-0 bottom-0 z-50 max-h-[70vh] overflow-y-auto rounded-t-card border-t border-line bg-surface p-4 shadow-card lg:hidden"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" aria-hidden="true" />
            <p className="px-1 pb-2 text-xs font-semibold text-muted">NAVIGATOR SOAL</p>
            {navigatorGrid}
          </div>
        </>
      ) : null}

      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title="Kumpulkan jawaban?"
        description="Jawaban yang sudah terkumpul tidak dapat diubah lagi."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmSubmit(false)}>
              Kembali mengerjakan
            </Button>
            <Button loading={submitting} onClick={submit}>
              Ya, kumpulkan
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink">
          {items.filter((item) => item.saved.selectedOptionId !== null || (item.saved.answerText ?? '').trim().length > 0).length}{' '}
          dari {items.length} soal sudah terisi.
        </p>
      </Modal>
    </div>
  );
}
