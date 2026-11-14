'use client';

/**
 * Waiting Room Guru (Figma 5:9942 + 5:10086 konfirmasi mulai): realtime via SSE
 * /api/quizzes/{id}/waiting-room/stream (fallback polling), hitungan bergabung/terundang,
 * daftar peserta, dan tombol Mulai dengan dialog konfirmasi
 * (POST /api/quizzes/{id}/start).
 */

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge, ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/quiz/PageHeader';
import { formatDateTime, initialsOf } from '@/components/quiz/format';
import { useWaitingRoomStream } from '@/components/quiz/use-waiting-room-stream';
import { ApiRequestError, api } from '@/lib/api-client';

export default function WaitingRoomPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const quizId = Number(params?.id);

  const { data, loading, error, reload } = useWaitingRoomStream(
    Number.isFinite(quizId) ? quizId : null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  async function startQuiz() {
    setStarting(true);
    setStartError(null);
    try {
      await api.post(`/api/quizzes/${quizId}/start`);
      router.push(`/quizzes/${quizId}/monitor`);
    } catch (err) {
      setStartError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal memulai quiz.',
      );
    } finally {
      setStarting(false);
    }
  }

  if (!Number.isFinite(quizId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Quiz tidak ditemukan" />
      </div>
    );
  }

  const counts = data?.counts;
  const participants = data?.participants ?? [];
  const quiz = data?.quiz;
  const canStart = quiz ? quiz.status === 'scheduled' || quiz.status === 'draft' : false;

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Ruang Tunggu"
        description={quiz ? quiz.title : 'Menunggu data quiz…'}
        actions={
          <>
            {quiz ? <QuizStatusBadge status={quiz.status} /> : null}
            <Button variant="secondary" onClick={() => router.push('/quizzes')}>
              Kembali
            </Button>
            <Button onClick={() => setConfirmOpen(true)} disabled={!canStart || starting}>
              Mulai Quiz
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState
          title="Gagal memuat ruang tunggu"
          description={error}
          action={
            <Button variant="secondary" onClick={reload}>
              Coba lagi
            </Button>
          }
        />
      ) : loading && !data ? (
        <div className="rounded-card border border-line bg-surface p-10 text-center text-sm text-muted shadow-panel">
          Memuat ruang tunggu…
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <CountCard label="Bergabung" value={counts?.joined ?? 0} tone="primary" />
            <CountCard label="Terundang" value={counts?.invited ?? 0} tone="info" />
            <CountCard label="Total peserta" value={counts?.total ?? 0} tone="neutral" />
          </div>

          {quiz?.scheduledStartAt ? (
            <p className="text-[13px] text-muted">
              Jadwal: {formatDateTime(quiz.scheduledStartAt)} – {formatDateTime(quiz.scheduledEndAt)}
            </p>
          ) : null}

          <Card>
            <CardHeader
              title="Peserta"
              description="Daftar diperbarui otomatis secara realtime."
              actions={
                <Badge tone="primary">{counts?.joined ?? 0} sudah masuk</Badge>
              }
            />
            {participants.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="Belum ada peserta"
                  description="Siswa akan muncul di sini setelah membuka tautan quiz."
                />
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {participants.map((participant) => (
                  <li
                    key={participant.id}
                    className="flex items-center gap-3 px-5 py-3"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-strong">
                      {initialsOf(participant.user?.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {participant.user?.name ?? '—'}
                      </p>
                      <p className="text-xs text-muted">@{participant.user?.username ?? '—'}</p>
                    </div>
                    {participant.joinedAt ? (
                      <span className="hidden text-xs text-muted sm:block">
                        Masuk {formatDateTime(participant.joinedAt)}
                      </span>
                    ) : null}
                    <ParticipantStatusBadge status={participant.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Mulai Quiz?"
        description={quiz ? `“${quiz.title}” akan dimulai sekarang.` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              Batal
            </Button>
            <Button onClick={startQuiz} loading={starting}>
              Ya, Mulai
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink">
          Setelah dimulai, siswa yang sudah bergabung dapat mengerjakan dan jadwal tidak dapat
          diubah lagi.
          {counts ? ` Saat ini ${counts.joined} dari ${counts.total} peserta sudah masuk.` : ''}
        </p>
        {startError ? (
          <p className="mt-3 rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {startError}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}

function CountCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'primary' | 'info' | 'neutral';
}) {
  const tones = {
    primary: 'bg-primary-soft text-primary-strong',
    info: 'bg-info-soft text-info',
    neutral: 'bg-canvas text-ink',
  } as const;
  return (
    <div className={`rounded-card border border-line p-5 ${tones[tone]}`}>
      <p className="text-2xl font-semibold">{value}</p>
      <p className="mt-1 text-[13px] font-semibold opacity-80">{label}</p>
    </div>
  );
}
