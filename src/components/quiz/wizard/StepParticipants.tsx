'use client';

/**
 * Langkah 4 wizard — Peserta (Figma 5:8233 / 5:8370): multi-select kelas
 * (GET /api/classes) + pemilihan siswa individu (GET /api/classes/{id}/students).
 * targets = [{ classId } | { studentId }] sesuai kontrak.
 */

import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Callout } from '@/components/ui/Callout';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input, Select } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { ClassOption, ClassStudent } from '../types';
import { WizardPanel } from './WizardPanel';
import type { WizardDraft } from './draft';

export function StepParticipants({
  draft,
  patch,
  errors,
}: {
  draft: WizardDraft;
  patch: (next: Partial<WizardDraft>) => void;
  errors: Record<string, string>;
}) {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  const [studentClassId, setStudentClassId] = useState<number>(0);
  const [students, setStudents] = useState<ClassStudent[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<ClassOption[]>('/api/classes', { page: 1, perPage: 100, status: 'active' });
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setClasses(list);
        setStudentClassId((current) => current || list[0]?.id || 0);
      } catch {
        if (!cancelled) setClassesError('Gagal memuat daftar kelas.');
      } finally {
        if (!cancelled) setClassesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!studentClassId) {
      setStudents([]);
      return;
    }
    let cancelled = false;
    setStudentsLoading(true);
    (async () => {
      try {
        const { data } = await api.get<ClassStudent[]>(`/api/classes/${studentClassId}/students`);
        if (!cancelled) setStudents(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setStudents([]);
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [studentClassId]);

  const classIds = useMemo(() => new Set(draft.classIds), [draft.classIds]);
  const studentIds = useMemo(() => new Set(draft.studentIds), [draft.studentIds]);

  // Perkiraan peserta quiz ber-agama (agregat dari server) agar guru melihat
  // dampak filter sebelum publish; debounce mengikuti perubahan target.
  const [expected, setExpected] = useState<number | null>(null);
  useEffect(() => {
    if (!draft.agama || (draft.classIds.length === 0 && draft.studentIds.length === 0)) {
      setExpected(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .get<{ count: number }>('/api/quizzes/participant-count', {
          classIds: draft.classIds.join(',') || undefined,
          studentIds: draft.studentIds.join(',') || undefined,
          agama: draft.agama || undefined,
        })
        .then(({ data }) => {
          if (!cancelled) setExpected(data.count);
        })
        .catch(() => {
          if (!cancelled) setExpected(null);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft.agama, draft.classIds, draft.studentIds]);

  function toggleClass(id: number) {
    const next = classIds.has(id)
      ? draft.classIds.filter((value) => value !== id)
      : [...draft.classIds, id];
    patch({ classIds: next });
  }

  function toggleStudent(siswaId: number) {
    const next = studentIds.has(siswaId)
      ? draft.studentIds.filter((value) => value !== siswaId)
      : [...draft.studentIds, siswaId];
    patch({ studentIds: next });
  }

  const visibleStudents = students.filter((student) => {
    const term = studentSearch.trim().toLowerCase();
    if (!term) return true;
    return student.name.toLowerCase().includes(term) || student.nis.toLowerCase().includes(term);
  });

  return (
    <div className="flex flex-col gap-5">
      {draft.agama && expected !== null ? (
        <Callout
          tone={expected === 0 ? 'warning' : 'info'}
          title={`Perkiraan peserta: ${expected} siswa`}
        >
          Hanya siswa beragama {draft.agama} dari target terpilih yang menerima quiz ini saat
          diterbitkan.
          {expected === 0
            ? ' Tidak ada siswa cocok — publish akan ditolak sampai profil agama diisi atau target diubah.'
            : ''}
        </Callout>
      ) : null}
      <WizardPanel
        title="Kelas yang diundang"
        actions={
          <Badge tone={draft.classIds.length ? 'primary' : 'neutral'}>
            {draft.classIds.length} kelas
          </Badge>
        }
      >
        {errors.targets ? <p className="text-xs text-danger">{errors.targets}</p> : null}
        {classesError ? (
          <EmptyState title="Kelas gagal dimuat" description={classesError} />
        ) : classesLoading ? (
          <p className="py-6 text-center text-sm text-muted">Memuat daftar kelas…</p>
        ) : classes.length === 0 ? (
          <EmptyState title="Belum ada kelas" description="Hubungi admin untuk menambahkan kelas." />
        ) : (
          <ul className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {classes.map((option) => {
              const checked = classIds.has(option.id);
              return (
                <li key={option.id}>
                  <button
                    type="button"
                    onClick={() => toggleClass(option.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-field border px-3 py-2.5 text-left transition-colors',
                      checked ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-soft',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-[6px] border text-[11px] font-bold',
                        checked ? 'border-primary bg-primary text-white' : 'border-line-strong bg-surface',
                      )}
                    >
                      {checked ? '✓' : ''}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
                      {option.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {option.studentCount !== undefined ? `${option.studentCount} siswa` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </WizardPanel>

      <WizardPanel
        title="Siswa individu"
        actions={
          <Badge tone={draft.studentIds.length ? 'primary' : 'neutral'}>
            {draft.studentIds.length} siswa
          </Badge>
        }
      >
        <p className="text-xs text-muted">
          Tambahkan siswa tertentu di luar kelas yang dipilih (mis. siswa pindahan atau susulan).
        </p>
        <div className="grid gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
          <Select
            value={studentClassId || ''}
            onChange={(event) => setStudentClassId(Number(event.target.value))}
          >
            {classes.length === 0 ? <option value="">Belum ada kelas</option> : null}
            {classes.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Cari nama / NIS…"
            value={studentSearch}
            onChange={(event) => setStudentSearch(event.target.value)}
            trailing={<Icon name="search" size={18} />}
          />
        </div>
        {studentsLoading ? (
          <p className="py-6 text-center text-sm text-muted">Memuat siswa…</p>
        ) : visibleStudents.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-muted">
            {studentClassId ? 'Tidak ada siswa pada kelas ini.' : 'Pilih kelas terlebih dahulu.'}
          </p>
        ) : (
          <ul className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {visibleStudents.map((student) => {
              const checked = studentIds.has(student.siswaId);
              return (
                <li key={student.siswaId}>
                  <button
                    type="button"
                    onClick={() => toggleStudent(student.siswaId)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-field border px-3 py-2.5 text-left transition-colors',
                      checked ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:bg-surface-soft',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-[6px] border text-[11px] font-bold',
                        checked ? 'border-primary bg-primary text-white' : 'border-line-strong bg-surface',
                      )}
                    >
                      {checked ? '✓' : ''}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{student.name}</span>
                      <span className="text-xs text-muted">NIS {student.nis}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </WizardPanel>
    </div>
  );
}
