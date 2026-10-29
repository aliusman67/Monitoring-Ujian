'use client';

import { useState, type FormEvent } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { PASSWORD_HINT, validatePasswordPolicy } from '@/lib/validators/common';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { PasswordInput } from '@/components/ui/Field';
import { ApiRequestError, api } from '@/lib/api-client';

function ResetForm() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const pwdIssue = validatePasswordPolicy(password);
    if (pwdIssue) {
      setError(pwdIssue);
      return;
    }
    if (password !== confirm) {
      setError('Konfirmasi password tidak sama');
      return;
    }
    setLoading(true);
    try {
      await api.post('/api/auth/reset-password', { token, newPassword: password });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiRequestError) setError(err.body.message);
      else setError('Tidak dapat menghubungi server. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="flex w-full max-w-[480px] flex-col gap-6 rounded-card border border-line bg-surface p-10 shadow-card">
      <div className="flex items-center gap-2.5">
        <BrandMark size={40} />
        <span className="text-[28px] leading-none font-semibold text-brand">Quizkan</span>
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold text-brand">Reset password</h1>
        <p className="text-sm text-muted">Buat password baru untuk akun Anda.</p>
      </div>
      {done ? (
        <div className="flex flex-col gap-3">
          <p className="rounded-field bg-primary-soft px-3 py-2 text-[13px] text-primary-strong">
            Password berhasil diganti. Silakan masuk kembali.
          </p>
          <Link href="/login" className="text-center text-[13px] text-primary hover:underline">
            Ke halaman masuk
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-[18px]" noValidate>
          <PasswordInput
            label="Password baru"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            hint={PASSWORD_HINT}
            maxLength={LIMITS.password}
            autoComplete="new-password"
            required
          />
          <PasswordInput
            label="Ulangi password baru"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            maxLength={LIMITS.password}
            autoComplete="new-password"
            required
          />
          {error ? (
            <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" loading={loading} className="w-full">
            Simpan password baru
          </Button>
        </form>
      )}
    </section>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-7 bg-canvas px-4">
      <Suspense fallback={null}>
        <ResetForm />
      </Suspense>
    </main>
  );
}
