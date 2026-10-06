import type { ReactNode } from 'react';

export const metadata = {
  title: 'Exam Monitoring API',
  description: 'Backend API aplikasi monitoring ujian',
};

/**
 * Root layout minimal. Proyek ini backend-only; layout tetap diperlukan karena
 * App Router mewajibkannya meskipun tidak ada halaman yang dirender.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
