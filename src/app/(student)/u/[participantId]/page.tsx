'use client';

/** Ruang tunggu siswa: join (invited -> joined) lalu mulai saat quiz ongoing. */

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { ApiRequestError, api } from '@/lib/api-client';
import { isJoinExpired, isJoinLocked, joinOpensAtMs } from '@/lib/join-window';

interface OwnRow {
  participantId: number;
  status: string;
  action: string;
  quiz: {
    id: number;
    title: string;
    description: string | null;
    status: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
    maxViolations: number;
  };
}

export default function WaitingRoomPage() {
  const params = useParams<{ participantId: string }>();
  const router = useRouter();
  const participantId = Number(params.participantId);
  const [row, setRow] = useState<OwnRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<OwnRow[]>('/api/student/quizzes');
      const mine = data.find((item) => item.participantId === participantId);
      if (!mine) {
        setError('Ujian tidak ditemukan untuk akun Anda');
        return;
      }
      setRow(mine);
      setError(null);
      if (mine.status === 'in_progress') router.replace(`/u/${participantId}/exam`);
      if (mine.status === 'submitted' || mine.status === 'timed_out') {
        router.replace(`/u/${participantId}/result`);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat status ujian');
    }
  }, [participantId, router]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5_000);
    return () => clearInterval(timer);
  }, [load]);

  async function join() {
    setBusy(true);
    try {
      await api.post(`/api/student/participants/${participantId}/join`, {});
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal bergabung');
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    try {
      await api.post(`/api/student/participants/${participantId}/start`, {});
      router.push(`/u/${participantId}/exam`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memulai ujian');
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-brand">Ruang Tunggu</h1>
        <p className="text-[13px] text-muted">Tetap berada di halaman ini sampai pengawas memulai ujian.</p>
      </div>

      {error ? <Card className="p-4 text-[13px] text-danger">{error}</Card> : null}

      {row ? (
        <Card className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-ink">{row.quiz.title}</span>
            <QuizStatusBadge status={row.quiz.status} />
            <ParticipantStatusBadge status={row.status} />
          </div>
          {row.quiz.description ? <p className="text-[13px] text-muted">{row.quiz.description}</p> : null}
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-muted">Mulai</dt>
              <dd className="font-semibold text-ink">{new Date(row.quiz.scheduledStartAt).toLocaleString('id-ID')}</dd>
            </div>
            <div>
              <dt className="text-muted">Berakhir</dt>
              <dd className="font-semibold text-ink">{new Date(row.quiz.scheduledEndAt).toLocaleString('id-ID')}</dd>
            </div>
            <div>
              <dt className="text-muted">Batas pelanggaran</dt>
              <dd className="font-semibold text-ink">{row.quiz.maxViolations} kali</dd>
            </div>
          </dl>
          <div className="rounded-field bg-warning-soft px-3 py-2 text-[13px] text-warning">
            Selama ujian: jangan pindah tab, jangan keluar dari fullscreen, dan jangan menutup halaman.
            Pelanggaran tercatat otomatis dan dapat menghentikan sesi Anda.
          </div>
          {row.status === 'invited' &&
            (isJoinExpired(row.quiz, Date.now()) ? (
              // Jendela ujian lewat seluruhnya — server juga menolak join (409).
              <>
                <Button disabled>Pendaftaran ditutup</Button>
                <p className="text-[13px] text-muted">
                  Batas waktu ujian ini telah terlewati tanpa dimulai — hubungi pengawas/guru Anda.
                </p>
              </>
            ) : isJoinLocked(row.quiz, Date.now()) ? (
              // Jendela gabung 15 menit sebelum mulai (lib/join-window.ts,
              // cerminan di app mobile). Poll 5 dtk di atas menyegarkan state.
              <>
                <Button disabled>Ruang tunggu belum dibuka</Button>
                <p className="text-[13px] text-muted">
                  Pendaftaran dibuka pukul{' '}
                  {new Date(joinOpensAtMs(row.quiz) ?? Date.now()).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  .
                </p>
              </>
            ) : (
              <Button onClick={join} loading={busy}>
                Gabung ruang tunggu
              </Button>
            ))}
          {row.status === 'joined' && row.quiz.status === 'ongoing' && (
            <Button onClick={start} loading={busy}>
              Mulai mengerjakan
            </Button>
          )}
          {row.status === 'joined' && row.quiz.status !== 'ongoing' && (
            <p className="text-[13px] text-muted">Menunggu pengawas memulai ujian…</p>
          )}
        </Card>
      ) : !error ? (
        <Card className="p-6 text-[13px] text-muted">Memuat…</Card>
      ) : null}
    </div>
  );
}
