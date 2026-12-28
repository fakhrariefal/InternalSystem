import type { HrDocumentCategory, HrEmployeeDocument } from '../../../models/hrTypes';
import { formatFileSizeLabel } from '../../../utils/mediaUtils';

/** Strict 1 MB limit per PDF file as required for employee documents. */
export const HR_DOC_MAX_PDF_BYTES = 1024 * 1024;
/** Generous pre-compression limit for camera/phone photos before auto-compressing. */
export const HR_DOC_MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
/** Soft cap per employee record to keep HR records clean. */
export const HR_DOC_MAX_FILES_PER_EMPLOYEE = 20;

export const HR_DOC_ACCEPT_ATTR =
  'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif';

export const HR_DOC_CATEGORY_LABELS: Record<HrDocumentCategory, string> = {
  KTP: 'KTP',
  NPWP: 'NPWP',
  BPJS: 'BPJS (Kes / TK)',
  KONTRAK: 'Kontrak / PKWT',
  IJAZAH: 'Ijazah / Transkrip',
  KK: 'Kartu Keluarga (KK)',
  SKCK: 'SKCK',
  SERTIFIKAT: 'Sertifikat / Lisensi',
  LAINNYA: 'Lainnya',
};

export const HR_DOC_CATEGORY_OPTIONS: Array<{ value: HrDocumentCategory; label: string }> = [
  { value: 'KTP', label: HR_DOC_CATEGORY_LABELS.KTP },
  { value: 'NPWP', label: HR_DOC_CATEGORY_LABELS.NPWP },
  { value: 'BPJS', label: HR_DOC_CATEGORY_LABELS.BPJS },
  { value: 'KONTRAK', label: HR_DOC_CATEGORY_LABELS.KONTRAK },
  { value: 'IJAZAH', label: HR_DOC_CATEGORY_LABELS.IJAZAH },
  { value: 'KK', label: HR_DOC_CATEGORY_LABELS.KK },
  { value: 'SKCK', label: HR_DOC_CATEGORY_LABELS.SKCK },
  { value: 'SERTIFIKAT', label: HR_DOC_CATEGORY_LABELS.SERTIFIKAT },
  { value: 'LAINNYA', label: HR_DOC_CATEGORY_LABELS.LAINNYA },
];

export type EmployeeDocKind = 'pdf' | 'image' | 'unsupported';

export function classifyEmployeeDocumentFile(file: {
  name?: string;
  type?: string;
}): EmployeeDocKind {
  const mime = (file.type || '').trim().toLowerCase();
  const name = (file.name || '').trim().toLowerCase();

  if (mime === 'application/pdf' || (!mime && /\.pdf$/i.test(name)) || /\.pdf$/i.test(name)) {
    return 'pdf';
  }
  if (mime === 'image/svg+xml' || mime === 'image/gif') {
    return 'unsupported';
  }
  if (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    /\.(jpe?g|png|webp|heic|heif)$/i.test(name)
  ) {
    return 'image';
  }
  return 'unsupported';
}

export type ValidateEmployeeDocResult =
  | { valid: true; kind: 'pdf' | 'image' }
  | { valid: false; reason: string };

export function validateEmployeeDocumentFile(file: {
  name?: string;
  type?: string;
  size: number;
}): ValidateEmployeeDocResult {
  const name = file.name || 'file';
  const kind = classifyEmployeeDocumentFile(file);

  if (kind === 'unsupported') {
    return {
      valid: false,
      reason: `Format file "${name}" tidak didukung. Gunakan PDF atau foto (JPG, PNG, WEBP, HEIC).`,
    };
  }

  const size = Math.max(0, Number(file.size) || 0);
  if (size === 0) {
    return {
      valid: false,
      reason: `File "${name}" kosong (0 byte).`,
    };
  }

  if (kind === 'pdf' && size > HR_DOC_MAX_PDF_BYTES) {
    return {
      valid: false,
      reason: `PDF "${name}" berukuran ${formatFileSizeLabel(size)}, melebihi batas maksimal 1 MB per file.`,
    };
  }

  if (kind === 'image' && size > HR_DOC_MAX_RAW_IMAGE_BYTES) {
    return {
      valid: false,
      reason: `Foto "${name}" berukuran ${formatFileSizeLabel(size)}, melebihi batas awal 20 MB sebelum kompresi.`,
    };
  }

  return { valid: true, kind };
}

export function inferDocumentCategoryFromName(fileName: string): HrDocumentCategory {
  const normalized = (fileName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (/\be?ktp\b|\bnik\b/.test(normalized)) return 'KTP';
  if (/\bnpwp\b|\bpajak\b|\btax\b/.test(normalized)) return 'NPWP';
  if (/bpjs|jamsostek|\bkis\b/.test(normalized)) return 'BPJS';
  if (/kontrak|pkwt|pkwtt|\bspk\b|offering|perjanjian/.test(normalized)) return 'KONTRAK';
  if (/ijazah|transkrip|diploma|\bskl\b/.test(normalized)) return 'IJAZAH';
  if (/\bkk\b|kartu keluarga/.test(normalized)) return 'KK';
  if (/skck|polisi/.test(normalized)) return 'SKCK';
  if (/sertifikat|\bcert\b|lisensi|pelatihan|\bsim\b/.test(normalized)) return 'SERTIFIKAT';
  return 'LAINNYA';
}

export function formatDocSizeBadge(doc: Pick<
  HrEmployeeDocument,
  'originalSizeBytes' | 'storedSizeBytes' | 'compressed' | 'savingsPercent' | 'mimeType'
>): string {
  const isPdf = doc.mimeType === 'application/pdf';
  if (isPdf) {
    return `${formatFileSizeLabel(doc.storedSizeBytes)} · PDF`;
  }
  const savings =
    typeof doc.savingsPercent === 'number'
      ? doc.savingsPercent
      : doc.originalSizeBytes > 0 && doc.storedSizeBytes < doc.originalSizeBytes
      ? Math.round(((doc.originalSizeBytes - doc.storedSizeBytes) / doc.originalSizeBytes) * 100)
      : 0;
  if (doc.compressed && savings > 0) {
    return `${formatFileSizeLabel(doc.originalSizeBytes)} → ${formatFileSizeLabel(doc.storedSizeBytes)} (-${savings}%)`;
  }
  return `${formatFileSizeLabel(doc.storedSizeBytes)} · Foto`;
}

export function deriveDocFlagsFromDocuments(
  documents: HrEmployeeDocument[] | undefined,
  fallbackKtp: boolean,
  fallbackContract: boolean
): { hasKtpDoc: boolean; hasContractDoc: boolean } {
  const list = documents || [];
  const hasKtpUploaded = list.some((d) => d.category === 'KTP');
  const hasContractUploaded = list.some((d) => d.category === 'KONTRAK');
  return {
    hasKtpDoc: hasKtpUploaded || fallbackKtp,
    hasContractDoc: hasContractUploaded || fallbackContract,
  };
}
