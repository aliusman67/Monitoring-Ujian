'use client';

/**
 * Dialog "Import Soal" (Figma 5:5046) — pembungkus Modal dari
 * ImportQuestionsForm.
 */

import { Modal } from '@/components/ui/Modal';
import { ImportQuestionsForm } from './ImportQuestionsForm';
import type { QuestionGroup } from './types';

export interface ImportQuestionsModalProps {
  open: boolean;
  onClose: () => void;
  groups: QuestionGroup[];
  onImported?: () => void;
  /** Judul ujian tujuan yang sudah terpilih (halaman grup). */
  initialGroupId?: number;
}

export function ImportQuestionsModal({
  open,
  onClose,
  groups,
  onImported,
  initialGroupId,
}: ImportQuestionsModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import bank soal"
      description="Unggah CSV/Excel sesuai format template pilihan ganda."
      size="lg"
    >
      <ImportQuestionsForm
        groups={groups}
        onCancel={onClose}
        onImported={onImported}
        initialGroupId={initialGroupId}
      />
    </Modal>
  );
}
