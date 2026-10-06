'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api-client';

export function StudentTopbarLogout() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await api.post('/api/auth/logout', {});
        } finally {
          router.push('/login');
          router.refresh();
        }
      }}
    >
      Keluar
    </Button>
  );
}
