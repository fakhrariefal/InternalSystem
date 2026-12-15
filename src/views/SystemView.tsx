import {
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  History,
  Lock,
  Mail,
  MessageSquare,
  Monitor,
  Moon,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  buildReminderDrafts,
  DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
  formatApprovalTriggerReasonLabel,
  formatCurrency,
  getEffectiveTaxRatePercent,
  isCompanyPkp,
} from '../models/erpLogic';
import {
  filterByPeriodPreset,
  parseAuditDiffDetails,
  type TablePeriodPreset,
} from '../models/erpUpgrades';
import { canDecideApproval, hasPermission, ROLE_MAX_DISCOUNT_PERCENT } from '../models/rbac';
import type { DatabaseResetChallenge } from '../models/executiveSummary';
import type { ApprovalRequest, ApprovalRequestStatus, ApprovalRule, UserRole } from '../models/types';
import { exportTableToCsv } from '../services/exportService';

function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function SystemView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openDetailDrawer, getModuleTab, setModuleTab, themePreference, setThemePreference, resolvedTheme } =
    useUiPreferences();
  const canEditSettings = hasPermission(currentUser?.role, 'system:settings');
  const isDirektur = hasPermission(currentUser?.role, 'master:users');
  const canManageApprovalRules = hasPermission(currentUser?.role, 'approval:rules');
  const canReviewApprovals = hasPermission(currentUser?.role, 'approval:review');
  const activeSystemTab = getModuleTab('system', canReviewApprovals ? 'approvals' : 'audit');
  const setActiveSystemTab = (tab: string) => setModuleTab('system', tab);

  const [approvalStatusFilter, setApprovalStatusFilter] = useState<'ALL' | ApprovalRequestStatus>('Pending');
  const [approvalDecisionTarget, setApprovalDecisionTarget] = useState<{
    request: ApprovalRequest;
    decision: 'Approved' | 'Rejected';
  } | null>(null);
  const [approvalDecisionNotes, setApprovalDecisionNotes] = useState('');
  const [submittingApprovalDecision, setSubmittingApprovalDecision] = useState(false);

  const [editingRule, setEditingRule] = useState<ApprovalRule | null>(null);
  const [ruleThresholdInput, setRuleThresholdInput] = useState('0');
  const [ruleDiscountInput, setRuleDiscountInput] = useState('0');
  const [ruleApproverRole, setRuleApproverRole] = useState<'Manager' | 'Direktur'>('Manager');
  const [ruleDescriptionInput, setRuleDescriptionInput] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetStep, setResetStep] = useState<1 | 2>(1);
  const [resetChallenge, setResetChallenge] = useState<DatabaseResetChallenge | null>(null);
  const [requestingResetChallenge, setRequestingResetChallenge] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const [resettingDb, setResettingDb] = useState(false);

  const [companyName, setCompanyName] = useState(state.settings.companyName || '');
  const [tagline, setTagline] = useState(state.settings.tagline || '');
  const [npwp, setNpwp] = useState(state.settings.npwp || '');
  const [address, setAddress] = useState(state.settings.address || '');
  const [phone, setPhone] = useState(state.settings.phone || '');
  const [email, setEmail] = useState(state.settings.email || '');
  const [bankName, setBankName] = useState(state.settings.bankName || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(
    state.settings.bankAccountNumber || ''
  );
  const [bankAccountHolder, setBankAccountHolder] = useState(
    state.settings.bankAccountHolder || ''
  );
  const [managerLimit, setManagerLimit] = useState(
    String(state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR)
  );
  const [usdRate, setUsdRate] = useState(String(state.settings.defaultExchangeRateUsdIdr || 16250));
  const [taxRate, setTaxRate] = useState(String(state.settings.taxRatePercent ?? 11));
  const [isPkp, setIsPkp] = useState<boolean>(() => isCompanyPkp(state.settings));
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setCompanyName(state.settings.companyName || '');
    setTagline(state.settings.tagline || '');
    setNpwp(state.settings.npwp || '');
    setAddress(state.settings.address || '');
    setPhone(state.settings.phone || '');
    setEmail(state.settings.email || '');
    setBankName(state.settings.bankName || '');
    setBankAccountNumber(state.settings.bankAccountNumber || '');
    setBankAccountHolder(state.settings.bankAccountHolder || '');
    setManagerLimit(
      String(state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR)
    );
    setUsdRate(String(state.settings.defaultExchangeRateUsdIdr || 16250));
    setTaxRate(String(state.settings.taxRatePercent ?? 11));
    setIsPkp(isCompanyPkp(state.settings));
  }, [state.settings]);

  const reminderDrafts = useMemo(
    () =>
      buildReminderDrafts({
        invoices: state.invoices,
        purchaseOrders: state.purchaseOrders,
        products: state.products,
        batches: state.inventoryBatches,
        customers: state.customers,
        suppliers: state.suppliers,
        lang,
        companyName: state.settings.companyName,
      }),
    [
      lang,
      state.customers,
      state.inventoryBatches,
      state.invoices,
      state.products,
      state.purchaseOrders,
      state.settings.companyName,
      state.suppliers,
    ]
  );

  const copyDraft = async (id: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
      toast.success('Draft pesan berhasil disalin ke clipboard.');
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      toast.error('Tidak dapat menyalin teks otomatis di browser ini.');
    }
  };

  const [auditPeriod, setAuditPeriod] = useState<TablePeriodPreset>('all');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(25);

  const filteredAuditLogs = useMemo(
    () => state.auditLogs.filter((l) => filterByPeriodPreset(l.createdAt, auditPeriod)),
    [auditPeriod, state.auditLogs]
  );

  const pagedAuditLogs = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'auditLogs',
    localItems: filteredAuditLogs,
    page: auditPage,
    pageSize: auditPageSize,
    periodPreset: auditPeriod,
    syncTrigger: state.auditLogs.length,
  });

  const auditIds = useMemo(() => filteredAuditLogs.map((l) => l.id), [filteredAuditLogs]);
  const auditSelection = useBulkSelection(auditIds);
  const notifIds = useMemo(() => state.notifications.map((n) => n.id), [state.notifications]);
  const notifSelection = useBulkSelection(notifIds);

  const exportSelectedAudits = () => {
    const picked = auditSelection.pickSelected(state.auditLogs);
    if (picked.length === 0) return;
    exportTableToCsv(
      `Audit_Log_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['Waktu', 'Modul', 'Aksi', 'Pengguna', 'Role', 'Detail'],
      picked.map((l) => [
        (l.createdAt || '').slice(0, 19).replace('T', ' '),
        l.module,
        l.action,
        l.actorEmail || l.actorId,
        l.actorRole,
        l.details || '-',
      ])
    );
    toast.success(`${picked.length} baris Audit Log diekspor ke CSV.`);
  };

  const pendingApprovalsCount = useMemo(
    () => state.approvalRequests.filter((r) => r.status === 'Pending').length,
    [state.approvalRequests]
  );

  const approvedApprovalsCount = useMemo(
    () => state.approvalRequests.filter((r) => r.status === 'Approved').length,
    [state.approvalRequests]
  );

  const activeRulesCount = useMemo(
    () => state.approvalRules.filter((r) => r.active).length,
    [state.approvalRules]
  );

  const filteredApprovalRequests = useMemo(() => {
    if (approvalStatusFilter === 'ALL') return state.approvalRequests;
    return state.approvalRequests.filter((r) => r.status === approvalStatusFilter);
  }, [approvalStatusFilter, state.approvalRequests]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A]">
          {tr('Sistem, Approval Center & Audit Trail', 'System, Approval Center & Audit Trail')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600">
          {tr(
            'Pusat persetujuan berjenjang (Manager/Direktur), jejak perubahan tingkat field yang immutable, notifikasi, dan parameter tata kelola.',
            'Tiered Approval Center (Manager/Director), immutable field-level audit trail, notifications, and governance settings.'
          )}
        </p>
      </div>

      <Tabs value={activeSystemTab} onValueChange={setActiveSystemTab}>
        <TabsList>
          <TabsTrigger value="approvals">
            {tr('Approval Center', 'Approval Center')} ({pendingApprovalsCount})
          </TabsTrigger>
          <TabsTrigger value="audit">
            {tr('Audit Log', 'Audit Log')} ({state.auditLogs.length})
          </TabsTrigger>
          <TabsTrigger value="notifications">
            {tr('Notifikasi & Follow-Up', 'Notifications & Follow-Up')} (
            {state.notifications.length + reminderDrafts.length})
          </TabsTrigger>
          <TabsTrigger value="company">
            {tr('Pengaturan Perusahaan', 'Company Settings')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="approvals" className="space-y-5">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Menunggu Persetujuan</div>
                  <div className="text-2xl font-bold text-[#8F670D] dark:text-[#D9AA32] tabular-nums mt-0.5">
                    {pendingApprovalsCount}
                  </div>
                </div>
                <ShieldCheck className="h-5 w-5 text-[#D9AA32]" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Dokumen Disetujui</div>
                  <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                    {approvedApprovalsCount}
                  </div>
                </div>
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Aturan Approval Aktif</div>
                  <div className="text-2xl font-bold text-[#1B5E99] dark:text-sky-300 tabular-nums mt-0.5">
                    {activeRulesCount} / {state.approvalRules.length}
                  </div>
                </div>
                <Sliders className="h-5 w-5 text-[#1B5E99] dark:text-sky-400" />
              </CardContent>
            </Card>
          </div>

          {/* Approval Requests Queue */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  Antrean Permintaan Persetujuan ({filteredApprovalRequests.length})
                </CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  SO dengan piutang jatuh tempo, melebihi Credit Limit, diskon di atas batas role, dan pengajuan PO di atas ambang otoritas.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Pending', 'Approved', 'Rejected', 'ALL'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setApprovalStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      approvalStatusFilter === st
                        ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white border-[#0B1B3A] dark:border-[#1B5E99]'
                        : 'bg-white dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-white/10'
                    }`}
                  >
                    {st === 'ALL' ? 'Semua' : st}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800">
              {filteredApprovalRequests.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada permintaan approval dengan status {approvalStatusFilter === 'ALL' ? 'apa pun' : approvalStatusFilter}.
                </div>
              ) : (
                filteredApprovalRequests.map((req) => {
                  const userCanDecide =
                    req.status === 'Pending' &&
                    canDecideApproval(currentUser?.role, req.requiredApproverRole);
                  return (
                    <div
                      key={req.id}
                      className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-white/5"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#1B5E99] dark:text-[#D9AA32]">
                            {req.requestNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openDetailDrawer({
                                entityType:
                                  req.documentType === 'PURCHASE_ORDER'
                                    ? 'purchase_order'
                                    : 'sales_order',
                                id: req.documentId,
                              })
                            }
                            className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#0B1B3A] dark:text-slate-100 hover:text-[#1B5E99] dark:hover:text-sky-300 hover:underline cursor-pointer"
                          >
                            <span>{req.documentNumber}</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                          <StatusLabel
                            status={req.status}
                            tone={
                              req.status === 'Approved'
                                ? 'success'
                                : req.status === 'Rejected'
                                  ? 'danger'
                                  : 'warning'
                            }
                          />
                          <StatusLabel
                            status={`Otoritas: ${req.requiredApproverRole}`}
                            tone={req.requiredApproverRole === 'Direktur' ? 'danger' : 'info'}
                          />
                        </div>

                        <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            Partner: <strong className="text-[#0B1B3A] dark:text-slate-100">{req.counterpartyName}</strong>
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span>
                            Nominal:{' '}
                            <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                              {formatCurrency(req.documentAmountIdr, 'IDR')}
                            </strong>
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Diajukan oleh {req.requestedByName} ({req.requestedByRole}) pada{' '}
                            <span className="font-mono tabular-nums">
                              {(req.requestedAt || '').slice(0, 10)}
                            </span>
                          </span>
                        </div>

                        {(req.triggerReasons.length > 0 || req.triggerSummary) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {req.triggerReasons.map((reason, rIdx) => (
                              <span
                                key={`${req.id}_reason_${rIdx}`}
                                className="inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-300"
                              >
                                <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                <span>{formatApprovalTriggerReasonLabel(reason)}</span>
                              </span>
                            ))}
                            {req.triggerSummary && (
                              <span className="text-[11px] text-slate-600 dark:text-slate-400">{req.triggerSummary}</span>
                            )}
                          </div>
                        )}

                        {req.status !== 'Pending' && req.decidedByName && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 pt-0.5">
                            Keputusan oleh <strong>{req.decidedByName}</strong> ({req.decidedByRole}) pada{' '}
                            <span className="font-mono tabular-nums">
                              {(req.decidedAt || '').slice(0, 16).replace('T', ' ')}
                            </span>
                            {req.decisionNotes ? ` — "${req.decisionNotes}"` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            openDetailDrawer({
                              entityType:
                                req.documentType === 'PURCHASE_ORDER'
                                  ? 'purchase_order'
                                  : 'sales_order',
                              id: req.documentId,
                            })
                          }
                        >
                          <History className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Detail &amp; Log
                        </Button>
                        {req.status === 'Pending' && (
                          userCanDecide ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="accent"
                                onClick={() => {
                                  setApprovalDecisionNotes('');
                                  setApprovalDecisionTarget({ request: req, decision: 'Approved' });
                                }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setApprovalDecisionNotes('');
                                  setApprovalDecisionTarget({ request: req, decision: 'Rejected' });
                                }}
                                className="border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </Button>
                            </>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-2">
                              Menunggu Otoritas {req.requiredApproverRole}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Approval Rules + Role Discount Cap Matrix */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <Card className="xl:col-span-8">
              <CardHeader>
                <CardTitle className="text-base">
                  Aturan Approval Workflow Otomatis ({state.approvalRules.length})
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Parameter ambang batas transaksi yang memicu persetujuan bertingkat sebelum dokumen dapat diproses.
                </p>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                  {state.approvalRules.map((rule) => (
                    <div key={`m_rule_${rule.id}`} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-bold text-[#1B5E99] dark:text-[#D9AA32]">
                            {rule.ruleCode} · {rule.documentType === 'PURCHASE_ORDER' ? 'PO' : 'SO'}
                          </div>
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{rule.ruleName}</div>
                          {rule.description && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {rule.description}
                            </div>
                          )}
                        </div>
                        <StatusLabel
                          status={rule.active ? 'Aktif' : 'Non-Aktif'}
                          tone={rule.active ? 'success' : 'neutral'}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>
                          {tr('Ambang', 'Threshold')}:{' '}
                          <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                            {rule.triggerType === 'SO_DISCOUNT_EXCEEDED'
                              ? `${rule.maxDiscountPercent}%`
                              : rule.thresholdAmountIdr > 0
                                ? formatCurrency(rule.thresholdAmountIdr, 'IDR')
                                : 'Otomatis'}
                          </strong>
                        </span>
                        <span>
                          Approver: <strong className="text-[#0B1B3A] dark:text-slate-100">{rule.requiredApproverRole}</strong>
                        </span>
                      </div>
                      {canManageApprovalRules && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingRule(rule);
                              setRuleThresholdInput(String(rule.thresholdAmountIdr || 0));
                              setRuleDiscountInput(String(rule.maxDiscountPercent || 0));
                              setRuleApproverRole(rule.requiredApproverRole);
                              setRuleDescriptionInput(rule.description || '');
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void erp.toggleApprovalRule(rule.id)}
                          >
                            {rule.active ? 'Matikan' : 'Aktifkan'}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="py-2.5 px-3.5 font-semibold">Kode &amp; Aturan</th>
                        <th className="py-2.5 px-3 font-semibold">Dokumen</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Ambang / Batas</th>
                        <th className="py-2.5 px-3 font-semibold">Approver</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        {canManageApprovalRules && (
                          <th className="py-2.5 px-3.5 font-semibold text-right">Aksi</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {state.approvalRules.map((rule) => (
                        <tr key={rule.id} className="hover:bg-slate-50/70 dark:hover:bg-white/5">
                          <td className="py-2.5 px-3.5">
                            <div className="font-mono text-[11px] font-bold text-[#1B5E99] dark:text-[#D9AA32]">
                              {rule.ruleCode}
                            </div>
                            <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{rule.ruleName}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{rule.description}</div>
                          </td>
                          <td className="py-2.5 px-3 uppercase font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {rule.documentType === 'PURCHASE_ORDER' ? 'PO' : 'SO'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                            {rule.triggerType === 'SO_DISCOUNT_EXCEEDED'
                              ? `${rule.maxDiscountPercent}%`
                              : rule.thresholdAmountIdr > 0
                                ? formatCurrency(rule.thresholdAmountIdr, 'IDR')
                                : 'Otomatis'}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {rule.requiredApproverRole}
                            {rule.triggerType === 'PO_AMOUNT_THRESHOLD' && rule.escalationAmountIdr > 0
                              ? ' → Direktur'
                              : ''}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusLabel
                              status={rule.active ? 'Aktif' : 'Non-Aktif'}
                              tone={rule.active ? 'success' : 'neutral'}
                            />
                          </td>
                          {canManageApprovalRules && (
                            <td className="py-2.5 px-3.5 text-right whitespace-nowrap space-x-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditingRule(rule);
                                  setRuleThresholdInput(String(rule.thresholdAmountIdr || 0));
                                  setRuleDiscountInput(String(rule.maxDiscountPercent || 0));
                                  setRuleApproverRole(rule.requiredApproverRole);
                                  setRuleDescriptionInput(rule.description || '');
                                }}
                              >
                                Edit
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void erp.toggleApprovalRule(rule.id)}
                              >
                                {rule.active ? 'Matikan' : 'Aktifkan'}
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card className="xl:col-span-4">
              <CardHeader>
                <CardTitle className="text-base">Batas Diskon Maksimal per Role</CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Diskon item melebihi batas role otomatis membutuhkan approval atasan.
                </p>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                  {(Object.entries(ROLE_MAX_DISCOUNT_PERCENT) as Array<[UserRole, number]>).map(
                    ([role, maxPct]) => (
                      <div key={`m_disc_${role}`} className="flex items-center justify-between px-4 py-2.5 text-xs">
                        <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">{role}</span>
                        <span className="font-mono tabular-nums font-bold text-[#1B5E99] dark:text-[#D9AA32]">
                          {maxPct}%
                        </span>
                      </div>
                    )
                  )}
                </div>
                <table className="w-full text-xs hidden md:table">
                  <thead className="bg-slate-50 dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="py-2 px-4 text-left font-semibold">Role Pengguna</th>
                      <th className="py-2 px-4 text-right font-semibold">Maks Diskon Tanpa Approval</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(Object.entries(ROLE_MAX_DISCOUNT_PERCENT) as Array<[UserRole, number]>).map(
                      ([role, maxPct]) => (
                        <tr key={role}>
                          <td className="py-2 px-4 font-semibold text-[#0B1B3A] dark:text-slate-100">{role}</td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums font-bold text-[#1B5E99] dark:text-[#D9AA32]">
                            {maxPct}%
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="audit" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PeriodFilterChips
              value={auditPeriod}
              onChange={(preset) => {
                setAuditPeriod(preset);
                setAuditPage(1);
              }}
            />
            <DensityToggleButton />
          </div>

          {filteredAuditLogs.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <SelectCheckbox
                  checked={auditSelection.allVisibleSelected}
                  indeterminate={auditSelection.someVisibleSelected}
                  onChange={auditSelection.toggleAllVisible}
                  ariaLabel="Pilih semua log audit"
                />
                <span>Pilih Semua ({filteredAuditLogs.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={auditSelection.selectedCount}
            itemLabel="log audit"
            onClear={auditSelection.clearSelection}
            actions={[
              {
                id: 'export-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedAudits,
              },
              ...(isDirektur
                ? [
                    {
                      id: 'delete-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${auditSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteAuditLogs(Array.from(auditSelection.selectedIds));
                        auditSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Audit Cards */}
          <div className="space-y-2.5 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {pagedAuditLogs.items.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada catatan audit sistem pada periode ini.
                </CardContent>
              </Card>
            ) : (
              pagedAuditLogs.items.map((log) => {
                const parsed = parseAuditDiffDetails(log.details);
                const jsonFieldDiffs = log.changedFields
                  ? Object.entries(log.changedFields).map(([field, vals]) => ({
                      field,
                      before: vals.old_value === null || vals.old_value === undefined ? '-' : String(vals.old_value),
                      after: vals.new_value === null || vals.new_value === undefined ? '-' : String(vals.new_value),
                    }))
                  : [];
                const displayDiffs = jsonFieldDiffs.length > 0 ? jsonFieldDiffs : parsed.diffs;
                const isImmutableAudit = Boolean(
                  log.tableName || (log.changedFields && Object.keys(log.changedFields).length > 0)
                );
                return (
                <Card key={`m_aud_${log.id}`} className={auditSelection.isSelected(log.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-[#10213F]' : ''}>
                  <CardContent className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <SelectCheckbox
                          checked={auditSelection.isSelected(log.id)}
                          onChange={() => auditSelection.toggleOne(log.id)}
                          ariaLabel={`Pilih log audit ${log.action}`}
                        />
                        <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">{log.action}</span>
                      </div>
                      <StatusLabel status={log.tableName || log.module} tone="info" />
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">{parsed.summary || '-'}</div>
                    {displayDiffs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {displayDiffs.map((d, di) => (
                          <span
                            key={di}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] px-1.5 py-0.5 text-[10px] font-mono"
                          >
                            <span className="font-semibold text-slate-600 dark:text-slate-300">{d.field}:</span>
                            <span className="line-through text-red-600 dark:text-red-400">{d.before}</span>
                            <span aria-hidden="true">→</span>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">{d.after}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span className="truncate">
                        {log.actorEmail || log.actorId} ({log.actorRole})
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono tabular-nums">
                          {(log.createdAt || '').slice(0, 16).replace('T', ' ') || '-'}
                        </span>
                        {isImmutableAudit ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                            <Lock className="h-3 w-3" />
                          </span>
                        ) : (
                          isDirektur && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus audit ${log.action}`}
                              onClick={() =>
                                setConfirmDelete({
                                  title: 'Hapus Entri Audit Log?',
                                  description: 'Catatan jejak audit yang dipilih akan dihapus permanen.',
                                  detail: `${log.module} — ${log.action}`,
                                  onConfirm: async () => {
                                    await erp.deleteAuditLog(log.id);
                                  },
                                })
                              }
                              className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 h-7 px-2"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
                );
              })
            )}
          </div>

          <div className="md:hidden">
            <TablePaginationBar
              totalItems={pagedAuditLogs.totalItems}
              currentPage={pagedAuditLogs.currentPage}
              totalPages={pagedAuditLogs.totalPages}
              pageSize={pagedAuditLogs.pageSize}
              startIndex={pagedAuditLogs.startIndex}
              endIndex={pagedAuditLogs.endIndex}
              onPageChange={setAuditPage}
              onPageSizeChange={setAuditPageSize}
            />
          </div>

          {/* Desktop Audit Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto erp-table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={auditSelection.allVisibleSelected}
                        indeterminate={auditSelection.someVisibleSelected}
                        onChange={auditSelection.toggleAllVisible}
                        ariaLabel="Pilih semua log audit"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Waktu</th>
                    <th className="py-3 px-3 font-semibold">Modul</th>
                    <th className="py-3 px-3 font-semibold">Aksi</th>
                    <th className="py-3 px-3 font-semibold">Pengguna &amp; Role</th>
                    <th className="py-3 px-4 font-semibold">Detail &amp; Perubahan (Before → After)</th>
                    {isDirektur && <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedAuditLogs.items.length === 0 ? (
                    <tr>
                      <td colSpan={isDirektur ? 7 : 6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada catatan audit sistem pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    pagedAuditLogs.items.map((log) => {
                      const parsed = parseAuditDiffDetails(log.details);
                      const jsonFieldDiffs = log.changedFields
                        ? Object.entries(log.changedFields).map(([field, vals]) => ({
                            field,
                            before: vals.old_value === null || vals.old_value === undefined ? '-' : String(vals.old_value),
                            after: vals.new_value === null || vals.new_value === undefined ? '-' : String(vals.new_value),
                          }))
                        : [];
                      const displayDiffs = jsonFieldDiffs.length > 0 ? jsonFieldDiffs : parsed.diffs;
                      const isImmutableAudit = Boolean(
                        log.tableName || (log.changedFields && Object.keys(log.changedFields).length > 0)
                      );
                      return (
                      <tr
                        key={log.id}
                        className={auditSelection.isSelected(log.id) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={auditSelection.isSelected(log.id)}
                            onChange={() => auditSelection.toggleOne(log.id)}
                            ariaLabel={`Pilih log audit ${log.action}`}
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {(log.createdAt || '').slice(0, 19).replace('T', ' ') || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                          <div>{log.module}</div>
                          {log.tableName && (
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{log.tableName}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">{log.action}</td>
                        <td className="py-2.5 px-3">
                          <span className="text-slate-700 dark:text-slate-300">{log.actorEmail || log.actorId}</span>{' '}
                          <span className="text-[#1B5E99] dark:text-[#D9AA32] font-semibold">({log.actorRole})</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 space-y-1">
                          <div>{parsed.summary || '-'}</div>
                          {displayDiffs.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {displayDiffs.map((d, di) => (
                                <span
                                  key={di}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] px-1.5 py-0.5 text-[10px] font-mono"
                                >
                                  <span className="font-semibold text-slate-600 dark:text-slate-300">{d.field}:</span>
                                  <span className="line-through text-red-600 dark:text-red-400">{d.before}</span>
                                  <span aria-hidden="true">→</span>
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">{d.after}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        {isDirektur && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap sticky-action-col">
                            {isImmutableAudit ? (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400"
                                title="Field-level audit log bersifat immutable"
                              >
                                <Lock className="h-3 w-3" />
                                <span>Immutable</span>
                              </span>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus audit ${log.action}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Entri Audit Log?',
                                    description: 'Catatan jejak audit yang dipilih akan dihapus permanen.',
                                    detail: `${log.module} — ${log.action}`,
                                    onConfirm: async () => {
                                      await erp.deleteAuditLog(log.id);
                                    },
                                  })
                                }
                                className="text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <TablePaginationBar
                totalItems={pagedAuditLogs.totalItems}
                currentPage={pagedAuditLogs.currentPage}
                totalPages={pagedAuditLogs.totalPages}
                pageSize={pagedAuditLogs.pageSize}
                startIndex={pagedAuditLogs.startIndex}
                endIndex={pagedAuditLogs.endIndex}
                onPageChange={setAuditPage}
                onPageSizeChange={setAuditPageSize}
              />
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="notifications" className="space-y-5">
          {/* Smart Follow-Up Draft Composer */}
          <Card>
            <CardHeader>
              <CardTitle>
                Smart Follow-Up Draft Composer ({reminderDrafts.length})
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Draft pengingat otomatis untuk piutang jatuh tempo, approval PO, stok minimum, dan batch mendekati expired.
              </p>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
              {reminderDrafts.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada follow-up mendesak saat ini.
                </div>
              ) : (
                reminderDrafts.map((d) => (
                  <div key={d.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusLabel
                          status={d.category}
                          tone={
                            d.severity === 'critical'
                              ? 'danger'
                              : d.severity === 'warning'
                              ? 'warning'
                              : 'info'
                          }
                        />
                        <span className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">{d.subject}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        PIC: <strong className="text-slate-700 dark:text-slate-200">{d.recipientName}</strong>
                      </span>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 bg-[#F4F7FB] dark:bg-[#10213F] border border-slate-200/80 dark:border-slate-700 rounded-lg p-3">
                      {d.message}
                    </pre>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void copyDraft(d.id, d.message)}
                      >
                        {copiedId === d.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === d.id ? 'Tersalin' : 'Salin Draft'}
                      </Button>
                      {d.whatsappUrl && (
                        <a
                          href={d.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-3 min-h-[36px] text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Kirim WhatsApp
                        </a>
                      )}
                      {d.mailtoUrl && (
                        <a
                          href={d.mailtoUrl}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#BFD9EF] dark:border-sky-800/70 bg-[#EBF3FA] dark:bg-sky-950/40 px-3 min-h-[36px] text-xs font-semibold text-[#154C7E] dark:text-sky-300 hover:bg-[#dcebf7] dark:hover:bg-sky-900/50 transition-colors"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Kirim Email
                        </a>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => erp.setActiveModule(d.targetModule)}
                      >
                        Buka Modul
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle>Notifikasi Internal Sistem ({state.notifications.length})</CardTitle>
              {state.notifications.length > 0 && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                  <SelectCheckbox
                    checked={notifSelection.allVisibleSelected}
                    indeterminate={notifSelection.someVisibleSelected}
                    onChange={notifSelection.toggleAllVisible}
                    ariaLabel="Pilih semua notifikasi"
                  />
                  <span>Pilih Semua</span>
                </label>
              )}
            </CardHeader>
            {notifSelection.selectedCount > 0 && (
              <div className="px-4 pb-3">
                <BulkActionBar
                  selectedCount={notifSelection.selectedCount}
                  itemLabel="notifikasi"
                  onClear={notifSelection.clearSelection}
                  actions={[
                    {
                      id: 'mark-read-bulk',
                      label: 'Tandai Dibaca',
                      icon: <CheckCheck className="h-3.5 w-3.5" />,
                      variant: 'outline',
                      onClick: async () => {
                        await erp.bulkMarkNotificationsRead(Array.from(notifSelection.selectedIds));
                        notifSelection.clearSelection();
                      },
                    },
                    ...(isDirektur
                      ? [
                          {
                            id: 'delete-notif-bulk',
                            label: 'Hapus Terpilih',
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            variant: 'destructive' as const,
                            requiresConfirm: true,
                            confirmLabel: `Konfirmasi Hapus (${notifSelection.selectedCount})`,
                            onClick: async () => {
                              await erp.bulkDeleteNotifications(Array.from(notifSelection.selectedIds));
                              notifSelection.clearSelection();
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            )}
            <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
              {state.notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada notifikasi internal tersimpan.
                </div>
              ) : (
                state.notifications.map((n) => {
                  const isRead = currentUser ? (n.readBy || []).includes(currentUser.uid) : false;
                  return (
                    <div
                      key={n.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        notifSelection.isSelected(n.id) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : ''
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <SelectCheckbox
                          checked={notifSelection.isSelected(n.id)}
                          onChange={() => notifSelection.toggleOne(n.id)}
                          ariaLabel={`Pilih notifikasi ${n.title}`}
                          className="mt-1"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">{n.title}</span>
                            <StatusLabel
                              status={n.severity}
                              tone={
                                n.severity === 'critical'
                                  ? 'danger'
                                  : n.severity === 'warning'
                                  ? 'warning'
                                  : 'info'
                              }
                            />
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isRead && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void erp.markNotificationRead(n.id)}
                            className="flex-1 sm:flex-none"
                          >
                            Tandai Dibaca
                          </Button>
                        )}
                        {n.linkModule && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => erp.setActiveModule(n.linkModule!)}
                            className="flex-1 sm:flex-none"
                          >
                            Buka Modul
                          </Button>
                        )}
                        {isDirektur && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus notifikasi ${n.title}`}
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Hapus Notifikasi Sistem?',
                                description: 'Notifikasi ini akan dihapus permanen dari riwayat internal.',
                                detail: n.title,
                                onConfirm: async () => {
                                  await erp.deleteNotification(n.id);
                                },
                              })
                            }
                            className="text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="company" className="space-y-5">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle>
                  {tr('Preferensi Tampilan & Mode Warna', 'Appearance & Color Theme')}
                </CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Pilih tampilan terang, gelap, atau mengikuti pengaturan sistem perangkat (prefers-color-scheme).',
                    'Choose light, dark, or follow your device system appearance.'
                  )}
                </p>
              </div>
              <StatusLabel
                tone="info"
                status={
                  resolvedTheme === 'dark'
                    ? tr('Aktif: Mode Gelap', 'Active: Dark Mode')
                    : tr('Aktif: Mode Terang', 'Active: Light Mode')
                }
              />
            </CardHeader>
            <CardContent>
              <div
                role="radiogroup"
                aria-label={tr('Pilih mode tema tampilan', 'Select appearance mode')}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl"
              >
                {(
                  [
                    {
                      id: 'system' as const,
                      title: tr('Ikuti Sistem', 'Follow System'),
                      desc: tr('Otomatis sesuai prefers-color-scheme', 'Syncs with device theme'),
                      Icon: Monitor,
                    },
                    {
                      id: 'light' as const,
                      title: tr('Mode Terang', 'Light Mode'),
                      desc: tr('Kanvas cerah untuk ruang kerja terang', 'Bright canvas for daylight work'),
                      Icon: Sun,
                    },
                    {
                      id: 'dark' as const,
                      title: tr('Mode Gelap', 'Dark Mode'),
                      desc: tr('Kontras lembut untuk cahaya redup', 'Low-glare dark workspace'),
                      Icon: Moon,
                    },
                  ]
                ).map(({ id, title, desc, Icon }) => {
                  const selected = themePreference === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`settings-theme-${id}`}
                      onClick={() => setThemePreference(id)}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1B5E99] dark:border-[#D9AA32] bg-[#EBF3FA]/70 dark:bg-[#13284F]'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 mt-0.5 shrink-0 ${
                          selected
                            ? 'text-[#1B5E99] dark:text-[#D9AA32]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">
                          {title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <CardTitle>
                {tr(
                  'Profil, Rekening Resmi & Parameter Tata Kelola',
                  'Company Profile, Official Bank & Governance Parameters'
                )}
              </CardTitle>
              <StatusLabel
                tone={isCompanyPkp(state.settings) ? 'success' : 'warning'}
                status={
                  isCompanyPkp(state.settings)
                    ? `PKP · PPN ${getEffectiveTaxRatePercent(state.settings)}% Aktif`
                    : 'Non-PKP · PPN 0% (Tanpa PPN Masukan/Keluaran)'
                }
              />
            </CardHeader>
            <CardContent className="space-y-6">
              <form
                className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (savingSettings) return;
                  const cleanName = companyName.trim();
                  const parsedUsd = Number(usdRate);
                  const parsedTax = Number(taxRate);
                  const parsedLimit = Number(managerLimit);
                  if (cleanName.length < 2) {
                    toast.error('Nama perusahaan minimal 2 karakter.');
                    return;
                  }
                  if (!Number.isFinite(parsedUsd) || parsedUsd <= 0) {
                    toast.error('Kurs 1 USD harus lebih besar dari 0.');
                    return;
                  }
                  if (!Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100) {
                    toast.error('PPN Default harus antara 0% sampai 100%.');
                    return;
                  }
                  if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
                    toast.error('Batas approval PO Manager harus lebih besar dari 0.');
                    return;
                  }
                  setSavingSettings(true);
                  try {
                    await erp.updateCompanySettings({
                      companyName: cleanName,
                      tagline: tagline.trim(),
                      npwp: npwp.trim(),
                      address: address.trim(),
                      phone: phone.trim(),
                      email: email.trim(),
                      bankName: bankName.trim(),
                      bankAccountNumber: bankAccountNumber.trim(),
                      bankAccountHolder: bankAccountHolder.trim(),
                      managerApprovalLimitIdr: parsedLimit,
                      defaultExchangeRateUsdIdr: parsedUsd,
                      taxRatePercent: parsedTax,
                      isPkp,
                    });
                  } finally {
                    setSavingSettings(false);
                  }
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="set-name">Nama Perusahaan</Label>
                  <Input
                    id="set-name"
                    disabled={!canEditSettings}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-tag">Tagline Sistem</Label>
                  <Input
                    id="set-tag"
                    disabled={!canEditSettings}
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-npwp">NPWP Perusahaan</Label>
                  <Input
                    id="set-npwp"
                    disabled={!canEditSettings}
                    value={npwp}
                    onChange={(e) => setNpwp(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-phone">Telepon Kantor</Label>
                  <Input
                    id="set-phone"
                    type="tel"
                    disabled={!canEditSettings}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-email">Email Operasional</Label>
                  <Input
                    id="set-email"
                    type="email"
                    disabled={!canEditSettings}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-pkp">Status Pengusaha Kena Pajak (PKP)</Label>
                  <NativeSelect
                    id="set-pkp"
                    disabled={!canEditSettings}
                    value={isPkp ? 'pkp' : 'non-pkp'}
                    onChange={(e) => setIsPkp(e.target.value === 'pkp')}
                  >
                    <option value="non-pkp">Non-PKP (Belum PKP — PPN 0%, Tanpa PPN Masukan/Keluaran)</option>
                    <option value="pkp">PKP (Sudah PKP — Otomatis PPN)</option>
                  </NativeSelect>
                  <p className="text-[11px] text-slate-500">
                    {isPkp
                      ? 'Status PKP aktif: PO, GR/AP, SO, dan Retur otomatis menghitung & memposting jurnal PPN Masukan/Keluaran.'
                      : 'Status Non-PKP aktif: transaksi & jurnal otomatis PPN 0% (tanpa PPN Masukan/Keluaran). Ubah ke PKP kapan saja saat perusahaan sudah dikukuhkan PKP.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="set-usd">Kurs 1 USD (IDR)</Label>
                    <Input
                      id="set-usd"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      disabled={!canEditSettings}
                      value={usdRate}
                      onChange={(e) => setUsdRate(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="set-tax">PPN Default (%)</Label>
                    <Input
                      id="set-tax"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      disabled={!canEditSettings || !isPkp}
                      value={isPkp ? taxRate : '0'}
                      onChange={(e) => setTaxRate(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Official Invoice Bank & Manager Approval Matrix */}
                <div className="space-y-1">
                  <Label htmlFor="set-bank-name">Nama Bank Rekening Resmi Invoice</Label>
                  <Input
                    id="set-bank-name"
                    disabled={!canEditSettings}
                    placeholder="Contoh: Bank Mandiri Korporat"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-bank-no">Nomor Rekening Resmi Invoice</Label>
                  <Input
                    id="set-bank-no"
                    disabled={!canEditSettings}
                    placeholder="Contoh: 122-00-0987654-3"
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-bank-holder">Pemegang Rekening (a/n)</Label>
                  <Input
                    id="set-bank-holder"
                    disabled={!canEditSettings}
                    placeholder="PT Domestiq Hub Indonesia"
                    value={bankAccountHolder}
                    onChange={(e) => setBankAccountHolder(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="set-mgr-limit">
                    Batas Approval PO Manager (IDR) — Di atas ini wajib Direktur
                  </Label>
                  <Input
                    id="set-mgr-limit"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    disabled={!canEditSettings}
                    value={managerLimit}
                    onChange={(e) => setManagerLimit(sanitizeDigits(e.target.value))}
                    className="font-mono tabular-nums"
                  />
                  <div className="text-[11px] text-slate-500 font-mono">
                    {formatCurrency(Number(managerLimit) || 0, 'IDR')}
                  </div>
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor="set-addr">Alamat Kantor Pusat</Label>
                  <Textarea
                    id="set-addr"
                    disabled={!canEditSettings}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
                {canEditSettings && (
                  <div className="md:col-span-2">
                    <Button
                      type="submit"
                      variant="accent"
                      disabled={savingSettings}
                      className="w-full sm:w-auto"
                    >
                      {savingSettings
                        ? tr('Menyimpan...', 'Saving...')
                        : tr('Simpan Pengaturan Perusahaan', 'Save Company Settings')}
                    </Button>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>

          {isDirektur && (
            <Card className="mt-5 border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/25">
              <CardHeader>
                <CardTitle className="text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2 text-base">
                  <Database className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32] shrink-0" />
                  Inisialisasi &amp; Data Awal Database ERP
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
                <p>
                  Jika tabel Supabase Anda masih kosong, klik tombol di bawah untuk mengisi otomatis 16 Daftar Akun (CoA Standar Indonesia), gudang, satuan, kategori, master vendor/customer/produk, serta contoh transaksi awal ke workspace perusahaan Anda.
                </p>
                <Button
                  type="button"
                  variant="accent"
                  disabled={
                    erp.seedingDatabase ||
                    state.chartOfAccounts.length > 0 ||
                    state.warehouses.length > 0 ||
                    state.products.length > 0
                  }
                  onClick={() => void erp.seedInitialData()}
                >
                  <Database className="h-4 w-4" />
                  {erp.seedingDatabase
                    ? 'Mengisi Data ke Supabase...'
                    : state.chartOfAccounts.length > 0 || state.products.length > 0
                      ? 'Database Sudah Terisi Data'
                      : 'Muat Data Awal & CoA Standar ERP'}
                </Button>
              </CardContent>
            </Card>
          )}

          {isDirektur && (
            <Card className="mt-5 border-red-200 dark:border-red-900/70 bg-red-50/40 dark:bg-red-950/25">
              <CardHeader>
                <CardTitle className="text-red-800 dark:text-red-300 flex items-center gap-2 text-base">
                  <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                  Zona Berbahaya — Kosongkan / Reset Database Total (Khusus Direktur)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-red-900 dark:text-red-200">
                <p>
                  Tindakan ini akan menghapus permanen <strong>seluruh data</strong> di semua modul (Master Produk, Supplier, Buyer, Gudang, Kategori/UoM, Purchase Order, Vendor RFQ, Sales Order, Quotation, Retur, Inventory &amp; Batch, Invoice AP/AR, Buku Besar/CoA/Jurnal, Target Budget, Period Closing, Notifikasi, dan Audit Log). Akun Pengguna (RBAC) dan Profil Perusahaan tetap dipertahankan agar Anda tidak terkunci, serta database tidak akan diisi ulang data contoh secara otomatis.
                </p>
                <Button
                  type="button"
                  onClick={() => {
                    setResetStep(1);
                    setResetChallenge(null);
                    setResetPhrase('');
                    setResetModalOpen(true);
                  }}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                  Kosongkan Database Total Sekarang
                </Button>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* CONFIRM DELETE SINGLE RECORD DIALOG */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmDelete?.title}</DialogTitle>
            <DialogDescription>{confirmDelete?.description}</DialogDescription>
          </DialogHeader>
          {confirmDelete && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800">
              {confirmDelete.detail}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={deletingItem}
              onClick={() => setConfirmDelete(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={deletingItem}
              onClick={async () => {
                if (!confirmDelete) return;
                setDeletingItem(true);
                try {
                  await confirmDelete.onConfirm();
                  setConfirmDelete(null);
                } finally {
                  setDeletingItem(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {deletingItem ? 'Menghapus...' : 'Ya, Hapus Permanen'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM TOTAL DATABASE RESET DIALOG (2-STEP ATOMIC) */}
      <Dialog
        open={resetModalOpen}
        onOpenChange={(open) => {
          setResetModalOpen(open);
          if (!open) {
            setResetStep(1);
            setResetChallenge(null);
            setResetPhrase('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-red-700 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              {resetStep === 1
                ? 'Langkah 1/2 — Verifikasi Otoritas Direktur'
                : 'Langkah 2/2 — Konfirmasi Eksekusi Atomik'}
            </DialogTitle>
            <DialogDescription>
              {resetStep === 1
                ? 'Operasi ini bersifat atomik (all-or-nothing) di server dan hanya boleh dijalankan oleh Direktur. Terbitkan token konfirmasi sekali pakai terlebih dahulu.'
                : 'Token konfirmasi sekali pakai aktif selama 10 menit. Ketik kata KOSONGKAN untuk mengeksekusi pengosongan database secara atomik.'}
            </DialogDescription>
          </DialogHeader>

          {resetStep === 1 ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 text-red-900 space-y-1">
                <div className="font-bold">Dampak Operasi Atomik:</div>
                <p>
                  Seluruh transaksi PO/SO/RFQ, Invoice AP/AR, Jurnal GL, Master Produk/Partner/Gudang, Stok, dan Audit Log perusahaan akan dikosongkan dalam 1 transaksi database.
                </p>
                <p className="font-semibold">
                  Tetap dipertahankan: Akun Pengguna (RBAC) dan Profil Perusahaan.
                </p>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={requestingResetChallenge}
                  onClick={() => setResetModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={requestingResetChallenge}
                  onClick={async () => {
                    setRequestingResetChallenge(true);
                    try {
                      const challenge = await erp.requestDatabaseResetChallenge();
                      if (challenge) {
                        setResetChallenge(challenge);
                        setResetStep(2);
                      }
                    } finally {
                      setRequestingResetChallenge(false);
                    }
                  }}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  {requestingResetChallenge
                    ? 'Menerbitkan Token...'
                    : 'Lanjut ke Langkah 2 (Terbitkan Token)'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {resetChallenge && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Token Konfirmasi Aktif</span>
                    <span className="font-mono font-bold">
                      {resetChallenge.challengeToken.slice(0, 8)}...
                    </span>
                  </div>
                  <div className="text-[11px] text-amber-800">
                    Berlaku hingga {new Date(resetChallenge.expiresAt).toLocaleTimeString('id-ID')}
                  </div>
                </div>
              )}
              <Input
                aria-label="Ketik KOSONGKAN"
                placeholder="Ketik KOSONGKAN"
                value={resetPhrase}
                onChange={(e) => setResetPhrase(e.target.value)}
                className="font-mono uppercase"
              />
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={resettingDb}
                  onClick={() => {
                    setResetStep(1);
                    setResetPhrase('');
                  }}
                >
                  Kembali
                </Button>
                <Button
                  type="button"
                  disabled={
                    resettingDb ||
                    !resetChallenge ||
                    resetPhrase.trim().toUpperCase() !== 'KOSONGKAN'
                  }
                  onClick={async () => {
                    if (!resetChallenge) return;
                    setResettingDb(true);
                    try {
                      const ok = await erp.resetTotalDatabase({
                        confirmationPhrase: resetPhrase,
                        challengeToken: resetChallenge.challengeToken,
                      });
                      if (ok) {
                        setResetModalOpen(false);
                        setResetStep(1);
                        setResetChallenge(null);
                        setResetPhrase('');
                      }
                    } finally {
                      setResettingDb(false);
                    }
                  }}
                  className="bg-red-600 text-white hover:bg-red-700"
                >
                  {resettingDb ? 'Mengosongkan Atomik...' : 'Eksekusi Reset Atomik'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {/* APPROVAL DECISION DIALOG */}
      <Dialog
        open={!!approvalDecisionTarget}
        onOpenChange={(open) => !open && setApprovalDecisionTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {approvalDecisionTarget?.decision === 'Approved'
                ? `Setujui Permintaan ${approvalDecisionTarget.request.requestNumber}?`
                : `Tolak Permintaan ${approvalDecisionTarget?.request.requestNumber}?`}
            </DialogTitle>
            <DialogDescription>
              {approvalDecisionTarget
                ? `${approvalDecisionTarget.request.documentNumber} — ${approvalDecisionTarget.request.counterpartyName} (${formatCurrency(approvalDecisionTarget.request.documentAmountIdr, 'IDR')})`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {approvalDecisionTarget && (
            <div className="space-y-3 text-xs">
              {(approvalDecisionTarget.request.triggerReasons.length > 0 ||
                approvalDecisionTarget.request.triggerSummary) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-1 text-amber-900">
                  <div className="font-bold">Pemicu Approval:</div>
                  {approvalDecisionTarget.request.triggerSummary && (
                    <div className="font-medium">{approvalDecisionTarget.request.triggerSummary}</div>
                  )}
                  {approvalDecisionTarget.request.triggerReasons.map((r, i) => (
                    <div key={i}>• {formatApprovalTriggerReasonLabel(r)}</div>
                  ))}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="approval-decision-notes">
                  Catatan Keputusan {approvalDecisionTarget.decision === 'Rejected' ? '(Wajib diisi saat Reject)' : '(Opsional)'}
                </Label>
                <Textarea
                  id="approval-decision-notes"
                  placeholder="Tuliskan alasan atau instruksi keputusan approval..."
                  value={approvalDecisionNotes}
                  onChange={(e) => setApprovalDecisionNotes(e.target.value)}
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingApprovalDecision}
                  onClick={() => setApprovalDecisionTarget(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={
                    submittingApprovalDecision ||
                    (approvalDecisionTarget.decision === 'Rejected' && !approvalDecisionNotes.trim())
                  }
                  onClick={async () => {
                    if (!approvalDecisionTarget) return;
                    setSubmittingApprovalDecision(true);
                    try {
                      const ok = await erp.decideApprovalRequest(
                        approvalDecisionTarget.request.id,
                        approvalDecisionTarget.decision,
                        approvalDecisionNotes
                      );
                      if (ok) {
                        setApprovalDecisionTarget(null);
                        setApprovalDecisionNotes('');
                      }
                    } finally {
                      setSubmittingApprovalDecision(false);
                    }
                  }}
                  className={
                    approvalDecisionTarget.decision === 'Approved'
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-red-600 text-white hover:bg-red-700'
                  }
                >
                  {submittingApprovalDecision
                    ? 'Memproses...'
                    : approvalDecisionTarget.decision === 'Approved'
                      ? 'Ya, Approve Dokumen'
                      : 'Ya, Reject Dokumen'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* EDIT APPROVAL RULE DIALOG (DIREKTUR) */}
      <Dialog open={!!editingRule} onOpenChange={(open) => !open && setEditingRule(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Parameter Rule {editingRule?.ruleCode}</DialogTitle>
            <DialogDescription>{editingRule?.ruleName}</DialogDescription>
          </DialogHeader>
          {editingRule && (
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingRule) return;
                setSavingRule(true);
                try {
                  const ok = await erp.saveApprovalRule({
                    id: editingRule.id,
                    thresholdAmountIdr: Number(ruleThresholdInput) || 0,
                    maxDiscountPercent: Number(ruleDiscountInput) || 0,
                    requiredApproverRole: ruleApproverRole,
                    active: editingRule.active,
                    description: ruleDescriptionInput,
                  });
                  if (ok) setEditingRule(null);
                } finally {
                  setSavingRule(false);
                }
              }}
            >
              {editingRule.triggerType === 'SO_DISCOUNT_EXCEEDED' ? (
                <div className="space-y-1">
                  <Label htmlFor="rule-max-disc">Batas Diskon Maksimal (%) Sebelum Wajib Approval</Label>
                  <Input
                    id="rule-max-disc"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={ruleDiscountInput}
                    onChange={(e) => setRuleDiscountInput(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label htmlFor="rule-threshold">Ambang Nominal (IDR)</Label>
                  <Input
                    id="rule-threshold"
                    type="text"
                    inputMode="numeric"
                    value={ruleThresholdInput}
                    onChange={(e) => setRuleThresholdInput(sanitizeDigits(e.target.value) || '0')}
                    className="font-mono tabular-nums"
                  />
                  <div className="text-[11px] text-slate-500 font-mono">
                    {formatCurrency(Number(ruleThresholdInput) || 0, 'IDR')}
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="rule-approver">Role Approver Default</Label>
                <NativeSelect
                  id="rule-approver"
                  value={ruleApproverRole}
                  onChange={(e) => setRuleApproverRole(e.target.value as 'Manager' | 'Direktur')}
                >
                  <option value="Manager">Manager</option>
                  <option value="Direktur">Direktur</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-desc">Deskripsi Aturan</Label>
                <Textarea
                  id="rule-desc"
                  value={ruleDescriptionInput}
                  onChange={(e) => setRuleDescriptionInput(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditingRule(null)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={savingRule}>
                  {savingRule ? 'Menyimpan...' : 'Simpan Parameter'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
