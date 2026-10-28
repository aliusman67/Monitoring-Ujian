'use client';

/**
 * Dialog "Buat Mata Pelajaran" — diekstrak dari halaman Bank Soal; POST
 * /api/subjects lalu laporkan hasilnya ke induk (filter/opsi ikut diperbarui).
 */

import { useEffect, useState } from 'react';
import { LIMITS } from '@/lib/form-limits';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ApiRequestError, api } from '@/lib/api-client';

export interface SubjectCreateModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (subject: { id: number; name: string }) => void;
}

export function SubjectCreateModal({ open, onClose, onCreated }: SubjectCreateModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setSaving(false);
    setError(null);
  }, [open]);

  async function create() {
    if (saving) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Nama mata pelajaran minimal 2 karakter.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.post<{ id: number; name: string }>('/api/subjects', { name: trimmed });
      onCreated(data);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.body.message : 'Gagal membuat mata pelajaran.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buat Mata Pelajaran"
      description="Mapel dipakai untuk mengelompokkan judul ujian dan soal."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={create} loading={saving}>
            Simpan Mapel
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Nama mata pelajaran"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void create();
          }}
          placeholder="mis. Matematika, Bahasa Indonesia"
          maxLength={LIMITS.subjectName}
          error={error ?? undefined}
        />
        <p className="text-xs text-muted">
          Setelah dibuat, pilih mapel ini saat membuat judul ujian baru atau impor soal agar
          ujian otomatis terkelompok per mata pelajaran.
        </p>
      </div>
    </Modal>
  );
}
