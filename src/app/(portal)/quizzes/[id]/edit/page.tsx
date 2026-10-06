'use client';

/** Wizard edit quiz (draf) — shell halaman dari QuizWizard. */

import { useParams } from 'next/navigation';
import { QuizWizard } from '@/components/quiz/wizard/QuizWizard';

export default function EditQuizPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params?.id);
  if (!Number.isFinite(id)) return null;
  return <QuizWizard mode="edit" quizId={id} />;
}
