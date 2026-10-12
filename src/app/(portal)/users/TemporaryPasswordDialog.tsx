'use client';

/**
 * Dialog "Password sementara" — pengganti aman untuk permintaan melihat
 * password pengguna. Password lama tidak dapat dipulihkan (hash bcrypt satu
 * arah), jadi admin menerbitkannya BARU: plaintext tampil SATU kali di dialog
 * ini, user wajib menggantinya saat login berikutnya, dan sesi lama dicabut.
 *
 * Saat dialog ditutup, plaintext tidak bisa diminta ulang — sesuai desain
 * endpoint POST /api/users/{id}/temporary-password.
 */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { MaskIcon } from '@/components/portal/MaskIcon';
import { ApiRequestError, api } from '@/lib/api-client';
import type { UserPayload } from './UserFormDialog';

interface TemporaryPasswordResult {
  name: string;
  temporaryPassword: string;
  message: string;
}

export function TemporaryPasswordDialog({
  user,
  onClose,
}: {
  user: UserPayload | null;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<'confirm' | 'busy' | 'result'>('confirm');
  const [result, setResult] = useState<TemporaryPasswordResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    setPhase('confirm');
    setResult(null);
    setError(null);
    setCopied(false);
  }, [user]);

  async function issue() {
    if (!user) return;
    setPhase('busy');
    setError(null);
    try {
      const { data } = await api.post<TemporaryPasswordResult>(
        `/api/users/${user.id}/temporary-password`,
        {},
      );
      setResult(data);
      setPhase('result');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.message : 'Gagal membuat password sementara.');
      setPhase('confirm');
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Modal
      open={Boolean(user)}
      onClose={onClose}
      title="Password sementara"
      description={
        phase === 'result'
          ? 'Salin sekarang — setelah dialog ditutup password ini tidak dapat ditampilkan lagi.'
          : `Password lama tidak dapat dilihat oleh siapa pun, termasuk admin, karena hanya hash-nya yang disimpan. Terbitkan password sementara untuk "${user?.name ?? ''}".`
      }
      footer={
        phase === 'result' ? (
          <>
            <Button variant="secondary" onClick={copy}>
              {copied ? 'Tersalin ✓' : 'Salin password'}
            </Button>
            <Button onClick={onClose}>Selesai</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={phase === 'busy'}>
              Batal
            </Button>
            <Button onClick={() => void issue()} loading={phase === 'busy'} variant="danger">
              Buat password sementara
            </Button>
          </>
        )
      }
    >
      {phase === 'result' && result ? (
        <div className="flex flex-col gap-4">
          <p className="rounded-field bg-primary-soft px-4 py-3 text-center font-mono text-lg font-semibold tracking-wider text-primary-strong">
            {result.temporaryPassword}
          </p>
          <div className="flex items-start gap-3 rounded-field bg-soft-warn p-4">
            <MaskIcon src="/icons/triangle-alert.svg" size={20} className="mt-0.5 text-warning" />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-semibold text-warning">Berlaku sekali dan wajib diganti</p>
              <p className="text-[13px] text-ink">{result.message}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-ink">
            Akibat penerbitan: seluruh sesi login <strong>{user?.name}</strong> saat ini dicabut, dan
            pada login berikutnya ia dipaksa mengganti password ini. Tindakan tercatat di audit log.
          </p>
          {error ? (
            <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
