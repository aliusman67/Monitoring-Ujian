import { redirect } from 'next/navigation';
import { resolveSession } from '@/lib/session';
import { RoleName } from '@/lib/roles';

/**
 * Cagar admin untuk segmen Manajemen Pengguna — pola yang sama dengan /docs.
 *
 * Tanpa guard ini, guru yang membuka /users (URL langsung, tab tertinggal,
 * atau sisa navigasi browser bersama) tetap melihat seluruh UI manajemen
 * pengguna dan hanya ditolak di level API — memunculkan error mentah
 * "Endpoint ini hanya untuk role: admin" di tengah daftar yang kosong.
 * Penolakan API tetap sebagai defense-in-depth; ini lapisan UX/keamanan
 * terkecil-privilege di sisi halaman.
 */
export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  const session = await resolveSession();
  if (!session) redirect('/login');
  if (session.user.role !== RoleName.ADMIN) redirect('/dashboard');

  return children;
}
