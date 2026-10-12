'use client';

/**
 * Drawer detail peserta monitoring (Figma 5:10939): klik baris tabel membuka
 * panel kanan berisi profil + linimasa pelanggaran dari
 * GET /api/quizzes/{id}/participants/{participantId}, dengan aksi Keluarkan
 * (dialog alasan, min. 3 karakter — Figma 5:11124).
 */

import { useEffect, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { Badge, ParticipantStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatDateTime } from '@/components/quiz/format';
import { ApiRequestError, api } from '@/lib/api-client';
import type { MonitorParticipant, ParticipantDetail, ViolationTimelineItem } from './types';

export interface ParticipantDrawerProps {
  quizId: number;
  participant: MonitorParticipant | null;
  onClose: () => void;
  onKicked?: () => void;
}

export function ParticipantDrawer({ quizId, participant, onClose, onKicked }: ParticipantDrawerProps) {
  const [detail, setDetail] = useState<ParticipantDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kickOpen, setKickOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [kicking, setKicking] = useState(false);
  const [kickError, setKickError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  useEffect(() => {
    setResetMessage(null);
  }, [participant]);

  useEffect(() => {
    if (!participant) {
      setDetail(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data } = await api.get<ParticipantDetail>(
          `/api/quizzes/${quizId}/participants/${participant.id}`,
        );
        if (!cancelled) setDetail(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat detail peserta.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [participant, quizId]);

  const timeline: ViolationTimelineItem[] = detail?.timeline ?? detail?.violations ?? [];

  async function submitKick() {
    if (!participant) return;
    if (reason.trim().length < 3) {
      setKickError('Alasan minimal 3 karakter.');
      return;
    }
    setKicking(true);
    setKickError(null);
    try {
      await api.post(`/api/quizzes/${quizId}/participants/${participant.id}/kick`, {
        reason: reason.trim(),
      });
      setKickOpen(false);
      setReason('');
      onKicked?.();
      onClose();
    } catch (err) {
      setKickError(err instanceof ApiRequestError ? err.body.message : 'Gagal mengeluarkan peserta.');
    } finally {
      setKicking(false);
    }
  }

  /** Satu sesi aktif per siswa: reset agar siswa bisa login dari perangkat lain. */
  async function submitResetSession() {
    const userId = participant?.user?.id;
    if (!userId) return;
    setResetting(true);
    try {
      await api.post(`/api/users/${userId}/reset-session`, {});
      setResetMessage('Sesi login direset. Siswa dapat login kembali dari perangkat mana pun.');
    } catch (err) {
      setResetMessage(err instanceof ApiRequestError ? err.body.message : 'Gagal mereset sesi login.');
    } finally {
      setResetting(false);
      setResetOpen(false);
    }
  }

  if (!participant) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Tutup detail peserta"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-brand/30"
      />
      <aside
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-line bg-surface shadow-card"
        role="dialog"
        aria-label={`Detail peserta ${participant.user?.name ?? ''}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-brand">
              {participant.user?.name ?? 'Peserta'}
            </p>
            <p className="text-xs text-muted">
              {participant.className ?? '—'}
              {participant.user?.nis ? ` · NIS ${participant.user.nis}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-field p-1 text-muted hover:bg-surface-soft hover:text-ink"
          >
            <img src="/icons/x.svg" alt="" width={18} height={18} />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <ParticipantStatusBadge status={detail?.status ?? participant.status} />
            <Badge tone="warning">{participant.violationCount} pelanggaran</Badge>
            {participant.score !== null && participant.score !== undefined ? (
              <Badge tone="primary">Skor {participant.score}</Badge>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3 text-[13px]">
            <Stat label="Terjawab" value={`${participant.answeredCount ?? '—'}`} />
            <Stat label="Benar" value={`${participant.correctCount ?? '—'}`} />
            <Stat label="Terakhir terlihat" value={formatDateTime(participant.lastSeenAt)} />
            <Stat label="Pelanggaran terakhir" value={formatDateTime(participant.lastViolationAt)} />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
              Linimasa pelanggaran
            </p>
            {loading ? (
              <p className="py-4 text-center text-sm text-muted">Memuat…</p>
            ) : error ? (
              <p className="text-[13px] text-danger">{error}</p>
            ) : timeline.length === 0 ? (
              <EmptyState title="Tidak ada pelanggaran" description="Peserta berjalan lancar." />
            ) : (
              <ol className="flex flex-col gap-2">
                {timeline.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-field border border-line bg-surface-soft px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink">{item.label || item.typeCode}</span>
                      <span className="shrink-0 text-xs text-muted">{formatDateTime(item.occurredAt)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                      {item.category ? <span>{item.category}</span> : null}
                      {item.action ? <Badge tone="danger">{item.action}</Badge> : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-line px-5 py-4">
          {resetMessage ? <p className="text-[13px] text-muted">{resetMessage}</p> : null}
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => setResetOpen(true)}
            disabled={!participant.user?.id}
          >
            Reset Sesi Login
          </Button>
          <Button
            variant="danger"
            className="w-full"
            onClick={() => setKickOpen(true)}
            disabled={participant.status === 'kicked' || participant.status === 'terminated'}
          >
            Keluarkan Peserta
          </Button>
        </div>
      </aside>

      <Modal
        open={kickOpen}
        onClose={() => setKickOpen(false)}
        title="Keluarkan Peserta"
        description={`${participant.user?.name ?? ''} akan dikeluarkan dari quiz dan sesi kerjanya dihentikan.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setKickOpen(false)}>
              Batal
            </Button>
            <Button variant="danger" onClick={submitKick} loading={kicking}>
              Keluarkan
            </Button>
          </>
        }
      >
        <Textarea
          label="Alasan (wajib, min. 3 karakter)"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={kickError ?? undefined}
          maxLength={LIMITS.kickReason}
          placeholder="Contoh: terdeteksi membuka aplikasi lain berulang kali."
        />
      </Modal>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset Sesi Login"
        description={`Semua sesi login ${participant.user?.name ?? 'siswa ini'} (web & aplikasi) akan diakhiri. Status ujian tidak berubah; siswa perlu login kembali.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetOpen(false)}>
              Batal
            </Button>
            <Button onClick={submitResetSession} loading={resetting}>
              Reset Sesi
            </Button>
          </>
        }
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-field border border-line bg-surface-soft px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-[13px] font-semibold text-ink">{value}</p>
    </div>
  );
}
