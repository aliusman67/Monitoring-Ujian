'use client';

/**
 * Login administrator/guru/siswa — slicing Figma 5:289 (default),
 * 5:313 (validasi gagal), 5:343 (sedang masuk).
 */

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Input, PasswordInput } from '@/components/ui/Field';
import { ApiRequestError, api } from '@/lib/api-client';
import { homeForRole } from '@/lib/role-home';
import { LIMITS } from '@/lib/form-limits';
import { PASSWORD_HINT, validatePasswordPolicy } from '@/lib/validators/common';

interface LoginResponse {
  csrfToken: string;
  user: {
    id: number;
    username: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
  };
}

export default function LoginPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changeError, setChangeError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setLoading(true);
    try {
      const { data } = await api.post<LoginResponse>('/api/auth/login', { identifier, password });
      if (data.user.mustChangePassword) {
        setMustChange(true);
        return;
      }
      // Navigasi dokumen penuh (bukan router.push + refresh): 1x request HTML
      // tanpa header protokol router; juga menjamin layout server membaca
      // cookie session baru tanpa bergantung refetch RSC.
      window.location.assign(homeForRole(data.user.role));
      return;
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.body.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setFormError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function submitChange(event: FormEvent) {
    event.preventDefault();
    setChangeError(null);
    const pwdIssue = validatePasswordPolicy(newPassword);
    if (pwdIssue) {
      setChangeError(pwdIssue);
      return;
    }
    if (newPassword !== confirmPassword) {
      setChangeError('Konfirmasi password tidak sama');
      return;
    }
    setChanging(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword: password, newPassword });
      const { data } = await api.post<LoginResponse>('/api/auth/login', { identifier, password: newPassword });
      // Navigasi dokumen penuh — lihat komentar submitLogin.
      window.location.assign(homeForRole(data.user.role));
      return;
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setChangeError(error.body.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setChangeError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setChanging(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-7 bg-canvas px-4">
      <section className="flex w-full max-w-[480px] flex-col gap-6 overflow-clip rounded-card border border-line bg-surface p-10 shadow-card">
        <div className="flex items-center gap-2.5 overflow-clip">
          <BrandMark size={40} />
          <span className="text-[28px] leading-none font-semibold text-brand">Quizkan</span>
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-brand">Quizkan - Portal Ujian Online</h1>
          <p className="text-sm text-muted">
            Selamat datang. Masuk untuk mengelola kegiatan ujian sekolah.
          </p>
        </div>

        {mustChange ? (
          <form onSubmit={submitChange} className="flex flex-col gap-[18px]" noValidate>
            <div className="rounded-field bg-warning-soft px-3 py-2 text-[13px] text-warning">
              Akun Anda wajib mengganti password sebelum dapat digunakan.
            </div>
            <PasswordInput
              label="Password baru"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              error={fieldErrors.newPassword}
              hint={PASSWORD_HINT}
              maxLength={LIMITS.password}
              autoComplete="new-password"
              required
            />
            <PasswordInput
              label="Ulangi password baru"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              maxLength={LIMITS.password}
              autoComplete="new-password"
              required
            />
            {changeError ? (
              <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">{changeError}</p>
            ) : null}
            <Button type="submit" loading={changing} className="w-full">
              Simpan &amp; Masuk
            </Button>
          </form>
        ) : (
          <form onSubmit={submitLogin} className="flex flex-col gap-[18px]" noValidate>
            <Input
              label="NIP / NIS / Username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              error={fieldErrors.identifier}
              placeholder=""
              maxLength={LIMITS.identifier}
              autoComplete="username"
              required
            />
            <PasswordInput
              label="Password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={fieldErrors.password}
              /* Batas lama (72) — password policy baru 8–16 hanya untuk password BARU; */
              /* pemegang password lama tetap bisa mengetik penuh saat login. */
              maxLength={LIMITS.passwordLegacy}
              autoComplete="current-password"
              required
            />
            {formError ? (
              <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
                {formError}
              </p>
            ) : null}
            <Button type="submit" loading={loading} className="w-full">
              {loading ? 'Sedang masuk…' : 'Masuk / Login'}
            </Button>
            <Link href="/forgot-password" className="text-center text-[13px] text-primary hover:underline">
              Lupa password? Reset di sini
            </Link>
            <p className="text-center text-[13px] text-muted">
              Siswa masuk melalui aplikasi mobile Quizkan, bukan lewat web.
            </p>
          </form>
        )}
      </section>

      <p className="text-[13px] text-muted">SMP Negeri 5 Tangerang · Aman, terarah, dan terintegrasi</p>
      <p className="text-xs text-muted">© 2026 Quizkan · Portal administrator</p>
    </main>
  );
}
