import { Badge } from '@/components/ui/Badge';

/** Badge role mengikuti warna desain Manajemen Pengguna (5:630 dst). */
const ROLE_TONE: Record<string, 'info' | 'warning' | 'primary'> = {
  admin: 'info',
  guru: 'warning',
  siswa: 'primary',
};

const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin',
  guru: 'Guru',
  siswa: 'Siswa',
};

export function RoleBadge({ role }: { role: string }) {
  return <Badge tone={ROLE_TONE[role] ?? 'info'}>{ROLE_LABEL[role] ?? role}</Badge>;
}
