'use client';

/**
 * Halaman Impor Bank Soal — versi layar dari dialog Import Soal (Figma 5:5046),
 * memakai ImportQuestionsForm di dalam kartu. `?groupId=` prapilih judul ujian
 * tujuan dan setelah impor kembali ke halaman grup tersebut.
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { ImportQuestionsForm } from '@/components/questions/ImportQuestionsForm';
import type { QuestionGroup } from '@/components/questions/types';
import { api } from '@/lib/api-client';

function ImportQuestionsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const groupIdParam = useMemo(() => {
    const raw = Number(searchParams.get('groupId'));
    return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  }, [searchParams]);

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

  function back() {
    router.push(groupIdParam ? `/questions/group/${groupIdParam}` : '/questions');
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Import bank soal"
        description="Unggah CSV/Excel sesuai format template pilihan ganda."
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
            initialGroupId={groupIdParam}
            onCancel={back}
            onImported={back}
          />
        </Card>
      )}
    </div>
  );
}

export default function ImportQuestionsPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm text-muted">Memuat…</div>}>
      <ImportQuestionsPageInner />
    </Suspense>
  );
}
