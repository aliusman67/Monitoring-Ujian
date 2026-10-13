'use client';

/** Tambah Soal (Figma 5:3685) — memakai QuestionEditor mode create. */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { QuestionEditor } from '@/components/questions/QuestionEditor';
import type { QuestionGroup } from '@/components/questions/types';
import { api } from '@/lib/api-client';

export default function NewQuestionPage() {
  const router = useRouter();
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

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Tambah Soal"
        description={
          <Link href="/questions" className="hover:underline">
            Manajemen Soal
          </Link>
        }
      />
      {groupsError ? (
        <EmptyState
          title="Kategori belum dapat dimuat"
          description="Gagal memuat daftar kelompok soal. Muat ulang halaman untuk mencoba lagi."
        />
      ) : (
        // Kelompok kosong tidak lagi memblokir: guru bisa membuat kelompok
        // baru inline lewat "+ Kelompok baru" di editor.
        <QuestionEditor
          mode="create"
          groups={groups}
          subjects={subjects}
          onSaved={() => router.push('/questions')}
          onCancel={() => router.push('/questions')}
        />
      )}
    </div>
  );
}
