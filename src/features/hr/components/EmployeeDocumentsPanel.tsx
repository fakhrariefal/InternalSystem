import {
  Download,
  Eye,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  NativeSelect,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import type { HrDocumentCategory, HrEmployeeDocument } from '../../../models/hrTypes';
import {
  processAndSaveHrDocument,
  removeHrDocumentBinary,
  resolveHrDocumentPreviewUrl,
} from '../../../services/hrDocumentStore';
import {
  formatDocSizeBadge,
  HR_DOC_ACCEPT_ATTR,
  HR_DOC_CATEGORY_LABELS,
  HR_DOC_CATEGORY_OPTIONS,
  HR_DOC_MAX_FILES_PER_EMPLOYEE,
  inferDocumentCategoryFromName,
} from '../utils/hrDocumentHelpers';

interface EmployeeDocumentsPanelProps {
  employeeId: string;
  companyId: string;
  authMode?: string;
  uploadedBy?: string;
  documents: HrEmployeeDocument[];
  canUpload: boolean;
  onChange: (nextDocs: HrEmployeeDocument[]) => void;
  /** Tracks newly uploaded docs inside an unsaved modal so parent can clean up on Cancel. */
  onTrackNewDoc?: (doc: HrEmployeeDocument) => void;
  /** When true, caller handles deleting stored binaries on Save instead of immediately. */
  deferBinaryDelete?: boolean;
  onDeleteDoc?: (doc: HrEmployeeDocument) => void;
  /** Compact mode slightly tightens vertical padding when nested inside the employee form modal. */
  compact?: boolean;
}

export function EmployeeDocumentsPanel({
  employeeId,
  companyId,
  authMode,
  uploadedBy,
  documents,
  canUpload,
  onChange,
  onTrackNewDoc,
  deferBinaryDelete = false,
  onDeleteDoc,
  compact = false,
}: EmployeeDocumentsPanelProps) {
  const { tr } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultCategory, setDefaultCategory] = useState<'AUTO' | HrDocumentCategory>('AUTO');
  const [processingCount, setProcessingCount] = useState(0);
  const [dragging, setDragging] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<HrEmployeeDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewRevokeRef = useRef<(() => void) | null>(null);

  const closePreview = () => {
    setPreviewDoc(null);
    setPreviewUrl(null);
    if (previewRevokeRef.current) {
      previewRevokeRef.current();
      previewRevokeRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (previewRevokeRef.current) {
        previewRevokeRef.current();
        previewRevokeRef.current = null;
      }
    };
  }, []);

  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || !canUpload) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = HR_DOC_MAX_FILES_PER_EMPLOYEE - documents.length;
    if (remainingSlots <= 0) {
      toast.error(
        tr(
          `Batas maksimal ${HR_DOC_MAX_FILES_PER_EMPLOYEE} dokumen per karyawan tercapai.`,
          `Maximum of ${HR_DOC_MAX_FILES_PER_EMPLOYEE} documents per employee reached.`
        )
      );
      return;
    }

    const batch = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      toast.warning(
        tr(
          `Hanya ${remainingSlots} file pertama yang diproses (maks. ${HR_DOC_MAX_FILES_PER_EMPLOYEE} dokumen/karyawan).`,
          `Only the first ${remainingSlots} files were processed (max ${HR_DOC_MAX_FILES_PER_EMPLOYEE} per employee).`
        )
      );
    }

    setProcessingCount(batch.length);
    const added: HrEmployeeDocument[] = [];
    const errors: string[] = [];

    for (const file of batch) {
      try {
        const chosenCategory =
          defaultCategory === 'AUTO'
            ? inferDocumentCategoryFromName(file.name)
            : defaultCategory;
        const saved = await processAndSaveHrDocument({
          file,
          employeeId,
          companyId,
          authMode,
          category: chosenCategory,
          uploadedBy,
        });
        added.push(saved);
        onTrackNewDoc?.(saved);
      } catch (err) {
        errors.push(
          err instanceof Error
            ? err.message
            : tr(`Gagal memproses "${file.name}".`, `Failed to process "${file.name}".`)
        );
      } finally {
        setProcessingCount((c) => Math.max(0, c - 1));
      }
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    if (added.length > 0) {
      onChange([...added, ...documents]);
      const compressedCount = added.filter((d) => d.compressed).length;
      toast.success(
        compressedCount > 0
          ? tr(
              `${added.length} dokumen berhasil diunggah (${compressedCount} foto dikompresi otomatis).`,
              `${added.length} documents uploaded (${compressedCount} photos auto-compressed).`
            )
          : tr(
              `${added.length} dokumen berhasil diunggah.`,
              `${added.length} documents uploaded.`
            )
      );
    }

    for (const message of errors) {
      toast.error(message);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!canUpload) return;
    void handleFilesSelected(e.dataTransfer.files);
  };

  const handleCategoryChange = (docId: string, category: HrDocumentCategory) => {
    onChange(documents.map((d) => (d.id === docId ? { ...d, category } : d)));
  };

  const handleRemove = async (doc: HrEmployeeDocument) => {
    onChange(documents.filter((d) => d.id !== doc.id));
    if (deferBinaryDelete) {
      onDeleteDoc?.(doc);
    } else {
      await removeHrDocumentBinary(doc);
    }
    toast.success(tr(`Dokumen "${doc.fileName}" dihapus.`, `Document "${doc.fileName}" removed.`));
  };

  const handleOpenPreview = async (doc: HrEmployeeDocument) => {
    setPreviewDoc(doc);
    setPreviewLoading(true);
    try {
      if (previewRevokeRef.current) {
        previewRevokeRef.current();
        previewRevokeRef.current = null;
      }
      const resolved = await resolveHrDocumentPreviewUrl(doc);
      previewRevokeRef.current = resolved.revoke;
      setPreviewUrl(resolved.url);
    } catch (err) {
      setPreviewDoc(null);
      toast.error(
        err instanceof Error
          ? err.message
          : tr('Gagal membuka pratinjau dokumen.', 'Failed to open document preview.')
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async (doc: HrEmployeeDocument) => {
    try {
      const resolved = await resolveHrDocumentPreviewUrl(doc);
      try {
        const a = document.createElement('a');
        a.href = resolved.url;
        a.download = doc.fileName;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } finally {
        setTimeout(() => resolved.revoke(), 4000);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : tr('Gagal mengunduh dokumen.', 'Failed to download document.')
      );
    }
  };

  const isBusy = processingCount > 0;

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Header row with default category selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1B3A] dark:text-white">
          <Paperclip className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
          <span>
            {tr('Arsip Dokumen Karyawan', 'Employee Documents')} ({documents.length}/
            {HR_DOC_MAX_FILES_PER_EMPLOYEE})
          </span>
        </div>
        {canUpload && (
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-slate-500 whitespace-nowrap">
              {tr('Jenis default:', 'Default type:')}
            </span>
            <NativeSelect
              className="h-7 text-[11px] w-48"
              aria-label={tr('Jenis dokumen default', 'Default document type')}
              value={defaultCategory}
              onChange={(e) => setDefaultCategory(e.target.value as 'AUTO' | HrDocumentCategory)}
            >
              <option value="AUTO">{tr('Otomatis (nama file)', 'Auto-detect')}</option>
              {HR_DOC_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>

      {/* Multi-file Dropzone */}
      {canUpload && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border-2 border-dashed transition-colors px-3 py-3 text-center ${
            dragging
              ? 'border-[#1B5E99] bg-sky-50/70 dark:bg-sky-500/10'
              : 'border-slate-300 dark:border-[#2A364F] bg-slate-50/70 dark:bg-white/[0.02]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={HR_DOC_ACCEPT_ATTR}
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="text-left space-y-0.5">
              <div className="text-xs font-medium text-[#0B1B3A] dark:text-slate-100">
                {tr(
                  'Tarik & lepas file atau pilih banyak dokumen sekaligus',
                  'Drag & drop files or select multiple documents at once'
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr(
                  'PDF maks. 1 MB per file · Foto (JPG/PNG/WEBP/HEIC) otomatis dikompresi kecil sebelum disimpan.',
                  'PDF max 1 MB per file · Photos (JPG/PNG/WEBP/HEIC) are automatically compressed before saving.'
                )}
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="shrink-0"
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {tr(`Memproses (${processingCount})...`, `Processing (${processingCount})...`)}
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  {tr('Pilih File / Foto', 'Upload Files')}
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Document List */}
      {documents.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-white/60 dark:bg-white/[0.01] px-3 py-4 text-center text-[11px] text-slate-500">
          {tr(
            'Belum ada dokumen diunggah (KTP, NPWP, BPJS, Kontrak/PKWT, Ijazah, dll).',
            'No documents uploaded yet (ID, tax card, BPJS, contract, diploma, etc.).'
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-[#1F293B] rounded-lg border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#0F172A] overflow-hidden">
          {documents.map((doc) => {
            const isPdf = doc.mimeType === 'application/pdf';
            return (
              <li
                key={doc.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50/70 dark:hover:bg-white/[0.02]"
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                  <div
                    className={`mt-0.5 sm:mt-0 h-8 w-8 rounded-md flex items-center justify-center shrink-0 ${
                      isPdf
                        ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                        : 'bg-sky-50 text-[#1B5E99] dark:bg-sky-500/15 dark:text-sky-400'
                    }`}
                  >
                    {isPdf ? <FileText className="h-4 w-4" /> : <FileImage className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate" title={doc.fileName}>
                      {doc.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span
                        className={
                          doc.compressed
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium tabular-nums'
                            : 'tabular-nums'
                        }
                      >
                        {formatDocSizeBadge(doc)}
                      </span>
                      <span>· {(doc.uploadedAt || '').slice(0, 10) || '-'}</span>
                      {doc.storageKind === 'supabase' && (
                        <span className="text-[#1B5E99] dark:text-sky-400">Cloud</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 shrink-0">
                  {canUpload ? (
                    <NativeSelect
                      className="h-7 text-[11px] w-40"
                      aria-label={tr(`Kategori ${doc.fileName}`, `Category for ${doc.fileName}`)}
                      value={doc.category}
                      onChange={(e) =>
                        handleCategoryChange(doc.id, e.target.value as HrDocumentCategory)
                      }
                    >
                      {HR_DOC_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <span className="rounded bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {HR_DOC_CATEGORY_LABELS[doc.category]}
                    </span>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => void handleOpenPreview(doc)}
                    title={tr('Lihat dokumen', 'Preview document')}
                    aria-label={tr(`Lihat ${doc.fileName}`, `Preview ${doc.fileName}`)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => void handleDownload(doc)}
                    title={tr('Unduh dokumen', 'Download document')}
                    aria-label={tr(`Unduh ${doc.fileName}`, `Download ${doc.fileName}`)}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  {canUpload && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-slate-400 hover:text-red-500"
                      onClick={() => void handleRemove(doc)}
                      title={tr('Hapus dokumen', 'Delete document')}
                      aria-label={tr(`Hapus ${doc.fileName}`, `Delete ${doc.fileName}`)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* INLINE DOCUMENT PREVIEW MODAL (PDF & IMAGE) */}
      <Dialog
        open={Boolean(previewDoc)}
        onOpenChange={(open) => {
          if (!open) closePreview();
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{previewDoc?.fileName || 'Pratinjau Dokumen'}</DialogTitle>
            <DialogDescription>
              {previewDoc
                ? `${HR_DOC_CATEGORY_LABELS[previewDoc.category]} · ${formatDocSizeBadge(previewDoc)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex items-center justify-center bg-slate-100/70 dark:bg-black/30 rounded-lg min-h-[320px] max-h-[65vh] overflow-auto p-2">
            {previewLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-10">
                <Loader2 className="h-4 w-4 animate-spin" />
                {tr('Memuat dokumen...', 'Loading document...')}
              </div>
            ) : previewDoc && previewUrl ? (
              previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.fileName}
                  className="w-full h-[60vh] rounded border border-slate-200 dark:border-[#1F293B] bg-white"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={previewDoc.fileName}
                  className="max-h-[60vh] max-w-full object-contain rounded shadow-sm"
                />
              )
            ) : null}
          </DialogBody>
          <DialogFooter>
            {previewDoc && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDownload(previewDoc)}
              >
                <Download className="h-4 w-4" />
                {tr('Unduh File', 'Download File')}
              </Button>
            )}
            <Button type="button" variant="accent" onClick={closePreview}>
              {tr('Tutup', 'Close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
