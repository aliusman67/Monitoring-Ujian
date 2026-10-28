'use client';

/**
 * Tambah Soal (Figma 5:3685) — memakai QuestionEditor mode create.
 * `?groupId=` prapilih judul ujian (saat dibuka dari halaman grup), dan
 * setelah simpan/batal kembali ke halaman grup tersebut.
 */

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { QuestionEditor } from '@/components/questions/QuestionEditor';
import type { QuestionGroup } from '@/components/questions/types';
import { api } from '@/lib/api-client';

function NewQuestionPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const groupIdParam = useMemo(() => {
    const raw = Number(searchParams.get('groupId'));
    return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  }, [searchParams]);

  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [subjects, setSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [groupsError, setGroupsError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [groupsResult, subjectsResult] = await Promise.all([
          api.get<QuestionGroup[]>('/api/question-groups', { page: 1, perPage: 100 }),
          api.get<Array<{ id: number; name: string }>>('/api/subjects'),
        ]);
        if (cancelled) return;
        setGroups(Array.isArray(groupsResult.data) ? groupsResult.data : []);
        setSubjects(Array.isArray(subjectsResult.data) ? subjectsResult.data : []);
      } catch {
        if (!cancelled) setGroupsError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function backTo(groupId?: number) {
    const target = groupId ?? groupIdParam;
    router.push(target ? `/questions/group/${target}` : '/questions');
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Tambah Soal"
        description={
          <Link
            href={groupIdParam ? `/questions/group/${groupIdParam}` : '/questions'}
            className="hover:underline"
          >
            Bank Soal
          </Link>
        }
      />
      {groupsError ? (
        <EmptyState
          title="Kategori belum dapat dimuat"
          description="Gagal memuat daftar judul ujian. Muat ulang halaman untuk mencoba lagi."
        />
      ) : (
        // Kelompok kosong tidak lagi memblokir: guru bisa membuat judul ujian
        // baru inline lewat "+ Judul ujian baru" di editor.
        <QuestionEditor
          mode="create"
          groups={groups}
          subjects={subjects}
          initialGroupId={groupIdParam}
          onSaved={backTo}
          onCancel={() => backTo()}
        />
      )}
    </div>
  );
}

export default function NewQuestionPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm text-muted">Memuat…</div>}>
      <NewQuestionPageInner />
    </Suspense>
  );
}
