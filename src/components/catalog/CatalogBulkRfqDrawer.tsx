import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Mail,
  MessageCircle,
  PackagePlus,
  Plus,
  Send,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { cn } from '../../lib/utils';
import {
  buildBulkRfqCompactEmailMessage,
  buildBulkRfqEmailHtml,
  buildBulkRfqEmailMessage,
  buildBulkRfqEmailSubject,
  buildBulkRfqGmailComposeUrl,
  buildBulkRfqMailtoUrl,
  buildBulkRfqWhatsappMessage,
  buildBulkRfqWhatsappUrl,
  getItemGalleryImages,
  getTotalSelectionUnits,
  validateCustomRfqItemInput,
  type BulkRfqFieldErrors,
  type BulkRfqFieldKey,
  type CustomRfqItem,
} from '../../models/catalogModel';
import { CatalogProductImage } from '../CatalogProductImage';
import { Button, Input, Textarea } from '../ui/primitives';
import { CatalogQtyStepper } from './CatalogQtyStepper';
import type { SelectedCatalogRow } from './CatalogSelectionDrawer';

export interface QuoteSubmissionRecord {
  refCode: string;
  name: string;
  companyName: string;
  whatsapp: string;
  email: string;
  notes: string;
  submittedAt: string;
  items: Array<{
    id: string;
    name: string;
    brand?: string;
    sku?: string;
    unitLabel?: string;
    qty: number;
    variantLabel?: string;
  }>;
  customItems: CustomRfqItem[];
}

interface CatalogBulkRfqDrawerProps {
  open: boolean;
  openCustomComposerInitially?: boolean;
  recipientCompanyName: string;
  recipientPhone?: string;
  recipientEmail?: string;
  catalogUrl?: string;
  selectedRows: SelectedCatalogRow[];
  customItems: CustomRfqItem[];
  quoteName: string;
  quoteCompany: string;
  quoteWhatsapp: string;
  quoteEmail: string;
  quoteNotes: string;
  quoteTouched: Partial<Record<BulkRfqFieldKey, boolean>>;
  quoteSubmitAttempted: boolean;
  quoteErrors: BulkRfqFieldErrors;
  quoteFormError: string | null;
  submittedQuote: QuoteSubmissionRecord | null;
  exportingPdf: boolean;
  selectionInquiryMailto: string;
  onClose: () => void;
  onChangeField: (field: BulkRfqFieldKey | 'notes', value: string) => void;
  onBlurField: (field: BulkRfqFieldKey) => void;
  onChangeItemQty: (itemId: string, qty: number) => void;
  onRemoveItem: (itemId: string) => void;
  onAddCustomItem: (item: Omit<CustomRfqItem, 'id'>) => void;
  onChangeCustomQty: (customId: string, qty: number) => void;
  onRemoveCustomItem: (customId: string) => void;
  onClearAll: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onDownloadSelectedPdf: () => void;
}

export function CatalogBulkRfqDrawer({
  open,
  openCustomComposerInitially = false,
  recipientCompanyName,
  recipientPhone,
  recipientEmail,
  catalogUrl,
  selectedRows,
  customItems,
  quoteName,
  quoteCompany,
  quoteWhatsapp,
  quoteEmail,
  quoteNotes,
  quoteTouched,
  quoteSubmitAttempted,
  quoteErrors,
  quoteFormError,
  submittedQuote,
  exportingPdf,
  selectionInquiryMailto,
  onClose,
  onChangeField,
  onBlurField,
  onChangeItemQty,
  onRemoveItem,
  onAddCustomItem,
  onChangeCustomQty,
  onRemoveCustomItem,
  onClearAll,
  onSubmit,
  onDownloadSelectedPdf,
}: CatalogBulkRfqDrawerProps) {
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const customNameInputRef = useRef<HTMLInputElement | null>(null);

  const [postSubmitTab, setPostSubmitTab] = useState<'summary' | 'email'>('summary');
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customUnit, setCustomUnit] = useState('PCS');
  const [customNote, setCustomNote] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    if (submittedQuote) {
      setPostSubmitTab('summary');
    }
  }, [submittedQuote]);

  useEffect(() => {
    if (!open || submittedQuote) return;
    const shouldShowCustom =
      openCustomComposerInitially || (selectedRows.length === 0 && customItems.length === 0);
    setShowCustomForm(shouldShowCustom);
    setCustomError(null);
    const raf = window.requestAnimationFrame(() => {
      if (openCustomComposerInitially) {
        customNameInputRef.current?.focus();
      } else {
        nameInputRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, submittedQuote, openCustomComposerInitially, selectedRows.length, customItems.length]);

  if (!open) return null;

  const totalItemCount = selectedRows.length + customItems.length;
  const totalUnits = getTotalSelectionUnits(
    selectedRows.map((r) => r.entry),
    customItems
  );

  const handleSaveCustomItem = () => {
    const err = validateCustomRfqItemInput({ name: customName, qty: customQty });
    if (err) {
      setCustomError(err);
      return;
    }
    onAddCustomItem({
      name: customName.trim(),
      qty: Math.max(1, Math.floor(Number(customQty) || 1)),
      unitLabel: customUnit.trim() || 'UNIT',
      notes: customNote.trim() || undefined,
    });
    setCustomName('');
    setCustomQty('1');
    setCustomUnit('PCS');
    setCustomNote('');
    setCustomError(null);
    setShowCustomForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-[#0B1B3A]/70 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Form Permintaan Penawaran"
      data-testid="rfq-request-modal"
      onClick={onClose}
    >
      <div
        className="bg-white w-full h-[94dvh] rounded-t-2xl sm:h-full sm:max-w-[560px] sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#0B1B3A] leading-tight tabular-nums">
              {submittedQuote
                ? `Permintaan Penawaran Siap (${submittedQuote.items.length + submittedQuote.customItems.length} produk)`
                : `Minta Penawaran (${totalItemCount} produk)`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Semua produk &amp; barang khusus yang Anda tulis dikirim dalam 1 permintaan resmi
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form permintaan penawaran"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {submittedQuote ? (
          (() => {
            const whatsappMessage = buildBulkRfqWhatsappMessage({
              refCode: submittedQuote.refCode,
              recipientCompany: recipientCompanyName,
              sender: {
                name: submittedQuote.name,
                companyName: submittedQuote.companyName,
                whatsapp: submittedQuote.whatsapp,
                email: submittedQuote.email,
                notes: submittedQuote.notes,
              },
              items: submittedQuote.items,
              customItems: submittedQuote.customItems,
            });
            const whatsappUrl = buildBulkRfqWhatsappUrl(recipientPhone, whatsappMessage);
            const submittedCount =
              submittedQuote.items.length + submittedQuote.customItems.length;
            const submittedTotalUnits = getTotalSelectionUnits(
              submittedQuote.items.map((i) => ({ qty: i.qty })),
              submittedQuote.customItems
            );

            const emailParams = {
              refCode: submittedQuote.refCode,
              submittedAt: submittedQuote.submittedAt,
              recipientCompany: recipientCompanyName,
              catalogUrl,
              sender: {
                name: submittedQuote.name,
                companyName: submittedQuote.companyName,
                whatsapp: submittedQuote.whatsapp,
                email: submittedQuote.email,
                notes: submittedQuote.notes,
              },
              items: submittedQuote.items,
              customItems: submittedQuote.customItems,
            };
            const emailSubject = buildBulkRfqEmailSubject({
              refCode: submittedQuote.refCode,
              senderCompany: submittedQuote.companyName,
              senderName: submittedQuote.name,
              totalCount: submittedCount,
            });
            const emailPlainBody = buildBulkRfqEmailMessage(emailParams);
            const emailCompactMailtoBody =
              submittedCount > 4
                ? buildBulkRfqCompactEmailMessage(emailParams)
                : emailPlainBody;
            const emailHtmlBody = buildBulkRfqEmailHtml(emailParams);
            const mailtoUrl =
              buildBulkRfqMailtoUrl({
                toEmail: recipientEmail,
                subject: emailSubject,
                body: emailCompactMailtoBody,
              }) || selectionInquiryMailto;
            const gmailComposeUrl = buildBulkRfqGmailComposeUrl({
              toEmail: recipientEmail,
              subject: emailSubject,
              body:
                submittedCount > 12
                  ? buildBulkRfqCompactEmailMessage(emailParams)
                  : emailPlainBody,
            });

            const copyPlainFallback = (text: string): boolean => {
              try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                return ok;
              } catch {
                return false;
              }
            };

            const handleCopyWhatsapp = async () => {
              try {
                if (navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(whatsappMessage);
                  toast.success('Pesan WhatsApp disalin ke clipboard.');
                  return;
                }
              } catch {
                // fallback below
              }
              if (copyPlainFallback(whatsappMessage)) {
                toast.success('Pesan WhatsApp disalin ke clipboard.');
              } else {
                toast.error('Tidak dapat mengakses clipboard browser. Silakan salin manual.');
              }
            };

            const handleCopyFormattedEmail = async (opts?: { silent?: boolean }) => {
              const fallbackPlain = `Subjek: ${emailSubject}\n\n${emailPlainBody}`;
              try {
                if (
                  typeof ClipboardItem !== 'undefined' &&
                  navigator.clipboard?.write
                ) {
                  const htmlBlob = new Blob([emailHtmlBody], { type: 'text/html' });
                  const textBlob = new Blob([emailPlainBody], { type: 'text/plain' });
                  await navigator.clipboard.write([
                    new ClipboardItem({
                      'text/html': htmlBlob,
                      'text/plain': textBlob,
                    }),
                  ]);
                  if (!opts?.silent) {
                    toast.success(
                      'Format email penawaran disalin. Tempel langsung di Gmail atau Outlook.'
                    );
                  }
                  return true;
                }
              } catch {
                // fallback to writeText below
              }
              try {
                if (navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(fallbackPlain);
                  if (!opts?.silent) {
                    toast.success('Format email penawaran disalin ke clipboard.');
                  }
                  return true;
                }
              } catch {
                // fallback to execCommand below
              }
              if (copyPlainFallback(fallbackPlain)) {
                if (!opts?.silent) {
                  toast.success('Format email penawaran disalin ke clipboard.');
                }
                return true;
              }
              if (!opts?.silent) {
                toast.error('Tidak dapat mengakses clipboard browser. Silakan salin manual.');
              }
              return false;
            };

            return (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-200 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 shrink-0">
                  <div
                    className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-100 text-[11px] sm:text-xs"
                    role="tablist"
                    aria-label="Pilih tampilan ringkasan penawaran"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={postSubmitTab === 'summary'}
                      onClick={() => setPostSubmitTab('summary')}
                      className={cn(
                        'px-2.5 sm:px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                        postSubmitTab === 'summary'
                          ? 'bg-white text-[#0B1B3A] shadow-xs'
                          : 'text-slate-600 hover:text-[#0B1B3A]'
                      )}
                    >
                      Ringkasan &amp; WhatsApp
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={postSubmitTab === 'email'}
                      data-testid="rfq-tab-email-preview"
                      onClick={() => setPostSubmitTab('email')}
                      className={cn(
                        'px-2.5 sm:px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                        postSubmitTab === 'email'
                          ? 'bg-white text-[#0B1B3A] shadow-xs'
                          : 'text-slate-600 hover:text-[#0B1B3A]'
                      )}
                    >
                      Pratinjau Email
                    </button>
                  </div>
                  <span className="text-[10.5px] sm:text-[11px] font-mono font-semibold text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                    {submittedQuote.refCode}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                  {postSubmitTab === 'summary' ? (
                    <>
                      <div
                        data-testid="rfq-success-state"
                        className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2"
                      >
                        <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                          <span>Permintaan Penawaran Siap Dikirim</span>
                        </div>
                        <p className="text-xs text-emerald-900 leading-relaxed">
                          Referensi{' '}
                          <span className="font-mono font-bold">{submittedQuote.refCode}</span> untuk{' '}
                          <strong>
                            {submittedCount} produk ({submittedTotalUnits} unit)
                          </strong>{' '}
                          sudah dirangkum. Kirim lewat WhatsApp atau Email agar tim sales langsung
                          memproses penawaran resmi untuk{' '}
                          <strong>{submittedQuote.companyName}</strong>.
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs">
                        <div className="font-bold text-[#0B1B3A]">Data Pengirim</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-slate-600">
                          <div>
                            <span className="text-slate-400">Nama: </span>
                            <span className="font-semibold text-[#0B1B3A]">
                              {submittedQuote.name}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Perusahaan: </span>
                            <span className="font-semibold text-[#0B1B3A]">
                              {submittedQuote.companyName}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">WhatsApp: </span>
                            <span className="font-mono font-medium text-[#0B1B3A]">
                              {submittedQuote.whatsapp}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Email: </span>
                            <span className="font-medium text-[#0B1B3A]">
                              {submittedQuote.email}
                            </span>
                          </div>
                        </div>
                        {submittedQuote.notes && (
                          <div className="pt-1.5 mt-1.5 border-t border-slate-100 text-slate-600">
                            <span className="text-slate-400">Catatan: </span>
                            <span className="text-[#0B1B3A]">{submittedQuote.notes}</span>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#0B1B3A]">
                            Daftar Barang Diminta ({submittedCount} item · {submittedTotalUnits}{' '}
                            unit)
                          </span>
                        </div>
                        {submittedQuote.items.length > 0 && (
                          <ol className="max-h-44 overflow-y-auto space-y-1.5 list-decimal pl-4 text-slate-700">
                            {submittedQuote.items.map((it) => (
                              <li key={it.id}>
                                <span className="font-semibold text-[#0B1B3A]">{it.name}</span>
                                {it.variantLabel ? ` (${it.variantLabel})` : ''}
                                {it.brand ? ` · ${it.brand}` : ''} —{' '}
                                <span className="font-mono font-bold text-[#1B5E99] tabular-nums">
                                  {it.qty} {it.unitLabel || 'Unit'}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                        {submittedQuote.customItems.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 space-y-1.5">
                            <div className="font-bold text-[#1B5E99]">
                              Barang Custom / Di Luar Katalog
                            </div>
                            <ol className="space-y-1 list-decimal pl-4 text-slate-700">
                              {submittedQuote.customItems.map((custom) => (
                                <li key={custom.id}>
                                  <span className="font-semibold text-[#0B1B3A]">
                                    {custom.name}
                                  </span>{' '}
                                  —{' '}
                                  <span className="font-mono font-bold text-[#1B5E99] tabular-nums">
                                    {custom.qty} {custom.unitLabel || 'Unit'}
                                  </span>
                                  {custom.notes ? ` (${custom.notes})` : ''}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div data-testid="rfq-email-preview-pane" className="space-y-3">
                      <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 space-y-1 text-xs">
                        <div className="flex items-baseline gap-2">
                          <span className="text-slate-400 shrink-0 w-14">Kepada</span>
                          <span className="font-mono text-[#0B1B3A] truncate">
                            {recipientEmail || 'sales@domestiqhub.co.id'}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-slate-400 shrink-0 w-14">Subjek</span>
                          <span className="font-semibold text-[#0B1B3A] leading-snug">
                            {emailSubject}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                        <div className="bg-[#0B1B3A] px-4 py-3 border-b-2 border-[#D9AA32] text-white">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#D9AA32]">
                            Permintaan Penawaran Harga (RFQ)
                          </div>
                          <div className="text-sm font-bold mt-0.5">{recipientCompanyName}</div>
                          <div className="text-[11px] text-slate-300 mt-0.5 tabular-nums">
                            {submittedQuote.refCode} · {submittedCount} Item ({submittedTotalUnits}{' '}
                            Unit)
                          </div>
                        </div>

                        <div className="p-4 space-y-3 text-xs text-slate-700 leading-relaxed">
                          <p>
                            Kepada Yth.{' '}
                            <strong className="text-[#0B1B3A]">
                              Tim Sales &amp; Procurement {recipientCompanyName}
                            </strong>
                            ,
                          </p>
                          <p>
                            Dengan hormat, kami mengajukan permintaan penawaran harga resmi untuk
                            kebutuhan pengadaan berikut:
                          </p>

                          {submittedQuote.items.length > 0 && (
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                              <table className="w-full text-left border-collapse text-[11px]">
                                <thead className="bg-slate-100 text-[#0B1B3A]">
                                  <tr>
                                    <th className="px-2.5 py-1.5 font-bold w-8">No</th>
                                    <th className="px-2.5 py-1.5 font-bold">
                                      Produk &amp; Spesifikasi
                                    </th>
                                    <th className="px-2.5 py-1.5 font-bold text-right w-14">Qty</th>
                                    <th className="px-2.5 py-1.5 font-bold w-16">Satuan</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {submittedQuote.items.map((it, idx) => (
                                    <tr
                                      key={it.id}
                                      className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}
                                    >
                                      <td className="px-2.5 py-2 text-slate-500 align-top">
                                        {idx + 1}
                                      </td>
                                      <td className="px-2.5 py-2 align-top">
                                        <div className="font-semibold text-[#0B1B3A]">
                                          {it.name}
                                        </div>
                                        {[it.brand, it.sku, it.variantLabel].filter(Boolean).length >
                                          0 && (
                                          <div className="text-[10px] text-slate-500 mt-0.5">
                                            {[it.brand, it.sku, it.variantLabel]
                                              .filter(Boolean)
                                              .join(' · ')}
                                          </div>
                                        )}
                                      </td>
                                      <td className="px-2.5 py-2 text-right font-mono font-bold text-[#0B1B3A] tabular-nums align-top">
                                        {it.qty}
                                      </td>
                                      <td className="px-2.5 py-2 text-slate-600 align-top">
                                        {it.unitLabel || 'Unit'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {submittedQuote.customItems.length > 0 && (
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                              <div className="bg-[#F4F7FB] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#1B5E99] border-b border-slate-200">
                                Barang Khusus / Di Luar Katalog
                              </div>
                              <table className="w-full text-left border-collapse text-[11px]">
                                <tbody className="divide-y divide-slate-100">
                                  {submittedQuote.customItems.map((c, idx) => (
                                    <tr key={c.id}>
                                      <td className="px-2.5 py-2 text-slate-500 w-8 align-top">
                                        {idx + 1}
                                      </td>
                                      <td className="px-2.5 py-2 align-top">
                                        <div className="font-semibold text-[#0B1B3A]">{c.name}</div>
                                        {c.notes && (
                                          <div className="text-[10px] text-[#1B5E99]">
                                            {c.notes}
                                          </div>
                                        )}
                                      </td>
                                      <td className="px-2.5 py-2 text-right font-mono font-bold text-[#0B1B3A] tabular-nums w-14 align-top">
                                        {c.qty}
                                      </td>
                                      <td className="px-2.5 py-2 text-slate-600 w-16 align-top">
                                        {c.unitLabel || 'Unit'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {submittedQuote.notes && (
                            <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-3 py-2 text-[11px] text-slate-700">
                              <span className="font-bold text-[#0B1B3A]">Catatan: </span>
                              {submittedQuote.notes}
                            </div>
                          )}

                          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-3 py-2 text-[11px] space-y-0.5 text-slate-600">
                            <div className="font-bold text-[#0B1B3A]">Identitas Pemohon</div>
                            <div>
                              {submittedQuote.name} — {submittedQuote.companyName}
                            </div>
                            <div className="font-mono text-[10px]">
                              WA: {submittedQuote.whatsapp} · Email: {submittedQuote.email}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-4 sm:px-5 border-t border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="rfq-continue-whatsapp"
                      className="min-h-[42px] px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-xs whitespace-nowrap"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" />
                      <span>Lanjut via WhatsApp</span>
                    </a>
                    <a
                      href={mailtoUrl}
                      data-testid="rfq-send-email"
                      onClick={() => {
                        void handleCopyFormattedEmail({ silent: true });
                        toast.success(
                          'Aplikasi email dibuka. Format tabel rapi juga otomatis disalin (tinggal Tempel jika app menggabung baris).'
                        );
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#152C57] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-xs whitespace-nowrap"
                    >
                      <Mail className="h-4 w-4 shrink-0 text-[#D9AA32]" />
                      <span>Kirim via Email</span>
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyWhatsapp()}
                        className="bg-white gap-1 whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Salin WA</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="rfq-copy-email"
                        onClick={() => void handleCopyFormattedEmail()}
                        className="bg-white gap-1 whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Salin Email</span>
                      </Button>
                      <a
                        href={gmailComposeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="rfq-open-gmail"
                        onClick={() => {
                          void handleCopyFormattedEmail({ silent: true });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2.5 h-8 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#1B5E99]" />
                        <span>Gmail Web</span>
                      </a>
                      {submittedCount > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={exportingPdf}
                          onClick={onDownloadSelectedPdf}
                          className="bg-white gap-1 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>PDF</span>
                        </Button>
                      )}
                    </div>

                    <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                      Kembali ke Katalog
                    </Button>
                  </div>
                  <p className="text-[10.5px] leading-snug text-slate-500">
                    Tips Gmail iOS: Jika aplikasi Gmail di HP menggabungkan baris otomatis, cukup ketuk <strong className="text-slate-700">Salin Email</strong> lalu <strong className="text-slate-700">Tempel (Paste)</strong> agar tabel penawaran tampil utuh.
                  </p>
                </div>
              </div>
            );
          })()
        ) : (
          <form onSubmit={onSubmit} noValidate className="flex-1 flex flex-col overflow-hidden">
            {/* Scrollable Summary of Selected Products + Inline Qty + Custom Item Adder */}
            <div
              data-testid="rfq-selected-products-summary"
              className="px-4 sm:px-5 py-2.5 bg-[#F8FAFC] border-b border-slate-200 space-y-2 shrink-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#0B1B3A] tabular-nums">
                  Total {totalItemCount} barang ({totalUnits} unit)
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCustomForm((prev) => !prev);
                      setCustomError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{showCustomForm ? 'Tutup Form Custom' : 'Tambah Barang di Luar Katalog'}</span>
                  </button>
                  {totalItemCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearAll}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus Semua
                    </button>
                  )}
                </div>
              </div>

              {showCustomForm && (
                <div
                  data-testid="rfq-custom-item-form"
                  className="rounded-lg border border-[#1B5E99]/30 bg-white p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0B1B3A]">
                    <PackagePlus className="h-3.5 w-3.5 text-[#1B5E99]" />
                    <span>Request Barang Khusus (Belum Ada di Katalog)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <div className="sm:col-span-6">
                      <Input
                        ref={customNameInputRef}
                        value={customName}
                        onChange={(e) => {
                          setCustomName(e.target.value);
                          if (customError) setCustomError(null);
                        }}
                        aria-label="Nama atau spesifikasi barang custom"
                        placeholder="Nama & spek barang (mis. Pompa Grundfos 3HP)"
                        className="h-8 min-h-[34px] md:min-h-[34px] text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:col-span-6 gap-1.5">
                      <Input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={customQty}
                        onChange={(e) => setCustomQty(e.target.value.replace(/[^\d]/g, ''))}
                        aria-label="Qty barang custom"
                        placeholder="Qty"
                        className="h-8 min-h-[34px] md:min-h-[34px] text-xs font-mono tabular-nums"
                      />
                      <Input
                        value={customUnit}
                        onChange={(e) => setCustomUnit(e.target.value)}
                        aria-label="Satuan barang custom"
                        placeholder="Satuan (PCS/SET)"
                        className="h-8 min-h-[34px] md:min-h-[34px] text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      aria-label="Catatan barang custom (opsional)"
                      placeholder="Catatan spek / brand alternatif (opsional)"
                      className="h-8 min-h-[34px] md:min-h-[34px] text-xs flex-1"
                    />
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleSaveCustomItem}
                      className="h-8 min-h-[34px] px-3 text-xs shrink-0"
                    >
                      Tambahkan
                    </Button>
                  </div>
                  {customError && (
                    <p className="text-[11px] font-medium text-rose-600">{customError}</p>
                  )}
                </div>
              )}

              {totalItemCount === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-500">
                  Belum ada produk dipilih. Centang barang di katalog atau tambahkan barang custom di atas.
                </div>
              ) : (
                <ul className="max-h-[168px] sm:max-h-[196px] overflow-y-auto divide-y divide-slate-100 bg-white rounded-lg border border-slate-200">
                  {selectedRows.map(({ item, entry }) => {
                    const gallery = getItemGalleryImages(item);
                    return (
                      <li
                        key={item.id}
                        className="px-2.5 py-2 flex items-center gap-2.5 text-xs"
                      >
                        <div className="w-9 h-9 shrink-0 rounded-md overflow-hidden border border-slate-200 bg-slate-50">
                          <CatalogProductImage
                            src={gallery[0] || item.imageUrl}
                            alt={item.name}
                            categoryName={item.categoryName}
                            aspectClassName="aspect-square"
                            compact
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[#0B1B3A] truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {[item.brand || item.categoryName, entry.variantLabel, item.unitLabel]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <CatalogQtyStepper
                          qty={entry.qty}
                          unitLabel={item.unitLabel}
                          itemName={item.name}
                          onChangeQty={(nextQty) => onChangeItemQty(item.id, nextQty)}
                          compact
                        />
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Hapus ${item.name} dari penawaran`}
                          className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}

                  {customItems.map((custom) => (
                    <li
                      key={custom.id}
                      className="px-2.5 py-2 flex items-center gap-2.5 text-xs bg-[#F7FAFF]"
                    >
                      <div className="w-9 h-9 shrink-0 rounded-md border border-[#1B5E99]/25 bg-white text-[#1B5E99] flex items-center justify-center">
                        <PackagePlus className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#0B1B3A] truncate">
                          {custom.name}
                        </div>
                        <div className="text-[11px] text-[#1B5E99] truncate">
                          Custom · {custom.unitLabel || 'Unit'}
                          {custom.notes ? ` · ${custom.notes}` : ''}
                        </div>
                      </div>
                      <CatalogQtyStepper
                        qty={custom.qty}
                        unitLabel={custom.unitLabel}
                        itemName={custom.name}
                        onChangeQty={(nextQty) => onChangeCustomQty(custom.id, nextQty)}
                        compact
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveCustomItem(custom.id)}
                        aria-label={`Hapus ${custom.name} dari penawaran`}
                        className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Minimal 5-Field Sender Form */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
              {quoteFormError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                >
                  {quoteFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="rfq-name-input"
                    className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                  >
                    Nama <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    ref={nameInputRef}
                    id="rfq-name-input"
                    value={quoteName}
                    autoComplete="name"
                    onChange={(e) => onChangeField('name', e.target.value)}
                    onBlur={() => onBlurField('name')}
                    placeholder="Contoh: Budi Santoso"
                    aria-invalid={Boolean(
                      (quoteTouched.name || quoteSubmitAttempted) && quoteErrors.name
                    )}
                    className={cn(
                      'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                      (quoteTouched.name || quoteSubmitAttempted) &&
                        quoteErrors.name &&
                        'border-rose-400 focus-visible:ring-rose-400'
                    )}
                  />
                  {(quoteTouched.name || quoteSubmitAttempted) && quoteErrors.name && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      {quoteErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="rfq-company-input"
                    className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                  >
                    Nama Perusahaan <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    id="rfq-company-input"
                    value={quoteCompany}
                    autoComplete="organization"
                    onChange={(e) => onChangeField('companyName', e.target.value)}
                    onBlur={() => onBlurField('companyName')}
                    placeholder="Contoh: PT Konstruksi Nusantara"
                    aria-invalid={Boolean(
                      (quoteTouched.companyName || quoteSubmitAttempted) &&
                        quoteErrors.companyName
                    )}
                    className={cn(
                      'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                      (quoteTouched.companyName || quoteSubmitAttempted) &&
                        quoteErrors.companyName &&
                        'border-rose-400 focus-visible:ring-rose-400'
                    )}
                  />
                  {(quoteTouched.companyName || quoteSubmitAttempted) &&
                    quoteErrors.companyName && (
                      <p className="mt-1 text-[11px] font-medium text-rose-600">
                        {quoteErrors.companyName}
                      </p>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="rfq-whatsapp-input"
                    className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                  >
                    Nomor WhatsApp <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    id="rfq-whatsapp-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={quoteWhatsapp}
                    onChange={(e) => onChangeField('whatsapp', e.target.value)}
                    onBlur={() => onBlurField('whatsapp')}
                    placeholder="Contoh: 0812-3456-7890"
                    aria-invalid={Boolean(
                      (quoteTouched.whatsapp || quoteSubmitAttempted) && quoteErrors.whatsapp
                    )}
                    className={cn(
                      'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                      (quoteTouched.whatsapp || quoteSubmitAttempted) &&
                        quoteErrors.whatsapp &&
                        'border-rose-400 focus-visible:ring-rose-400'
                    )}
                  />
                  {(quoteTouched.whatsapp || quoteSubmitAttempted) && quoteErrors.whatsapp && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      {quoteErrors.whatsapp}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="rfq-email-input"
                    className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                  >
                    Email <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    id="rfq-email-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={quoteEmail}
                    onChange={(e) => onChangeField('email', e.target.value)}
                    onBlur={() => onBlurField('email')}
                    placeholder="Contoh: procurement@perusahaan.co.id"
                    aria-invalid={Boolean(
                      (quoteTouched.email || quoteSubmitAttempted) && quoteErrors.email
                    )}
                    className={cn(
                      'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                      (quoteTouched.email || quoteSubmitAttempted) &&
                        quoteErrors.email &&
                        'border-rose-400 focus-visible:ring-rose-400'
                    )}
                  />
                  {(quoteTouched.email || quoteSubmitAttempted) && quoteErrors.email && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      {quoteErrors.email}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="rfq-notes-input"
                  className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                >
                  Catatan <span className="font-normal text-slate-400">(opsional)</span>
                </label>
                <Textarea
                  id="rfq-notes-input"
                  rows={2}
                  value={quoteNotes}
                  onChange={(e) => onChangeField('notes', e.target.value)}
                  placeholder="Contoh: Target pengiriman ke Cikarang minggu ini, mohon lampirkan TOP 30 hari."
                  className="min-h-[60px] text-xs sm:text-sm"
                />
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[40px] sm:min-h-[38px] bg-white"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="gold"
                size="sm"
                disabled={totalItemCount === 0}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] gap-1.5 font-bold"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Kirim Permintaan Penawaran</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
