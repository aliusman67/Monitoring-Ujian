'use client';

/**
 * Halaman Impor Bank Soal — versi layar dari dialog Import Soal (Figma 5:5046),
 * memakai ImportQuestionsForm di dalam kartu.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { ImportQuestionsForm } from '@/components/questions/ImportQuestionsForm';
import type { QuestionGroup } from '@/components/questions/types';
import { api } from '@/lib/api-client';

export default function ImportQuestionsPage() {
  const router = useRouter();
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [groupsError, setGroupsError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<QuestionGroup[]>('/api/question-groups', {
          page: 1,
          perPage: 100,
        });
        if (!cancelled) setGroups(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setGroupsError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Impor Bank Soal"
        description="Unggah soal pilihan ganda beserta opsi, kunci jawaban, dan bobot poin."
      />
      {groupsError ? (
        <EmptyState
          title="Kategori belum dapat dimuat"
          description="Gagal memuat daftar kategori / mapel. Muat ulang halaman untuk mencoba lagi."
        />
      ) : (
        <Card className="max-w-2xl p-6">
          <ImportQuestionsForm
            groups={groups}
            compactActions
            onCancel={() => router.push('/questions')}
            onImported={() => router.push('/questions')}
          />
        </Card>
      )}
    </div>
  );
}
