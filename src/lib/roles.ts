/**
 * Nama role kini hidup di tabel `roles` (data, bukan enum). Konstanta ini
 * menjadi satu-satunya tempat penulisan literal nama role di kode.
 */
export const RoleName = {
  ADMIN: 'admin',
  TEACHER: 'guru',
  STUDENT: 'siswa',
} as const;

export type RoleName = (typeof RoleName)[keyof typeof RoleName];

export const STAFF_ROLES: RoleName[] = [RoleName.ADMIN, RoleName.TEACHER];

export function isRoleName(value: string): value is RoleName {
  return value === RoleName.ADMIN || value === RoleName.TEACHER || value === RoleName.STUDENT;
}
