'use client';

/** Daftar ujian milik siswa + aksi sesuai status peserta. */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ParticipantStatusBadge, QuizStatusBadge } from '@/components/ui/Badge';
import { ApiRequestError, api } from '@/lib/api-client';

interface StudentQuizRow {
  participantId: number;
  status: string;
  score: number | null;
  action: string;
  kickReason: string | null;
  quiz: {
    id: number;
    title: string;
    description: string | null;
    status: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
  };
}

export default function StudentQuizzesPage() {
  const [rows, setRows] = useState<StudentQuizRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<StudentQuizRow[]>('/api/student/quizzes');
      setRows(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal memuat daftar ujian');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-brand">Ujian Saya</h1>
        <p className="text-[13px] text-muted">Daftar ujian yang ditujukan untuk Anda beserta statusnya.</p>
      </div>

      {error ? (
        <Card className="p-4 text-[13px] text-danger">{error}</Card>
      ) : rows === null ? (
        <Card className="p-6 text-[13px] text-muted">Memuat…</Card>
      ) : rows.length === 0 ? (
        <EmptyState title="Belum ada ujian" description="Ujian yang ditujukan untuk kelas atau akun Anda akan muncul di sini." />
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((row) => (
            <Card key={row.participantId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{row.quiz.title}</span>
                  <QuizStatusBadge status={row.quiz.status} />
                  <ParticipantStatusBadge status={row.status} />
                </div>
                <p className="mt-1 text-[13px] text-muted">
                  {new Date(row.quiz.scheduledStartAt).toLocaleString('id-ID')} —{' '}
                  {new Date(row.quiz.scheduledEndAt).toLocaleTimeString('id-ID')}
                  {row.score !== null ? ` · Nilai ${row.score}` : ''}
                  {row.kickReason ? ` · ${row.kickReason}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {row.action === 'join' && (
                  <Link href={`/u/${row.participantId}`}>
                    <Button size="sm">Masuk ruang tunggu</Button>
                  </Link>
                )}
                {row.action === 'wait' && (
                  <Link href={`/u/${row.participantId}`}>
                    <Button size="sm" variant="secondary">
                      Lihat ruang tunggu
                    </Button>
                  </Link>
                )}
                {row.action === 'continue' && (
                  <Link href={`/u/${row.participantId}/exam`}>
                    <Button size="sm">Lanjutkan pengerjaan</Button>
                  </Link>
                )}
                {row.action === 'view_result' && (
                  <Link href={`/u/${row.participantId}/result`}>
                    <Button size="sm" variant="secondary">
                      Lihat hasil
                    </Button>
                  </Link>
                )}
                {row.action === 'locked' && (
                  <span className="text-[13px] text-muted">Sesi tertutup</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
