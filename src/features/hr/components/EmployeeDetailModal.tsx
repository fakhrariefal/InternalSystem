import {
  Briefcase,
  CalendarDays,
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Paperclip,
  Phone,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
  StatusLabel,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import { formatCurrency } from '../../../models/erpShared';
import type {
  EmploymentStatus,
  HrAttendanceLog,
  HrEmployee,
  HrEmployeeDocument,
  HrLeaveRequest,
} from '../../../models/hrTypes';
import { resolveHrDocumentPreviewUrl } from '../../../services/hrDocumentStore';
import {
  formatDocSizeBadge,
  HR_DOC_CATEGORY_LABELS,
} from '../utils/hrDocumentHelpers';
import {
  computeAttendanceSummary,
  computeEmployeeLeaveBalance,
} from '../utils/hrHelpers';

const STATUS_LABELS: Record<EmploymentStatus, string> = {
  TETAP: 'Tetap (PKWTT)',
  KONTRAK: 'Kontrak (PKWT)',
  PROBATION: 'Probation',
  MAGANG: 'Magang',
  RESIGN: 'Resign',
};

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface EmployeeDetailModalProps {
  employee: HrEmployee | null;
  attendanceLogs: HrAttendanceLog[];
  leaveRequests: HrLeaveRequest[];
  currentMonth: string;
  currentYear: number;
  canManageHr: boolean;
  canViewSensitive: boolean;
  canAccessDocs: boolean;
  onClose: () => void;
  onEdit: (emp: HrEmployee) => void;
  onManageDocuments: (emp: HrEmployee) => void;
}

export function EmployeeDetailModal({
  employee,
  attendanceLogs,
  leaveRequests,
  currentMonth,
  currentYear,
  canManageHr,
  canViewSensitive,
  canAccessDocs,
  onClose,
  onEdit,
  onManageDocuments,
}: EmployeeDetailModalProps) {
  const { tr } = useI18n();
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<HrEmployeeDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewRevokeRef = useRef<(() => void) | null>(null);

  const docs = useMemo(() => employee?.documents || [], [employee]);

  // Resolve real thumbnail URLs for uploaded image documents (IndexedDB / Supabase / inline)
  useEffect(() => {
    if (!employee || !canAccessDocs || docs.length === 0) {
      setThumbUrls({});
      return;
    }

    let cancelled = false;
    const revokers: Array<() => void> = [];

    const loadThumbs = async () => {
      const next: Record<string, string> = {};
      await Promise.all(
        docs
          .filter((d) => d.mimeType !== 'application/pdf')
          .map(async (doc) => {
            try {
              const resolved = await resolveHrDocumentPreviewUrl(doc);
              if (cancelled) {
                resolved.revoke();
                return;
              }
              revokers.push(resolved.revoke);
              next[doc.id] = resolved.url;
            } catch {
              // fallback to icon tile cleanly
            }
          })
      );
      if (!cancelled) {
        setThumbUrls(next);
      }
    };

    void loadThumbs();

    return () => {
      cancelled = true;
      for (const r of revokers) r();
    };
  }, [employee, canAccessDocs, docs]);

  useEffect(() => {
    return () => {
      if (previewRevokeRef.current) {
        previewRevokeRef.current();
        previewRevokeRef.current = null;
      }
    };
  }, []);

  const closePreview = () => {
    setPreviewDoc(null);
    setPreviewUrl(null);
    if (previewRevokeRef.current) {
      previewRevokeRef.current();
      previewRevokeRef.current = null;
    }
  };

  const handleOpenPreview = async (doc: HrEmployeeDocument) => {
    setPreviewDoc(doc);
    setPreviewLoading(true);
    try {
      if (previewRevokeRef.current) {
        previewRevokeRef.current();
        previewRevokeRef.current = null;
      }
      if (thumbUrls[doc.id]) {
        setPreviewUrl(thumbUrls[doc.id]);
        return;
      }
      const resolved = await resolveHrDocumentPreviewUrl(doc);
      previewRevokeRef.current = resolved.revoke;
      setPreviewUrl(resolved.url);
    } catch (err) {
      setPreviewDoc(null);
      toast.error(
        err instanceof Error
          ? err.message
          : tr('Gagal memuat pratinjau dokumen.', 'Failed to load document preview.')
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

  const leaveBalance = useMemo(
    () =>
      employee
        ? computeEmployeeLeaveBalance(employee, leaveRequests, currentYear)
        : null,
    [employee, leaveRequests, currentYear]
  );

  const empAttSummary = useMemo(() => {
    if (!employee) return null;
    const empLogs = attendanceLogs.filter((l) => l.employeeId === employee.id);
    return computeAttendanceSummary(empLogs, currentMonth);
  }, [employee, attendanceLogs, currentMonth]);

  const statusTone =
    employee?.employmentStatus === 'TETAP'
      ? 'success'
      : employee?.employmentStatus === 'KONTRAK'
      ? 'info'
      : employee?.employmentStatus === 'RESIGN'
      ? 'danger'
      : 'warning';

  return (
    <>
      <Dialog
        open={Boolean(employee)}
        onOpenChange={(open) => {
          if (!open) {
            closePreview();
            onClose();
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
          {employee && (
            <>
              <DialogHeader>
                <div className="flex items-start gap-3 pr-6">
                  <div className="h-11 w-11 rounded-xl bg-[#0B1B3A] dark:bg-[#1B5E99] text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {getInitials(employee.fullName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <DialogTitle className="truncate">{employee.fullName}</DialogTitle>
                      <StatusLabel
                        status={STATUS_LABELS[employee.employmentStatus]}
                        tone={statusTone}
                      />
                    </div>
                    <DialogDescription className="mt-0.5">
                      <span className="font-mono">{employee.nik}</span> · {employee.position} —{' '}
                      {employee.department}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <DialogBody className="space-y-3 overflow-y-auto flex-1">
                {/* Key Stats Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-slate-50/70 dark:bg-white/[0.02] px-3 py-2">
                    <div className="text-[11px] text-slate-500">{tr('Sisa Cuti', 'Leave Left')}</div>
                    <div className="text-base font-bold tabular-nums text-[#0B1B3A] dark:text-white mt-0.5">
                      {leaveBalance?.remaining ?? 0}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        / {leaveBalance?.quota ?? 12} hr
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-slate-50/70 dark:bg-white/[0.02] px-3 py-2">
                    <div className="text-[11px] text-slate-500">
                      {tr(`Kehadiran (${currentMonth})`, `Attendance (${currentMonth})`)}
                    </div>
                    <div className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {empAttSummary?.attendanceRatePct ?? 0}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-slate-50/70 dark:bg-white/[0.02] px-3 py-2">
                    <div className="text-[11px] text-slate-500">{tr('Dokumen Arsip', 'Documents')}</div>
                    <div className="text-base font-bold tabular-nums text-[#1B5E99] dark:text-sky-400 mt-0.5">
                      {canAccessDocs ? docs.length : '—'}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        {canAccessDocs ? tr('file', 'files') : ''}
                      </span>
                    </div>
                  </div>
                  {canViewSensitive ? (
                    <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-slate-50/70 dark:bg-white/[0.02] px-3 py-2">
                      <div className="text-[11px] text-slate-500">{tr('Gaji Pokok', 'Base Salary')}</div>
                      <div className="text-sm font-bold tabular-nums text-[#0B1B3A] dark:text-white mt-1 truncate">
                        {formatCurrency(employee.baseSalaryIdr, 'IDR')}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] bg-slate-50/70 dark:bg-white/[0.02] px-3 py-2">
                      <div className="text-[11px] text-slate-500">{tr('Tanggal Masuk', 'Join Date')}</div>
                      <div className="text-sm font-bold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
                        {employee.joinDate}
                      </div>
                    </div>
                  )}
                </div>

                {/* Profile Information Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] p-3 space-y-2">
                    <div className="font-semibold text-[#0B1B3A] dark:text-white flex items-center gap-1.5">
                      <Briefcase className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                      {tr('Informasi Kepegawaian', 'Employment Details')}
                    </div>
                    <dl className="space-y-1.5">
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">{tr('Tanggal Masuk', 'Join Date')}</dt>
                        <dd className="font-medium tabular-nums">{employee.joinDate}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">{tr('Berakhir Kontrak', 'Contract End')}</dt>
                        <dd className="font-medium tabular-nums">
                          {employee.employmentStatus === 'TETAP'
                            ? tr('Tetap (PKWTT)', 'Permanent')
                            : employee.contractEndDate || '-'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">{tr('Atasan Langsung', 'Manager')}</dt>
                        <dd className="font-medium">{employee.managerName || '-'}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">{tr('Cuti Terpakai / Pending', 'Used / Pending')}</dt>
                        <dd className="font-medium tabular-nums">
                          {leaveBalance?.used ?? 0} hr / {leaveBalance?.pending ?? 0} hr
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] p-3 space-y-2">
                    <div className="font-semibold text-[#0B1B3A] dark:text-white flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                      {tr('Kontak & Domisili', 'Contact & Address')}
                    </div>
                    <dl className="space-y-1.5">
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                        <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>{employee.phone || '-'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                        <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{employee.email || '-'}</span>
                      </div>
                      <div className="flex items-start gap-2 text-slate-700 dark:text-slate-200">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>{employee.address || '-'}</span>
                      </div>
                      {employee.emergencyContact && (
                        <div className="text-[11px] text-slate-500 pt-0.5">
                          {tr('Kontak darurat:', 'Emergency:')} {employee.emergencyContact}
                        </div>
                      )}
                    </dl>
                  </div>
                </div>

                {/* Sensitive Tax & BPJS Info (RBAC gated) */}
                {canViewSensitive && (
                  <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] p-3 space-y-2 text-xs">
                    <div className="font-semibold text-[#0B1B3A] dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#D9AA32]" />
                      {tr('Data Pajak & Jaminan Sosial (Terbatas)', 'Tax & Social Security (Restricted)')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="rounded bg-slate-50 dark:bg-white/[0.03] px-2.5 py-1.5">
                        <div className="text-[10.5px] text-slate-500">NPWP</div>
                        <div className="font-mono font-medium mt-0.5">{employee.npwp || '-'}</div>
                      </div>
                      <div className="rounded bg-slate-50 dark:bg-white/[0.03] px-2.5 py-1.5">
                        <div className="text-[10.5px] text-slate-500">BPJS Kesehatan</div>
                        <div className="font-mono font-medium mt-0.5">
                          {employee.bpjsKesehatan || '-'}
                        </div>
                      </div>
                      <div className="rounded bg-slate-50 dark:bg-white/[0.03] px-2.5 py-1.5">
                        <div className="text-[10.5px] text-slate-500">BPJS Ketenagakerjaan</div>
                        <div className="font-mono font-medium mt-0.5">
                          {employee.bpjsKetenagakerjaan || '-'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Attendance Breakdown Mini Row */}
                {empAttSummary && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-[#1F293B] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-[#0B1B3A] dark:text-white inline-flex items-center gap-1">
                      <CalendarDays className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                      {tr(`Absensi ${currentMonth}:`, `Attendance ${currentMonth}:`)}
                    </span>
                    <span className="tabular-nums">Hadir: <strong>{empAttSummary.hadirCount}</strong></span>
                    <span className="tabular-nums">Terlambat: <strong>{empAttSummary.terlambatCount}</strong></span>
                    <span className="tabular-nums">Izin: <strong>{empAttSummary.izinCount}</strong></span>
                    <span className="tabular-nums">Sakit: <strong>{empAttSummary.sakitCount}</strong></span>
                    <span className="tabular-nums">Cuti: <strong>{empAttSummary.cutiCount}</strong></span>
                    <span className="tabular-nums">Alpha: <strong>{empAttSummary.alphaCount}</strong></span>
                  </div>
                )}

                {/* Document Thumbnails Grid */}
                {canAccessDocs && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-xs text-[#0B1B3A] dark:text-white flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                        <span>
                          {tr('Dokumen Terunggah', 'Uploaded Documents')} ({docs.length})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>KTP: {employee.hasKtpDoc ? '✓' : '✗'}</span>
                        <span>· {tr('Kontrak', 'Contract')}: {employee.hasContractDoc ? '✓' : '✗'}</span>
                      </div>
                    </div>

                    {docs.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 dark:border-[#2A364F] bg-slate-50/50 dark:bg-white/[0.01] px-3 py-5 text-center text-xs text-slate-500">
                        {tr(
                          'Belum ada file dokumen yang diunggah untuk karyawan ini.',
                          'No document files uploaded for this employee yet.'
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {docs.map((doc) => {
                          const isPdf = doc.mimeType === 'application/pdf';
                          const thumbUrl = thumbUrls[doc.id];
                          return (
                            <div
                              key={doc.id}
                              className="group rounded-lg border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#0F172A] overflow-hidden flex flex-col hover:border-[#1B5E99] dark:hover:border-sky-500 transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => void handleOpenPreview(doc)}
                                className="relative h-24 w-full bg-slate-100 dark:bg-white/[0.04] flex items-center justify-center overflow-hidden cursor-pointer"
                                title={tr(`Lihat ${doc.fileName}`, `Preview ${doc.fileName}`)}
                              >
                                {isPdf ? (
                                  <div className="flex flex-col items-center justify-center gap-1 text-red-600 dark:text-red-400">
                                    <FileText className="h-8 w-8" />
                                    <span className="text-[10px] font-bold tracking-wider uppercase">
                                      PDF
                                    </span>
                                  </div>
                                ) : thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={doc.fileName}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                                )}
                                <span className="absolute top-1.5 left-1.5 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[9.5px] font-semibold text-white">
                                  {HR_DOC_CATEGORY_LABELS[doc.category]}
                                </span>
                                <span className="absolute inset-0 bg-[#0B1B3A]/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                  <Eye className="h-4 w-4" />
                                </span>
                              </button>
                              <div className="p-2 space-y-1 flex-1 flex flex-col justify-between">
                                <div>
                                  <div
                                    className="text-[11px] font-medium text-[#0B1B3A] dark:text-slate-100 truncate"
                                    title={doc.fileName}
                                  >
                                    {doc.fileName}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate tabular-nums">
                                    {formatDocSizeBadge(doc)}
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-1 pt-0.5">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={() => void handleOpenPreview(doc)}
                                    title={tr('Lihat', 'Preview')}
                                  >
                                    <Eye className="h-3 w-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={() => void handleDownload(doc)}
                                    title={tr('Unduh', 'Download')}
                                  >
                                    <Download className="h-3 w-3" />
                                  </Button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </DialogBody>

              <DialogFooter>
                {canManageHr && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        onClose();
                        onManageDocuments(employee);
                      }}
                    >
                      <Paperclip className="h-4 w-4" />
                      {tr('Kelola Dokumen', 'Manage Docs')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        onClose();
                        onEdit(employee);
                      }}
                    >
                      <Edit3 className="h-4 w-4" />
                      {tr('Edit Data', 'Edit Employee')}
                    </Button>
                  </>
                )}
                <Button type="button" variant="accent" onClick={onClose}>
                  {tr('Tutup', 'Close')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* FULLSCREEN / INLINE PREVIEW LIGHTBOX FOR SELECTED THUMBNAIL */}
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
    </>
  );
}
