'use client';

/** Edit Soal (Figma 5:3799) — memakai QuestionEditor mode edit. */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/quiz/PageHeader';
import { QuestionEditor } from '@/components/questions/QuestionEditor';
import type { QuestionGroup } from '@/components/questions/types';
import { api } from '@/lib/api-client';

export default function EditQuestionPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const questionId = Number(params?.id);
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

  if (!Number.isFinite(questionId)) {
    return (
      <div className="p-6 lg:p-8">
        <EmptyState title="Soal tidak ditemukan" description="Tautan tidak valid." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <PageHeader
        title="Edit Soal"
        description={
          <Link href="/questions" className="hover:underline">
            Bank Soal
          </Link>
        }
      />
      {groupsError ? (
        <EmptyState
          title="Kategori belum dapat dimuat"
          description="Gagal memuat daftar kategori / mapel. Muat ulang halaman untuk mencoba lagi."
        />
      ) : (
        <QuestionEditor
          mode="edit"
          questionId={questionId}
          groups={groups}
          subjects={subjects}
          onSaved={(groupId) =>
            router.push(groupId ? `/questions/group/${groupId}` : '/questions')
          }
          onCancel={() => router.push('/questions')}
        />
      )}
    </div>
  );
}
