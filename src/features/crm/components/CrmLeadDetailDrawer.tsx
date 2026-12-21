import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { Button, Input, NativeSelect, Textarea } from '../../../components/ui/primitives';
import type { AddCrmActivityInput } from '../../../controllers/domains/useCrmController';
import { cn } from '../../../lib/utils';
import { formatCurrency } from '../../../models/erpShared';
const formatIdr = (amount: number) => formatCurrency(amount, 'IDR');
import type {
  CrmActivity,
  CrmActivityType,
  CrmLead,
  CrmLeadStage,
} from '../../../models/types';
import {
  CRM_ACTIVITY_LABELS,
  CRM_LOST_REASONS,
  CRM_SOURCE_LABELS,
  CRM_STAGE_MAP,
  CRM_STAGES,
  buildLeadMailtoUrl,
  buildLeadWhatsappUrl,
} from '../utils/crmHelpers';

interface CrmLeadDetailDrawerProps {
  lead: CrmLead | null;
  activities: CrmActivity[];
  canWrite: boolean;
  canConvertCustomer: boolean;
  canConvertQuotation: boolean;
  canConvertSo: boolean;
  onClose: () => void;
  onEdit: (lead: CrmLead) => void;
  onDelete: (leadId: string) => void;
  onMoveStage: (leadId: string, nextStage: CrmLeadStage, lostReason?: string) => Promise<boolean>;
  onAddActivity: (input: AddCrmActivityInput) => Promise<boolean>;
  onToggleActivity: (activityId: string, completed: boolean) => Promise<boolean>;
  onConvertCustomer: (leadId: string) => Promise<void>;
  onConvertQuotation: (leadId: string) => Promise<void>;
  onConvertSo: (leadId: string) => Promise<void>;
}

const ACTIVITY_OPTIONS = (
  Object.entries(CRM_ACTIVITY_LABELS) as Array<[CrmActivityType, { id: string; en: string }]>
).filter(([k]) => k !== 'STAGE_CHANGE');

export function CrmLeadDetailDrawer({
  lead,
  activities,
  canWrite,
  canConvertCustomer,
  canConvertQuotation,
  canConvertSo,
  onClose,
  onEdit,
  onDelete,
  onMoveStage,
  onAddActivity,
  onToggleActivity,
  onConvertCustomer,
  onConvertQuotation,
  onConvertSo,
}: CrmLeadDetailDrawerProps) {
  const [activityType, setActivityType] = useState<CrmActivityType>('WHATSAPP');
  const [summary, setSummary] = useState('');
  const [outcome, setOutcome] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [submittingAct, setSubmittingAct] = useState(false);

  const [pendingLostStage, setPendingLostStage] = useState(false);
  const [lostReasonInput, setLostReasonInput] = useState('');
  const [converting, setConverting] = useState<'customer' | 'quotation' | 'so' | null>(null);

  if (!lead) return null;

  const stageMeta = CRM_STAGE_MAP[lead.stage];
  const waUrl = buildLeadWhatsappUrl(lead);
  const mailUrl = buildLeadMailtoUrl(lead);
  const leadActivities = activities
    .filter((a) => a.leadId === lead.id)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const handleStageClick = async (next: CrmLeadStage) => {
    if (next === lead.stage) return;
    if (next === 'LOST') {
      setPendingLostStage(true);
      setLostReasonInput(lead.lostReason || '');
      return;
    }
    setPendingLostStage(false);
    await onMoveStage(lead.id, next);
  };

  const confirmLost = async () => {
    const ok = await onMoveStage(lead.id, 'LOST', lostReasonInput.trim());
    if (ok) {
      setPendingLostStage(false);
      setLostReasonInput('');
    }
  };

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (summary.trim().length < 3) return;
    setSubmittingAct(true);
    const ok = await onAddActivity({
      leadId: lead.id,
      customerId: lead.customerId || null,
      activityType,
      summary: summary.trim(),
      outcome: outcome.trim(),
      followUpDate: followUpDate || undefined,
      completed: !followUpDate,
    });
    setSubmittingAct(false);
    if (ok) {
      setSummary('');
      setOutcome('');
      setFollowUpDate('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail Prospek ${lead.leadCode}`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl h-full bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-white/[0.08] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0 pr-8 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {lead.leadCode}
              </span>
              <span
                className={cn(
                  'inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold',
                  stageMeta.badgeClass
                )}
              >
                {stageMeta.labelId}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {CRM_SOURCE_LABELS[lead.source]?.id}
              </span>
              {lead.externalRefCode && (
                <span className="text-xs font-mono text-[#1B5E99] dark:text-blue-400">
                  {lead.externalRefCode}
                </span>
              )}
            </div>
            <h2 className="text-lg font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
              {lead.companyName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              PIC: <span className="font-medium text-slate-700 dark:text-slate-200">{lead.contactName}</span>
              {lead.ownerName ? ` · Owner: ${lead.ownerName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail prospek"
            className="absolute top-4 right-4 h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#0D1422] p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Estimasi Deal</div>
              <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                {formatIdr(lead.estimatedValueIdr || 0)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#0D1422] p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Peluang</div>
              <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                {lead.probabilityPercent}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#0D1422] p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Target Close</div>
              <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                {lead.expectedCloseDate || '-'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-[#0D1422] p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Follow-Up Berikut</div>
              <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                {lead.nextFollowUpDate || '-'}
              </div>
            </div>
          </div>

          {/* Quick Contact + Edit/Delete */}
          <div className="flex flex-wrap items-center gap-2">
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Chat WhatsApp
                <ExternalLink className="h-3 w-3 opacity-75" />
              </a>
            )}
            {mailUrl && (
              <a
                href={mailUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#172033] text-[#0B1B3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold transition-colors"
              >
                <Mail className="h-3.5 w-3.5" />
                Kirim Email
              </a>
            )}
            {lead.phone && (
              <a
                href={`tel:${lead.phone}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#172033] text-[#0B1B3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-1.5 text-xs font-medium"
              >
                <Phone className="h-3.5 w-3.5" />
                {lead.phone}
              </a>
            )}
            {canWrite && (
              <div className="ml-auto flex items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={() => onEdit(lead)}>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onDelete(lead.id)}
                  className="text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
          </div>

          {/* Stage Switcher */}
          {canWrite && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tahap Pipeline
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CRM_STAGES.map((st) => {
                  const isActive = st.id === lead.stage;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => void handleStageClick(st.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        isActive
                          ? st.badgeClass + ' font-semibold'
                          : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0D1422] text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-[#172033]'
                      )}
                    >
                      <span className={cn('h-1.5 w-1.5 rounded-full', st.accentDot)} />
                      {st.labelId}
                    </button>
                  );
                })}
              </div>
              {pendingLostStage && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 p-3 space-y-2">
                  <div className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                    Masukkan alasan kalah (wajib untuk analitik Win/Loss)
                  </div>
                  <Input
                    list="drawer-lost-reasons"
                    value={lostReasonInput}
                    onChange={(e) => setLostReasonInput(e.target.value)}
                    placeholder="Contoh: Harga terlalu tinggi / kalah kompetitor"
                  />
                  <datalist id="drawer-lost-reasons">
                    {CRM_LOST_REASONS.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPendingLostStage(false)}>
                      Batal
                    </Button>
                    <Button size="sm" onClick={() => void confirmLost()} className="bg-rose-600 hover:bg-rose-700 text-white">
                      Tandai Kalah
                    </Button>
                  </div>
                </div>
              )}
              {lead.stage === 'LOST' && lead.lostReason && (
                <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2">
                  Alasan kalah: <span className="font-semibold">{lead.lostReason}</span>
                </div>
              )}
            </div>
          )}

          {/* 1-Click ERP Conversion */}
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0D1422] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                1-Klik Konversi ke ERP
              </div>
              {lead.convertedQuotationNumber && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                  {lead.convertedQuotationNumber}
                </span>
              )}
              {lead.convertedSoNumber && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                  {lead.convertedSoNumber}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!canConvertCustomer || converting !== null}
                onClick={async () => {
                  setConverting('customer');
                  await onConvertCustomer(lead.id);
                  setConverting(null);
                }}
                className="justify-between"
              >
                <span className="inline-flex items-center gap-1.5">
                  <UserPlus className="h-3.5 w-3.5" />
                  {lead.customerId ? 'Terhubung Customer' : 'Ke Customer'}
                </span>
                <ArrowRight className="h-3 w-3 opacity-60" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!canConvertQuotation || converting !== null}
                onClick={async () => {
                  setConverting('quotation');
                  await onConvertQuotation(lead.id);
                  setConverting(null);
                }}
                className="justify-between"
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" />
                  Buat Quotation
                </span>
                <ArrowRight className="h-3 w-3 opacity-60" />
              </Button>
              <Button
                size="sm"
                disabled={!canConvertSo || converting !== null}
                onClick={async () => {
                  setConverting('so');
                  await onConvertSo(lead.id);
                  setConverting(null);
                }}
                className="justify-between"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShoppingCart className="h-3.5 w-3.5" />
                  Buat Sales Order
                </span>
                <ArrowRight className="h-3 w-3 opacity-80" />
              </Button>
            </div>
          </div>

          {/* Requested Items & Notes */}
          {(lead.items.length > 0 || lead.notes) && (
            <div className="space-y-2.5">
              {lead.items.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-[#0B1B3A] dark:text-slate-200">
                    Daftar Barang Diminta ({lead.items.length})
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {lead.items.map((item) => (
                      <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate">
                            {item.name}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {item.sku || 'CUSTOM'}
                            {item.brand ? ` · ${item.brand}` : ''}
                            {item.variantLabel ? ` · ${item.variantLabel}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {item.qty} {item.unitLabel || 'PCS'}
                          </div>
                          {item.estimatedUnitPrice ? (
                            <div className="text-slate-500 dark:text-slate-400">
                              @ {formatIdr(item.estimatedUnitPrice)}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {lead.notes && (
                <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/50 dark:bg-[#0D1422] px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                  <div className="font-semibold text-[#0B1B3A] dark:text-slate-200 mb-1">
                    Catatan Kebutuhan
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed">{lead.notes}</p>
                </div>
              )}
            </div>
          )}

          {/* Add Activity Form */}
          {canWrite && (
            <form
              onSubmit={handleLogActivity}
              className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-[#0D1422] p-3.5 space-y-2.5"
            >
              <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                Catat Aktivitas & Jadwal Follow-Up
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <NativeSelect
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value as CrmActivityType)}
                >
                  {ACTIVITY_OPTIONS.map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.id}
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  aria-label="Tanggal follow-up berikutnya"
                />
              </div>
              <Input
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Ringkasan (mis. Follow up penawaran via WA, kirim revisi qty)"
                required
              />
              <Textarea
                rows={2}
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                placeholder="Hasil / next step (opsional)"
              />
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={submittingAct}>
                  {submittingAct ? 'Menyimpan...' : 'Simpan Aktivitas'}
                </Button>
              </div>
            </form>
          )}

          {/* Timeline */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Riwayat Aktivitas ({leadActivities.length})
            </div>
            {leadActivities.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada log aktivitas untuk prospek ini.
              </p>
            ) : (
              <div className="space-y-2">
                {leadActivities.map((act) => (
                  <div
                    key={act.id}
                    className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#0D1422] p-3 flex items-start gap-2.5"
                  >
                    {canWrite && act.followUpDate ? (
                      <button
                        type="button"
                        onClick={() => void onToggleActivity(act.id, !act.completed)}
                        aria-label={act.completed ? 'Buka kembali follow-up' : 'Tandai selesai'}
                        className="mt-0.5 text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                      >
                        {act.completed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>
                    ) : (
                      <span className="mt-1.5 h-2 w-2 rounded-full bg-[#1B5E99] dark:bg-blue-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {CRM_ACTIVITY_LABELS[act.activityType]?.id}
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          {act.createdAt.slice(0, 10)}
                          {act.createdByName ? ` · ${act.createdByName}` : ''}
                        </span>
                      </div>
                      <p
                        className={cn(
                          'text-xs text-slate-700 dark:text-slate-200',
                          act.completed && act.followUpDate && 'line-through opacity-70'
                        )}
                      >
                        {act.summary}
                      </p>
                      {act.outcome && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">{act.outcome}</p>
                      )}
                      {act.followUpDate && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 pt-0.5 tabular-nums">
                          <CalendarClock className="h-3 w-3" />
                          Follow-up: {act.followUpDate}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
