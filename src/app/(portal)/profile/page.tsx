'use client';

/**
 * Profil saya — diakses dari menu profil di Topbar ("Lihat Profil" /
 * "Ganti Password"), bukan dari sidebar.
 *
 * Dua kartu dalam satu halaman; tab aktif dibaca dari hash URL sehingga
 * dropdown bisa langsung menunjuk `/profile#password` tanpa route terpisah:
 *   - Profil  : ringkasan diri dari GET /api/auth/me (nama, role, NIP,
 *               kontak, aktivitas terakhir). Field lain diubah admin.
 *   - Password: POST /api/auth/change-password (API ini juga mencabut
 *               session perangkat lain; yang aktif tetap hidup).
 */

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { PasswordInput } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { ApiRequestError, api } from '@/lib/api-client';
import { LIMITS } from '@/lib/form-limits';
import { cn } from '@/lib/cn';
import { PASSWORD_HINT, validatePasswordPolicy } from '@/lib/validators/common';

interface ProfileMe {
  id: number;
  name: string;
  username: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  role: string;
  nip: string | null;
  nis: string | null;
  avatarUrl: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

const ROLE_LABEL: Record<string, string> = { admin: 'Administrator', guru: 'Guru' };

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase() || '?';
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(value));
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3 last:border-b-0">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      <span className="text-[13px] font-semibold text-ink">{value || '—'}</span>
    </div>
  );
}

export default function ProfilePage() {
  const [me, setMe] = useState<ProfileMe | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tab, setTab] = useState<'profil' | 'password'>('profil');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<ProfileMe>('/api/auth/me', undefined, controller.signal)
      .then(({ data }) => setMe(data))
      .catch((error) => {
        if (error instanceof ApiRequestError && error.status === 401) {
          window.location.replace('/login');
          return;
        }
        setLoadError('Gagal memuat profil. Muat ulang halaman.');
      });
    return () => controller.abort();
  }, []);

  // /profile#password -> langsung buka tab Ganti Password (dari dropdown).
  const syncTabFromHash = useCallback(() => {
    setTab(window.location.hash === '#password' ? 'password' : 'profil');
  }, []);
  useEffect(() => {
    syncTabFromHash();
    window.addEventListener('hashchange', syncTabFromHash);
    return () => window.removeEventListener('hashchange', syncTabFromHash);
  }, [syncTabFromHash]);

  async function submitPassword(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSuccess(null);

    const pwdIssue = validatePasswordPolicy(newPassword);
    if (pwdIssue) {
      setFieldErrors({ newPassword: pwdIssue });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldErrors({ confirmPassword: 'Konfirmasi password tidak sama' });
      return;
    }

    setSaving(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password berhasil diganti. Perangkat lain otomatis keluar; silakan simpan password baru Anda.');
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.body.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setFormError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-brand">Profil Saya</h1>
          <p className="text-sm text-muted">
            Data akun dan keamanan Anda. Untuk mengubah nama/kontak, hubungi administrator.
          </p>
        </div>
      </div>

      {/* Tab sederhana — dua kartu dalam satu halaman. */}
      <div className="flex items-center gap-2">
        {(['profil', 'password'] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setTab(item);
              window.history.replaceState(null, '', item === 'password' ? '#password' : '/profile');
            }}
            className={cn(
              'rounded-field px-4 py-2 text-[13px] font-semibold transition-colors',
              tab === item ? 'bg-primary-strong text-white' : 'bg-surface text-muted hover:bg-surface-soft',
            )}
          >
            {item === 'profil' ? 'Lihat Profil' : 'Ganti Password'}
          </button>
        ))}
      </div>

      {tab === 'profil' ? (
        <Card className="max-w-2xl">
          <CardHeader title="Informasi diri" description={loadError ?? 'Sumber: GET /api/auth/me'} />
          <div className="flex items-center gap-4 border-b border-line px-5 py-4">
            <span className="flex size-14 shrink-0 items-center justify-center overflow-clip rounded-full bg-primary-soft text-lg font-semibold text-primary-strong">
              {me ? initials(me.name) : '··'}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="truncate text-base font-semibold text-ink">{me?.name ?? 'Memuat…'}</p>
              <div className="flex flex-wrap items-center gap-2">
                {me ? <Badge tone="primary">{ROLE_LABEL[me.role] ?? me.role}</Badge> : null}
                {me?.status === 'active' ? <Badge tone="info">Aktif</Badge> : null}
              </div>
            </div>
          </div>
          <div>
            <InfoRow label="Username" value={me?.username} />
            {me?.role === 'guru' ? <InfoRow label="NIP" value={me?.nip} /> : null}
            {me?.nis ? <InfoRow label="NIS" value={me?.nis} /> : null}
            <InfoRow label="Email" value={me?.email} />
            <InfoRow label="Telepon" value={me?.phone} />
            <InfoRow
              label="Jenis kelamin"
              value={me?.gender === 'L' ? 'Laki-laki' : me?.gender === 'P' ? 'Perempuan' : null}
            />
            <InfoRow label="Login terakhir" value={formatDateTime(me?.lastLoginAt ?? null)} />
            <InfoRow label="Akun dibuat" value={formatDateTime(me?.createdAt ?? null)} />
          </div>
        </Card>
      ) : (
        <Card className="max-w-xl">
          <CardHeader
            title="Ganti password"
            description="Session di perangkat lain dicabut otomatis; perangkat ini tetap masuk."
          />
          <form onSubmit={submitPassword} className="flex flex-col gap-4 p-5" noValidate>
            <PasswordInput
              label="Password saat ini"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              error={fieldErrors.currentPassword}
              /* Password lama bisa > 16 karakter — field ini tidak dibatasi policy baru. */
              maxLength={LIMITS.passwordLegacy}
              autoComplete="current-password"
              required
            />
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
              error={fieldErrors.confirmPassword}
              maxLength={LIMITS.password}
              autoComplete="new-password"
              required
            />
            {formError ? <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger">{formError}</p> : null}
            {success ? <p className="rounded-field bg-info-soft px-3 py-2 text-[13px] text-info">{success}</p> : null}
            <Button type="submit" loading={saving} className="w-full">
              Simpan Password Baru
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
