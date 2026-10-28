'use client';

/**
 * Dialog buat/ubah "judul ujian" (QuestionGroup) — POST /api/question-groups
 * saat create, PATCH /api/question-groups/{id} saat edit (hanya key yang
 * berubah dikirim; validator menolak body kosong).
 */

import { useEffect, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ApiRequestError, api } from '@/lib/api-client';
import type { QuestionGroup } from './types';

export interface GroupFormModalProps {
  open: boolean;
  onClose: () => void;
  subjects: Array<{ id: number; name: string }>;
  /** Kelompok yang diubah; kosongkan untuk mode buat baru. */
  group?: QuestionGroup | null;
  onSaved: (group: QuestionGroup) => void;
}

export function GroupFormModal({ open, onClose, subjects, group, onSaved }: GroupFormModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset form setiap dialog dibuka (create vs edit kelompok berbeda).
  useEffect(() => {
    if (!open) return;
    setTitle(group?.title ?? '');
    setDescription(group?.description ?? '');
    setSubjectId(group?.subjectId ? String(group.subjectId) : '');
    setSaving(false);
    setError(null);
  }, [open, group]);

  async function save() {
    if (saving) return;
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      setError('Judul ujian minimal 3 karakter.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const trimmedDescription = description.trim();
      if (group) {
        const body: Record<string, unknown> = {};
        if (trimmedTitle !== group.title) body.title = trimmedTitle;
        if (trimmedDescription !== (group.description ?? '')) {
          body.description = trimmedDescription || null;
        }
        const nextSubject = subjectId ? Number(subjectId) : null;
        if (nextSubject !== (group.subjectId ?? null)) body.subjectId = nextSubject;
        if (Object.keys(body).length === 0) {
          onClose();
          return;
        }
        const { data } = await api.patch<QuestionGroup>(`/api/question-groups/${group.id}`, body);
        onSaved(data);
      } else {
        const { data } = await api.post<QuestionGroup>('/api/question-groups', {
          title: trimmedTitle,
          ...(trimmedDescription ? { description: trimmedDescription } : {}),
          ...(subjectId ? { subjectId: Number(subjectId) } : {}),
        });
        onSaved(data);
      }
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal menyimpan judul ujian.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={group ? 'Ubah Judul Ujian' : 'Buat Judul Ujian'}
      description="Judul ujian mengelompokkan soal; saat membuat ujian cukup pilih judulnya."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={save} loading={saving}>
            {group ? 'Simpan Perubahan' : 'Buat Judul Ujian'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Judul ujian"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setError(null);
          }}
          placeholder="mis. UTS Bab 1 — Fungsi Kuadrat"
          maxLength={LIMITS.groupTitle}
        />
        <Textarea
          label="Deskripsi (opsional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Cakupan materi, catatan pemakaian, dsb."
          maxLength={LIMITS.description}
          rows={3}
        />
        <Select
          label="Mapel"
          value={subjectId}
          onChange={(event) => setSubjectId(event.target.value)}
        >
          <option value="">Tanpa mapel</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </Select>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
      </div>
    </Modal>
  );
}
