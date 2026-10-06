/** Halaman beranda setelah login, sesuai role (nama role lowercase skema baru). */
export function homeForRole(role: string): string {
  return role === 'siswa' ? '/u' : '/dashboard';
}
