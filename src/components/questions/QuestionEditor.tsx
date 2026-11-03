'use client';

/**
 * Editor soal (Figma 5:3685 Tambah Soal / 5:3799 Edit soal).
 * MC: opsi A–E dapat ditambah/hapus, tepat satu ditandai jawaban benar.
 * Esai: tanpa opsi, ada kolom pembahasan.
 * Bicara ke POST /api/questions & PUT /api/questions/{id} (WEB_CONTRACT).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { RichText } from '@/components/ui/RichText';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Icon } from '@/components/quiz/Icon';
import { ApiRequestError, api } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { LIMITS } from '@/lib/form-limits';
import {
  MAX_OPTIONS,
  MIN_OPTIONS,
  optionLabel,
  type QuestionGroup,
  type QuestionSaveBody,
  type QuestionType,
} from './types';

interface OptionState {
  text: string;
  isCorrect: boolean;
}

/**
 * Strategi gambar soal (menghindari beban server & kegagalan validasi lama
 * akibat data URL base64 di JSON):
 *   1. Sisi browser: resize + kompres ITERATIF ke WebP (fallback JPEG) sampai
 *      hasil akhir ≤ 500 KB (plafon server `UPLOAD_MAX_BYTES`) — kualitas
 *      diturunkan dulu, baru dimensi. Foto mentah guru boleh besar (≤ 20 MB);
 *      yang dibatasi adalah HASIL kompresi, demi optimasi disk/bandwidth server.
 *   2. Kiriman HANYA ke POST /api/uploads/question-image (multipart) — bukan
 *      lagi ikut di dalam body JSON /api/questions.
 *   3. Server menyimpan ke disk dan mengembalikan URL pendek yang disimpan
 *      ke kolom imageUrl (VarChar(500) cukup longgar).
 */
const MAX_UPLOAD_BYTES = 500 * 1024; // hasil akhir; samakan plafon server (UPLOAD_MAX_BYTES)
const ORIGINAL_MAX_BYTES = 20 * 1024 * 1024; // file mentah sebelum kompresi

/** Tangga kompresi: kualitas turun dulu (tajam tetap), lalu dimensi. */
const COMPRESSION_LADDER: ReadonlyArray<{ edge: number; quality: number }> = [
  { edge: 1600, quality: 0.85 },
  { edge: 1600, quality: 0.7 },
  { edge: 1280, quality: 0.7 },
  { edge: 1280, quality: 0.55 },
  { edge: 1024, quality: 0.55 },
  { edge: 1024, quality: 0.4 },
  { edge: 800, quality: 0.4 },
];

/** Encode bitmap ke canvas pada sisi terpanjang `edge` (WebP, fallback JPEG). */
async function encodeAtEdge(bitmap: ImageBitmap, edge: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas tidak tersedia di browser ini');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);

  // WebP mempertahankan transparansi PNG; jangan timpa dengan putih dulu.
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (webp) return webp;

  // Browser tanpa dukungan WebP: JPEG butuh dasar putih — isi DI BELAKANG
  // piksel yang sudah ada lewat komposit 'destination-over'.
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!jpeg) throw new Error('Gagal mengompres gambar');
  return jpeg;
}

/**
 * Kompres hingga ≤ MAX_UPLOAD_BYTES. Melempar Error bila anak tangga terakhir
 * pun masih di atas plafon (gambar sangat besar/ramai detail) — pemanggil
 * menampilkan pesan yang jelas, bukan mengirim file yang pasti ditolak 413.
 */
async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    let smallest: Blob | null = null;
    for (const { edge, quality } of COMPRESSION_LADDER) {
      const blob = await encodeAtEdge(bitmap, edge, quality);
      if (!smallest || blob.size < smallest.size) smallest = blob;
      if (blob.size <= MAX_UPLOAD_BYTES) return blob;
    }
    throw new Error(
      `Gambar masih ${Math.round((smallest?.size ?? 0) / 1024)} KB setelah kompresi maksimal (batas ${Math.round(
        MAX_UPLOAD_BYTES / 1024,
      )} KB). Pilih gambar dengan dimensi atau detail lebih kecil.`,
    );
  } finally {
    bitmap.close?.();
  }
}

export interface QuestionEditorProps {
  mode: 'create' | 'edit';
  questionId?: number;
  groups: QuestionGroup[];
  /** Daftar mapel untuk cascade mapel → kelompok soal. */
  subjects: Array<{ id: number; name: string }>;
  initialGroupId?: number;
  /** Dipanggil setelah simpan; bawa id judul ujian (kelompok) soal tsb. */
  onSaved: (groupId: number) => void;
  onCancel: () => void;
  /** Dipanggil setelah guru membuat mapel baru inline (sinkronisasi induk). */
  onSubjectCreated?: (subject: { id: number; name: string }) => void;
}

export function QuestionEditor({
  mode,
  questionId,
  groups,
  subjects,
  initialGroupId,
  onSaved,
  onCancel,
  onSubjectCreated,
}: QuestionEditorProps) {
  const [loadingDetail, setLoadingDetail] = useState(mode === 'edit');
  const [groupId, setGroupId] = useState<number>(initialGroupId ?? groups[0]?.id ?? 0);
  // '' = semua mapel; 'none' = kelompok lama tanpa mapel; selain itu id mapel.
  const [subjectId, setSubjectId] = useState('');
  const [extraGroups, setExtraGroups] = useState<QuestionGroup[]>([]);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [extraSubjects, setExtraSubjects] = useState<Array<{ id: number; name: string }>>([]);
  const [newSubjectOpen, setNewSubjectOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [type, setType] = useState<QuestionType>('multiple_choice');
  /** Soal esai LAMA (mode edit) tetap dapat diedit; pembuatan esai baru ditutup. */
  const [legacyEssay, setLegacyEssay] = useState(false);
  const [content, setContent] = useState('');
  const [points, setPoints] = useState(4);
  const [explanation, setExplanation] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [options, setOptions] = useState<OptionState[]>([
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // --- toolbar rich text untuk isi soal (lihat src/lib/richtext.ts) -------
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const [formulaOpen, setFormulaOpen] = useState(false);
  // Posisi dropdown rumus: fixed + clamp viewport (pola sama dengan menu
  // profil Topbar). Posisi `absolute left-0 w-56` lama bisa menjebol tepi
  // kanan viewport di layar sempit dan memicu scroll horizontal halaman.
  const formulaBtnRef = useRef<HTMLButtonElement>(null);
  const [formulaPos, setFormulaPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!formulaOpen) return undefined;
    function place() {
      const el = formulaBtnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(224, window.innerWidth - 16);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      setFormulaPos({ top: rect.bottom + 4, left });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [formulaOpen]);
  const [previewOn, setPreviewOn] = useState(false);

  /** Bungkus seleksi (atau sisipkan placeholder) dengan pasangan marker. */
  function wrapSelection(before: string, after: string, placeholder: string) {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = content.slice(start, end) || placeholder;
    setContent(content.slice(0, start) + before + selected + after + content.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  /** Sisip teks di posisi kursor (untuk simbol rumus). */
  function insertAtCursor(text: string) {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    setContent(content.slice(0, start) + text + content.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      const caret = start + text.length;
      ta.setSelectionRange(caret, caret);
    });
  }

  /** Tambah/buang prefix "- " pada setiap baris yang tersentuh seleksi. */
  function toggleList() {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const blockStart = content.lastIndexOf('\n', start - 1) + 1;
    const block = content.slice(blockStart, end);
    const lines = block.split('\n');
    const allListed = lines.every((line) => /^([-•])\s/.test(line) || line.trim() === '');
    const transformed = lines
      .map((line) => (allListed ? line.replace(/^([-•])\s/, '') : line.trim() === '' ? line : `- ${line}`))
      .join('\n');
    setContent(content.slice(0, blockStart) + transformed + content.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(blockStart, blockStart + transformed.length);
    });
  }

  /** Sisip kerangka tautan [teks](https://) dengan https:// terseleksi. */
  function insertLink() {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const label = content.slice(start, end) || 'teks tautan';
    const url = 'https://';
    const next = `${content.slice(0, start)}[${label}](${url})${content.slice(end)}`;
    setContent(next);
    requestAnimationFrame(() => {
      ta.focus();
      const urlStart = start + label.length + 3;
      ta.setSelectionRange(urlStart, urlStart + url.length);
    });
  }

  const TOOLBTN =
    'flex h-8 min-w-8 items-center justify-center rounded px-2 text-[13px] font-semibold text-ink transition-colors hover:bg-surface-soft';
  const FORMULA_SYMBOLS = ['×', '÷', '±', '²', '³', '√', 'π', '∑', '≈', '≤', '≥', '½', '¼', '∞', 'Δ', 'θ'];

  useEffect(() => {
    if (mode !== 'edit' || questionId === undefined) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<import('./types').QuestionDetail>(`/api/questions/${questionId}`);
        if (cancelled) return;
        setType(data.type);
        setLegacyEssay(data.type === 'essay');
        setContent(data.content);
        setPoints(data.points ?? 1);
        setExplanation(data.explanation ?? '');
        setImageUrl(data.imageUrl ?? '');
        setGroupId(data.questionGroupId ?? data.group?.id ?? groupId);
        if (data.type === 'multiple_choice') {
          const opts = (data.options ?? []).map((option) => ({
            text: option.optionText,
            isCorrect: option.isCorrect,
          }));
          setOptions(opts.length >= MIN_OPTIONS ? opts : [
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
          ]);
        }
      } catch (error) {
        if (!cancelled) {
          setFormError(
            error instanceof ApiRequestError
              ? error.body.message
              : 'Gagal memuat soal. Coba lagi.',
          );
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, questionId]);

  const allGroups = useMemo(() => [...groups, ...extraGroups], [groups, extraGroups]);
  const allSubjects = useMemo(() => [...subjects, ...extraSubjects], [subjects, extraSubjects]);

  /** Buat mapel baru (POST /api/subjects) lalu langsung pilih sebagai mapel aktif. */
  async function createSubject() {
    const name = newSubjectName.trim();
    if (name.length < 2) {
      setSubjectError('Nama mata pelajaran minimal 2 karakter.');
      return;
    }
    setSavingSubject(true);
    setSubjectError(null);
    try {
      const { data } = await api.post<{ id: number; name: string }>('/api/subjects', { name });
      setExtraSubjects((current) =>
        current.some((subject) => subject.id === data.id) ? current : [...current, data],
      );
      // Kelompok baru yang dibuat setelah ini otomatis terikat ke mapel ini.
      changeSubject(String(data.id));
      onSubjectCreated?.(data);
      setNewSubjectOpen(false);
      setNewSubjectName('');
    } catch (error) {
      setSubjectError(
        error instanceof ApiRequestError ? error.body.message : 'Gagal membuat mata pelajaran.',
      );
    } finally {
      setSavingSubject(false);
    }
  }

  // Mode edit: daftar kelompok bisa tiba setelah detail soal — selaraskan
  // pilihan mapel dengan kelompok yang sedang dipakai sekali daftar siap.
  useEffect(() => {
    if (subjectId !== '' || !groupId || allGroups.length === 0) return;
    const group = allGroups.find((item) => item.id === groupId);
    if (group?.subjectId) setSubjectId(String(group.subjectId));
  }, [allGroups, groupId, subjectId]);

  const visibleGroups = useMemo(() => {
    if (subjectId === '') return allGroups;
    if (subjectId === 'none') return allGroups.filter((group) => !group.subjectId);
    return allGroups.filter((group) => group.subjectId === Number(subjectId));
  }, [allGroups, subjectId]);

  function changeSubject(value: string) {
    setSubjectId(value);
    const list =
      value === ''
        ? allGroups
        : value === 'none'
          ? allGroups.filter((group) => !group.subjectId)
          : allGroups.filter((group) => group.subjectId === Number(value));
    if (!list.some((group) => group.id === groupId)) {
      setGroupId(list[0]?.id ?? 0);
    }
  }

  async function createGroup() {
    const title = newGroupTitle.trim();
    if (title.length < 3) {
      setGroupError('Judul ujian minimal 3 karakter.');
      return;
    }
    setSavingGroup(true);
    setGroupError(null);
    try {
      const { data } = await api.post<QuestionGroup>('/api/question-groups', {
        title,
        ...(subjectId !== '' && subjectId !== 'none' ? { subjectId: Number(subjectId) } : {}),
      });
      setExtraGroups((current) => [...current, data]);
      setGroupId(data.id);
      setNewGroupOpen(false);
      setNewGroupTitle('');
    } catch (error) {
      setGroupError(
        error instanceof ApiRequestError ? error.body.message : 'Gagal membuat judul ujian.',
      );
    } finally {
      setSavingGroup(false);
    }
  }

  const correctIndex = options.findIndex((option) => option.isCorrect);

  function updateOption(index: number, text: string) {
    setOptions((current) => current.map((option, i) => (i === index ? { ...option, text } : option)));
  }

  function markCorrect(index: number) {
    setOptions((current) => current.map((option, i) => ({ ...option, isCorrect: i === index })));
  }

  function addOption() {
    setOptions((current) =>
      current.length >= MAX_OPTIONS ? current : [...current, { text: '', isCorrect: false }],
    );
  }

  function removeOption(index: number) {
    setOptions((current) => {
      if (current.length <= MIN_OPTIONS) return current;
      const next = current.filter((_, i) => i !== index);
      if (current[index]?.isCorrect && !next.some((option) => option.isCorrect)) {
        next[0] = { ...next[0], isCorrect: true };
      }
      return next;
    });
  }

  /**
   * Pilih gambar: kompres di browser -> unggah ke /api/uploads/question-image
   * -> simpan URL pendek yang dikembalikan. TIDAK lagi mengubah file menjadi
   * data URL base64 di dalam body JSON (penyebab "Data yang dikirim tidak
   * valid": VarChar(500) & plafon body 1 MB).
   */
  async function pickImage(event: React.ChangeEvent<HTMLInputElement>) {
    setImageNotice(null);
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g)$/.test(file.type)) {
      setImageNotice('Format harus PNG atau JPG.');
      return;
    }
    if (file.size > ORIGINAL_MAX_BYTES) {
      setImageNotice('Ukuran file mentah maksimal 20 MB. Hasil akhir tetap dikompres ke maks. 500 KB.');
      return;
    }

    setUploadingImage(true);
    try {
      let payload: Blob = await compressImage(file);
      // Hasil kompresi justru lebih besar (gambar kecil yang sudah optimum)?
      // Kirim aslinya HANYA bila tetap di bawah plafon server — server menolak
      // apa pun di atas UPLOAD_MAX_BYTES (500 KB), sekecil apa pun selisihnya.
      if (payload.size >= file.size && file.size <= MAX_UPLOAD_BYTES) payload = file;

      const ext = payload.type === 'image/jpeg' ? 'jpg' : 'webp';
      const form = new FormData();
      form.append('file', payload, `soal.${ext}`);
      const { data } = await api.upload<{ url: string }>('/api/uploads/question-image', form);
      setImageUrl(data.url);
    } catch (error) {
      setImageNotice(
        error instanceof ApiRequestError
          ? error.body.message
          : 'Gagal mengunggah gambar. Coba lagi.',
      );
    } finally {
      setUploadingImage(false);
    }
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!groupId) next.questionGroupId = 'Pilih judul ujian.';
    if (!content.trim()) next.content = 'Isi pertanyaan soal.';
    if (!Number.isFinite(points) || points < 1) next.points = 'Bobot poin minimal 1.';
    if (type === 'multiple_choice') {
      if (options.length < MIN_OPTIONS) next.options = 'Minimal dua opsi jawaban.';
      if (options.some((option) => !option.text.trim())) next.options = 'Semua opsi harus terisi.';
      if (options.filter((option) => option.isCorrect).length !== 1) {
        next.correct = 'Tandai tepat satu jawaban benar.';
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function save() {
    setFormError(null);
    // Jangan submit sebelum upload gambar selesai — imageUrl masih lama/kosong.
    if (uploadingImage) {
      setFormError('Tunggu gambar selesai diunggah.');
      return;
    }
    if (!validate()) return;
    setSaving(true);
    const body: QuestionSaveBody = {
      questionGroupId: groupId,
      type,
      content: content.trim(),
      points,
      ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(type === 'multiple_choice'
        ? {
            options: options.map((option, index) => ({
              optionLabel: optionLabel(index),
              optionText: option.text.trim(),
              isCorrect: option.isCorrect,
            })),
          }
        : {}),
    };
    try {
      if (mode === 'edit' && questionId !== undefined) {
        await api.put(`/api/questions/${questionId}`, body);
      } else {
        await api.post('/api/questions', body);
      }
      onSaved(groupId);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setFormError(error.body.message);
        setErrors((current) => ({ ...current, ...error.fieldErrors }));
      } else {
        setFormError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (loadingDetail) {
    return <p className="py-12 text-center text-sm text-muted">Memuat soal…</p>;
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* Kolom kiri: isi soal */}
      <div className="flex min-w-0 flex-col gap-5">
        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pertanyaan</h2>
          {/* Toolbar rich text — membungkus seleksi dengan markup yang
              dirender oleh <RichText/> (lib/richtext.ts). B/I/U/Daftar/Rumus/
              Tautan kini berfungsi, bukan ornamen desain lagi. */}
          <div
            role="toolbar"
            aria-label="Format teks soal"
            className="flex flex-wrap items-center gap-1 rounded-t-field border border-line bg-canvas px-2 py-1.5"
          >
            <button type="button" title="Tebal (**teks**)" className={TOOLBTN} onClick={() => wrapSelection('**', '**', 'tebal')}>
              <span className="font-bold">B</span>
            </button>
            <button type="button" title="Miring (*teks*)" className={TOOLBTN} onClick={() => wrapSelection('*', '*', 'miring')}>
              <span className="italic">I</span>
            </button>
            <button type="button" title="Garis bawah (__teks__)" className={TOOLBTN} onClick={() => wrapSelection('__', '__', 'garis bawah')}>
              <span className="underline">U</span>
            </button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <button type="button" title="Daftar (baris diawali '- ')" className={TOOLBTN} onClick={toggleList}>
              Daftar
            </button>
            <div className="relative">
              <button
                ref={formulaBtnRef}
                type="button"
                title="Sisip lambang / rumus"
                aria-expanded={formulaOpen}
                className={TOOLBTN}
                onClick={() => setFormulaOpen((open) => !open)}
              >
                Rumus
              </button>
              {formulaOpen && formulaPos ? (
                <div
                  style={{
                    position: 'fixed',
                    top: formulaPos.top,
                    left: formulaPos.left,
                    width: 'min(224px, calc(100vw - 16px))',
                  }}
                  className="z-50 rounded-card border border-line bg-surface p-2 shadow-panel"
                >
                  <div className="grid grid-cols-8 gap-1">
                    {FORMULA_SYMBOLS.map((symbol) => (
                      <button
                        key={symbol}
                        type="button"
                        className="flex h-7 items-center justify-center rounded text-sm text-ink hover:bg-surface-soft"
                        onClick={() => {
                          insertAtCursor(symbol);
                          setFormulaOpen(false);
                        }}
                      >
                        {symbol}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={cn(TOOLBTN, 'mt-1.5 w-full justify-start text-[12px] text-muted')}
                    onClick={() => {
                      wrapSelection('$', '$', 'E = mc^2');
                      setFormulaOpen(false);
                    }}
                  >
                    Bungkus sebagai rumus inline $…$
                  </button>
                </div>
              ) : null}
            </div>
            <button type="button" title="Sisip tautan [teks](https://…)" className={TOOLBTN} onClick={insertLink}>
              Tautan
            </button>
            <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            <button
              type="button"
              className={cn(TOOLBTN, previewOn && 'bg-primary-soft text-primary-strong')}
              onClick={() => setPreviewOn((on) => !on)}
              aria-pressed={previewOn}
            >
              Pratinjau
            </button>
          </div>
          <Textarea
            ref={contentRef}
            label={type === 'essay' ? 'Soal' : 'Pertanyaan'}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            error={errors.content}
            placeholder={
              type === 'essay'
                ? 'Tuliskan soal esai di sini…'
                : 'Contoh: Akar-akar persamaan x² − 5x + 6 = 0 adalah …'
            }
            className="min-h-[120px] rounded-t-none text-base"
          />
          {previewOn ? (
            <div className="rounded-field border border-dashed border-line bg-canvas p-4">
              <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Pratinjau (sama seperti yang dilihat siswa)</p>
              {content.trim() ? <RichText text={content} /> : <p className="text-sm text-muted">Tulis soal dulu untuk melihat pratinjau.</p>}
            </div>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(event) => void pickImage(event)}
          />
          {uploadingImage ? (
            <div className="flex h-[100px] w-full items-center justify-center gap-3 rounded-field border border-dashed border-line-strong bg-surface-soft text-[13px] font-semibold text-muted">
              Mengompres &amp; mengunggah gambar…
            </div>
          ) : imageUrl ? (
            <div className="flex items-center gap-3 rounded-field border border-line bg-surface-soft p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt="Gambar soal" className="h-16 w-16 rounded-field border border-line object-contain" />
              <div className="flex flex-1 flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                  Ganti gambar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setImageUrl('')}>
                  Hapus gambar
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex h-[100px] w-full items-center justify-center gap-3 rounded-field border border-dashed border-line-strong bg-surface transition-colors hover:bg-surface-soft"
            >
              <Icon name="image-plus" size={20} />
              <span className="flex flex-col items-start text-left leading-normal">
                <span className="text-[13px] font-semibold text-ink">Tambahkan gambar (opsional)</span>
                <span className="text-xs text-muted">PNG atau JPG · hasil akhir maks. 500 KB · otomatis dikecilkan &amp; dikompres</span>
              </span>
            </button>
          )}
          {imageNotice ? <p className="text-xs text-danger">{imageNotice}</p> : null}
        </section>

        {type === 'multiple_choice' ? (
          <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-brand">Pilihan jawaban</h2>
              <Button
                size="sm"
                variant="secondary"
                onClick={addOption}
                disabled={options.length >= MAX_OPTIONS}
              >
                + Tambah Opsi
              </Button>
            </div>
            {errors.options ? <p className="text-xs text-danger">{errors.options}</p> : null}
            {errors.correct ? <p className="text-xs text-danger">{errors.correct}</p> : null}
            <div className="flex flex-col gap-3">
              {options.map((option, index) => (
                <div key={index} className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-ink">
                    Opsi {optionLabel(index)}
                  </span>
                  {/* flex-wrap + basis-full di <sm: input opsi mendapat satu
                      baris penuh (nyaman mengetik di HP), tombol Benar/Hapus
                      turun ke baris kedua; sm+ kembali sebaris seperti dulu. */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className={cn(
                        'flex min-h-[46px] min-w-0 grow basis-full items-center gap-2 rounded-field border bg-surface px-3 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25 sm:basis-0',
                        errors.options ? 'border-danger' : 'border-line',
                      )}
                    >
                      <input
                        value={option.text}
                        onChange={(event) => updateOption(index, event.target.value)}
                        placeholder={`Isi teks opsi ${optionLabel(index)}`}
                        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
                      />
                    </div>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={option.isCorrect}
                      title="Tandai sebagai jawaban benar"
                      onClick={() => markCorrect(index)}
                      className={cn(
                        'flex h-[46px] shrink-0 items-center gap-1.5 rounded-field border px-3 text-[13px] font-semibold transition-colors',
                        option.isCorrect
                          ? 'border-primary bg-primary-soft text-primary-strong'
                          : 'border-line bg-surface text-muted hover:bg-surface-soft',
                      )}
                    >
                      <Icon name="circle-check" size={16} />
                      Benar
                    </button>
                    <button
                      type="button"
                      title={`Hapus opsi ${optionLabel(index)}`}
                      aria-label={`Hapus opsi ${optionLabel(index)}`}
                      onClick={() => removeOption(index)}
                      disabled={options.length <= MIN_OPTIONS}
                      className="flex size-[46px] shrink-0 items-center justify-center rounded-field border border-line bg-surface text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-6 shadow-panel">
            <h2 className="text-lg font-semibold text-brand">Jawaban esai</h2>
            <p className="text-[13px] text-muted">
              Soal esai tidak memiliki opsi pilihan ganda. Jawaban siswa dinilai manual pada
              halaman koreksi setelah quiz selesai.
            </p>
          </section>
        )}

        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pembahasan</h2>
          <Textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            maxLength={LIMITS.explanation}
            placeholder="Penjelasan jawaban benar (opsional, tampil di hasil siswa bila diizinkan)…"
            error={errors.explanation}
          />
        </section>
      </div>

      {/* Kolom kanan: pengaturan & aksi */}
      <div className="flex min-w-0 flex-col gap-5">
        <section className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-6 shadow-panel">
          <h2 className="text-lg font-semibold text-brand">Pengaturan</h2>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-ink">Tipe Soal *</span>
            {legacyEssay ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {(['multiple_choice', 'essay'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setType(value)}
                      className={cn(
                        'h-11 rounded-field border text-sm font-semibold transition-colors',
                        type === value
                          ? 'border-primary bg-primary text-white'
                          : 'border-line-strong bg-surface text-ink hover:bg-surface-soft',
                      )}
                    >
                      {value === 'multiple_choice' ? 'Pilihan Ganda' : 'Esai'}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted">
                  Soal esai lama tetap dapat diedit; tipe esai tidak lagi tersedia untuk soal baru.
                </p>
              </>
            ) : (
              <>
                <div className="flex h-11 items-center justify-center rounded-field border border-primary bg-primary text-sm font-semibold text-white">
                  Pilihan Ganda
                </div>
                <p className="text-xs text-muted">
                  Bank soal dibatasi tipe pilihan ganda — tipe esai dinonaktifkan.
                </p>
              </>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Mata pelajaran *"
              value={subjectId}
              onChange={(event) => changeSubject(event.target.value)}
            >
              <option value="">Semua mapel</option>
              {allSubjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
              <option value="none">Tanpa mapel (judul lama)</option>
            </Select>
            <Select
              label="Judul ujian *"
              value={groupId || ''}
              onChange={(event) => setGroupId(Number(event.target.value))}
              error={errors.questionGroupId}
            >
              <option value="" disabled>
                Pilih judul ujian
              </option>
              {visibleGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {subjectId === '' && group.subject ? `${group.subject.name} / ${group.title}` : group.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => {
                  setNewSubjectOpen((current) => !current);
                  setSubjectError(null);
                }}
                className="self-start text-xs font-semibold text-primary hover:underline"
              >
                + Mapel baru
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewGroupOpen((current) => !current);
                  setGroupError(null);
                }}
                className="self-start text-xs font-semibold text-primary hover:underline"
              >
                + Judul ujian baru
              </button>
            </div>
            {newSubjectOpen ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-start gap-2">
                  <Input
                    value={newSubjectName}
                    onChange={(event) => setNewSubjectName(event.target.value)}
                    placeholder="Nama mapel (mis. Matematika)"
                    maxLength={LIMITS.subjectName}
                  />
                  <Button type="button" variant="secondary" onClick={createSubject} loading={savingSubject}>
                    Simpan
                  </Button>
                </div>
                <p className="text-xs text-muted">
                  Mapel baru langsung terpilih — judul ujian yang dibuat berikutnya otomatis
                  masuk ke mapel ini.
                </p>
              </div>
            ) : null}
            {subjectError ? <p className="text-xs text-danger">{subjectError}</p> : null}
            {newGroupOpen ? (
              <div className="flex items-start gap-2">
                <Input
                  value={newGroupTitle}
                  onChange={(event) => setNewGroupTitle(event.target.value)}
                  placeholder="Judul ujian (mis. UTS Bab 1 — Fungsi Kuadrat)"
                  maxLength={LIMITS.groupTitle}
                />
                <Button type="button" variant="secondary" onClick={createGroup} loading={savingGroup}>
                  Simpan
                </Button>
              </div>
            ) : null}
            {groupError ? <p className="text-xs text-danger">{groupError}</p> : null}
          </div>
          <Input
            label="Bobot Poin *"
            type="number"
            min={1}
            max={LIMITS.pointsMax}
            value={String(points)}
            onChange={(event) => setPoints(Number(event.target.value))}
            error={errors.points}
          />
          {type === 'multiple_choice' ? (
            <Select
              label="Jawaban Benar *"
              value={String(correctIndex)}
              onChange={(event) => markCorrect(Number(event.target.value))}
              error={errors.correct}
            >
              <option value="-1" disabled>
                Belum dipilih
              </option>
              {options.map((option, index) => (
                <option key={index} value={index}>
                  {optionLabel(index)}
                  {option.text.trim() ? ` — ${option.text.trim()}` : ''}
                </option>
              ))}
            </Select>
          ) : null}
        </section>

        {type === 'multiple_choice' && correctIndex >= 0 ? (
          <div className="flex items-start gap-3 rounded-field bg-primary-soft p-4">
            <Icon name="circle-check" size={20} />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-semibold text-primary-strong">
                Kunci jawaban: {optionLabel(correctIndex)}
              </p>
              <p className="text-[13px] text-ink">
                Setiap jawaban benar memperoleh {points} poin. Jawaban salah memperoleh 0 poin.
              </p>
            </div>
          </div>
        ) : null}

        {formError ? (
          <p className="rounded-field bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <Button onClick={save} loading={saving} className="w-full">
            {mode === 'edit' ? 'Simpan Perubahan' : 'Simpan'}
          </Button>
          <Button variant="secondary" onClick={onCancel} className="w-full">
            Batal
          </Button>
        </div>
      </div>
    </div>
  );
}
