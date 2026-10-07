'use client';

import { useState, type FormEvent } from 'react';
import { LIMITS } from '@/lib/form-limits';
import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { ApiRequestError, api } from '@/lib/api-client';

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.post('/api/auth/forgot-password', { identifier });
      setSent(true);
    } catch (err) {
      if (err instanceof ApiRequestError) setError(err.body.message);
      else setError('Tidak dapat menghubungi server. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-7 bg-canvas px-4">
      <section className="flex w-full max-w-[480px] flex-col gap-6 rounded-card border border-line bg-surface p-10 shadow-card">
        <div className="flex items-center gap-2.5">
          <BrandMark size={40} />
          <span className="text-[28px] leading-none font-semibold text-brand">Quizkan</span>
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-brand">Lupa password</h1>
          <p className="text-sm text-muted">
            Masukkan username atau NIP akun Anda. Tautan reset akan dibuat bila akun ditemukan.
          </p>
        </div>
        {sent ? (
          <div className="flex flex-col gap-3">
            <p className="rounded-field bg-primary-soft px-3 py-2 text-[13px] text-primary-strong">
              Permintaan reset diterima. Periksa email Anda, atau hubungi administrator bila tautan
              tidak muncul (pada server pengembangan tautan dicetak di log).
            </p>
            <Link href="/login" className="text-center text-[13px] text-primary hover:underline">
              Kembali ke halaman masuk
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-[18px]" noValidate>
            <Input
              label="Username atau NIP"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              maxLength={LIMITS.identifier}
              required
            />
            {error ? (
              <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" loading={loading} className="w-full">
              Kirim tautan reset
            </Button>
            <Link href="/login" className="text-center text-[13px] text-primary hover:underline">
              Kembali ke halaman masuk
            </Link>
          </form>
        )}
      </section>
    </main>
  );
}
