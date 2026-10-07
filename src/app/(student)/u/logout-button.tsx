'use client';

import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api-client';

export function StudentTopbarLogout() {
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await api.post('/api/auth/logout', {});
        } finally {
          // Muat ulang dokumen: sesi baru (kosong) dibaca server layout,
          // tanpa request RSC bawa header protokol router.
          window.location.assign('/login');
        }
      }}
    >
      Keluar
    </Button>
  );
}
