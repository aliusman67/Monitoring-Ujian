import { redirect } from 'next/navigation';
import { resolveSession } from '@/lib/session';
import { RoleName } from '@/lib/roles';

/**
 * Cagar admin untuk segmen Kelas & Tahun Ajaran (lihat users/layout.tsx).
 *
 * Halaman daftar maupun detail kelas berisi aksi yang seluruhnya requireAdmin
 * (buat/edit kelas, tambah/keluar siswa, tahun ajaran + aktivasi); hanya
 * endpoint GET /api/classes yang boleh dibaca guru (dipakai form quiz).
 * Guru yang membuka URL ini diarahkan ke berandanya, bukan disuguhi form
 * yang pasti gagal simpan.
 */
export default async function ClassesLayout({ children }: { children: React.ReactNode }) {
  const session = await resolveSession();
  if (!session) redirect('/login');
  if (session.user.role !== RoleName.ADMIN) redirect('/dashboard');

  return children;
}
