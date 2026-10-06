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
          description="Gagal memuat daftar kategori / mapel. Muat ulang halaman untuk mencoba lagi."
        />
      ) : groups.length === 0 ? (
        <EmptyState
          title="Belum ada kategori / mapel"
          description="Buatkan grup soal terlebih dahulu oleh admin, lalu kembali ke halaman ini."
        />
      ) : (
        <QuestionEditor
          mode="create"
          groups={groups}
          onSaved={() => router.push('/questions')}
          onCancel={() => router.push('/questions')}
        />
      )}
    </div>
  );
}
