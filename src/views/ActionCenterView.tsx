import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileCheck2,
  PackageCheck,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState } from '../components/ui/EmptyState';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  MobileBottomSheet,
  NativeSelect,
  StatusLabel,
  Textarea,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import {
  buildActionCenterItems,
  summarizeActionCenterItems,
  type ActionCenterItem,
  type ActionCenterItemKind,
  type ActionCenterUrgency,
} from '../models/actionCenterModel';
import {
  convertToIdr,
  formatApprovalTriggerReasonLabel,
  formatCompactIdr,
  formatCurrency,
  isCashBankAccount,
} from '../models/erpLogic';
import type { AccountingInvoice, ApprovalRequest } from '../models/types';

type KindFilter = 'ALL' | ActionCenterItemKind;
type UrgencyFilter = 'ALL' | ActionCenterUrgency;

export function ActionCenterView({ erp }: { erp: ErpController }) {
  const { state, currentUser, setActiveModule } = erp;
  const { lang, tr } = useI18n();
  const { openDetailDrawer, setModuleTab } = useUiPreferences();

  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Approval Decision Dialog State
  const [approvalDialog, setApprovalDialog] = useState<{
    request: ApprovalRequest;
    decision: 'Approved' | 'Rejected';
  } | null>(null);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Invoice Payment Dialog State
  const [paymentDialogInvoice, setPaymentDialogInvoice] = useState<AccountingInvoice | null>(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethodInput, setPayMethodInput] = useState('Transfer Bank Mandiri');
  const [payCashAccountId, setPayCashAccountId] = useState('');
  const [payReferenceNo, setPayReferenceNo] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  const items = useMemo(
    () => buildActionCenterItems(state, currentUser?.role),
    [state, currentUser?.role]
  );

  const summary = useMemo(() => summarizeActionCenterItems(items), [items]);
  const cashBankAccounts = useMemo(
    () => state.chartOfAccounts.filter((a) => a.active && isCashBankAccount(a)),
    [state.chartOfAccounts]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== 'ALL' && item.kind !== kindFilter) return false;
      if (urgencyFilter !== 'ALL' && item.urgency !== urgencyFilter) return false;
      if (!q) return true;
      const haystack = [
        item.documentNumber,
        item.counterpartyName,
        item.titleId,
        item.titleEn,
        item.subtitleId,
        item.subtitleEn,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, kindFilter, urgencyFilter, searchQuery]);

  const hasActiveFilters =
    kindFilter !== 'ALL' || urgencyFilter !== 'ALL' || searchQuery.trim().length > 0;
  const activeMobileFilterCount =
    (kindFilter !== 'ALL' ? 1 : 0) + (urgencyFilter !== 'ALL' ? 1 : 0);

  const resetFilters = () => {
    setKindFilter('ALL');
    setUrgencyFilter('ALL');
    setSearchQuery('');
  };

  const openDocumentDrawer = (item: ActionCenterItem) => {
    openDetailDrawer({
      entityType:
        item.documentType === 'PURCHASE_ORDER'
          ? 'purchase_order'
          : item.documentType === 'SALES_ORDER'
            ? 'sales_order'
            : 'invoice',
      id: item.documentId,
    });
  };

  const openApprovalModal = (request: ApprovalRequest, decision: 'Approved' | 'Rejected') => {
    setApprovalNotes('');
    setApprovalDialog({ request, decision });
  };

  const handleConfirmApproval = async () => {
    if (!approvalDialog) return;
    setSubmittingDecision(true);
    try {
      const ok = await erp.decideApprovalRequest(
        approvalDialog.request.id,
        approvalDialog.decision,
        approvalNotes
      );
      if (ok) {
        setApprovalDialog(null);
        setApprovalNotes('');
      }
    } finally {
      setSubmittingDecision(false);
    }
  };

  const openPaymentModal = (inv: AccountingInvoice) => {
    setPaymentDialogInvoice(inv);
    setPayAmountInput(String(Math.round(inv.balanceDue * 100) / 100));
    setPayMethodInput('Transfer Bank Mandiri');
    setPayCashAccountId(cashBankAccounts[0]?.id || '');
    setPayReferenceNo('');
    setPayNotes('');
  };

  const handleConfirmPayment = async () => {
    if (!paymentDialogInvoice) return;
    setSubmittingPayment(true);
    try {
      const ok = await erp.recordInvoicePayment(paymentDialogInvoice.id, {
        amount: Number(payAmountInput) || 0,
        paymentMethod: payMethodInput,
        cashBankAccountId: payCashAccountId || undefined,
        referenceNo: payReferenceNo,
        notes: payNotes,
      });
      if (ok) {
        setPaymentDialogInvoice(null);
      }
    } finally {
      setSubmittingPayment(false);
    }
  };

  const kindLabel = (k: ActionCenterItemKind) => {
    switch (k) {
      case 'approval':
        return tr('Approval', 'Approval');
      case 'overdue_po':
        return tr('PO Terlambat', 'Overdue PO');
      case 'overdue_invoice':
        return tr('Invoice Jatuh Tempo', 'Overdue Invoice');
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="action-center-view">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tracking-tight">
              {tr('Perlu Tindakan Saya', 'My Action Items')}
            </h2>
            {summary.total > 0 && (
              <StatusLabel
                status={tr(`${summary.total} Dokumen Tertunda`, `${summary.total} Pending Items`)}
                tone={summary.critical > 0 ? 'danger' : 'warning'}
              />
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {tr(
              `Antrean kerja lintas modul yang disesuaikan untuk peran ${currentUser?.role || 'Pengguna'}: approval, PO terlambat, dan invoice jatuh tempo.`,
              `Cross-module priority queue tailored to ${currentUser?.role || 'your role'}: pending approvals, overdue POs, and overdue invoices.`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveModule('dashboard')}
          >
            {tr('Kembali ke Beranda', 'Back to Dashboard')}
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{tr('Total Tindakan', 'Total Action Items')}</span>
              <Clock className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
            </div>
            <div
              data-testid="action-center-total-count"
              className="mt-1.5 text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums"
            >
              {summary.total}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {summary.critical} {tr('prioritas kritis', 'critical priority')}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{tr('Approval Menunggu', 'Pending Approvals')}</span>
              <FileCheck2 className="h-4 w-4 text-[#D9AA32]" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-[#8F670D] dark:text-[#D9AA32] font-mono tabular-nums">
              {summary.approvals}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Otorisasi PO & SO', 'PO & SO authorization')}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{tr('PO Terlambat', 'Overdue POs')}</span>
              <PackageCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
              {summary.overduePos}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Melewati target ETA', 'Past expected ETA')}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{tr('Invoice Jatuh Tempo', 'Overdue Invoices')}</span>
              <CreditCard className="h-4 w-4 text-red-600 dark:text-red-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-red-700 dark:text-red-400 font-mono tabular-nums">
              {summary.overdueInvoices}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
              {tr('Eksposur', 'Exposure')}: {formatCompactIdr(summary.totalExposureIdr, lang)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter Bar + Action Queue */}
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <CardTitle className="text-base">
              {tr(`Antrean Prioritas (${filteredItems.length})`, `Priority Queue (${filteredItems.length})`)}
            </CardTitle>

            {/* Desktop Type & Urgency Filters */}
            <div className="hidden md:flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label={tr('Filter kategori tindakan', 'Action category filter')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5"
              >
                {(
                  [
                    { id: 'ALL' as KindFilter, label: tr('Semua', 'All'), count: summary.total },
                    { id: 'approval' as KindFilter, label: tr('Approval', 'Approvals'), count: summary.approvals },
                    { id: 'overdue_po' as KindFilter, label: tr('PO Terlambat', 'Overdue PO'), count: summary.overduePos },
                    { id: 'overdue_invoice' as KindFilter, label: tr('Invoice Jatuh Tempo', 'Overdue Invoice'), count: summary.overdueInvoices },
                  ]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setKindFilter(tab.id)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                      kindFilter === tab.id
                        ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                    )}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <NativeSelect
                aria-label={tr('Filter tingkat urgensi', 'Filter by urgency')}
                value={urgencyFilter}
                onChange={(e) => setUrgencyFilter(e.target.value as UrgencyFilter)}
                className="w-40 min-h-[34px] text-xs"
              >
                <option value="ALL">{tr('Semua Urgensi', 'All Urgency')}</option>
                <option value="critical">{tr('Kritis Saja', 'Critical Only')}</option>
                <option value="warning">{tr('Peringatan', 'Warning')}</option>
              </NativeSelect>
            </div>
          </div>

          {/* Search + Mobile Filter Trigger */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                aria-label={tr('Cari nomor dokumen atau mitra', 'Search document number or partner')}
                placeholder={tr(
                  'Cari nomor dokumen, nama supplier/customer, atau alasan...',
                  'Search document number, supplier/customer, or note...'
                )}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 min-h-[40px]"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="action-center-mobile-filter-btn"
              onClick={() => setMobileFilterOpen(true)}
              className="md:hidden shrink-0"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {tr('Filter', 'Filter')}
              {activeMobileFilterCount > 0 && (
                <span className="ml-0.5 rounded-full bg-[#1B5E99] text-white px-1.5 py-0.5 text-[10px] font-bold">
                  {activeMobileFilterCount}
                </span>
              )}
            </Button>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="hidden md:inline-flex shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {tr('Reset', 'Reset')}
              </Button>
            )}
          </div>

          {/* Mobile Active Filter Chips below Search */}
          {activeMobileFilterCount > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 md:hidden">
              {kindFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setKindFilter('ALL')}
                  className="inline-flex items-center gap-1 rounded-full bg-[#EBF3FA] dark:bg-sky-950/60 border border-[#BFD9EF] dark:border-sky-800/70 px-2.5 py-1 text-[11px] font-semibold text-[#154C7E] dark:text-sky-300"
                >
                  <span>{kindLabel(kindFilter)}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
              {urgencyFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setUrgencyFilter('ALL')}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                >
                  <span>{urgencyFilter === 'critical' ? tr('Kritis', 'Critical') : tr('Peringatan', 'Warning')}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 underline px-1"
              >
                {tr('Reset Semua', 'Clear All')}
              </button>
            </div>
          )}
        </CardHeader>

        <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800">
          {filteredItems.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" />}
                title={
                  hasActiveFilters
                    ? tr('Tidak Ada Tindakan Sesuai Filter', 'No Matching Action Items')
                    : tr('Semua Tugas Anda Terkendali', 'All Caught Up')
                }
                description={
                  hasActiveFilters
                    ? tr(
                        'Ubah kata kunci pencarian atau filter kategori untuk melihat antrean tindakan lainnya.',
                        'Adjust your search or category filter to view other action items.'
                      )
                    : tr(
                        'Saat ini tidak ada permintaan approval, PO terlambat, atau invoice jatuh tempo untuk peran Anda.',
                        'There are currently no pending approvals, overdue POs, or overdue invoices assigned to your role.'
                      )
                }
                primaryAction={
                  hasActiveFilters
                    ? {
                        label: tr('Reset Filter', 'Reset Filters'),
                        onClick: resetFilters,
                      }
                    : {
                        label: tr('Kembali ke Beranda', 'Return to Dashboard'),
                        onClick: () => setActiveModule('dashboard'),
                      }
                }
              />
            </div>
          ) : (
            filteredItems.map((item) => {
              const isCritical = item.urgency === 'critical';
              return (
                <div
                  key={item.id}
                  data-testid={`action-item-${item.id}`}
                  className={cn(
                    'p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-white/5',
                    isCritical && 'border-l-4 border-l-red-600 dark:border-l-red-500'
                  )}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusLabel
                        status={kindLabel(item.kind)}
                        tone={
                          item.kind === 'approval'
                            ? 'info'
                            : item.kind === 'overdue_po'
                              ? 'warning'
                              : 'danger'
                        }
                      />
                      <StatusLabel
                        status={
                          isCritical
                            ? tr('Prioritas Kritis', 'Critical')
                            : tr('Perlu Tindak Lanjut', 'Action Needed')
                        }
                        tone={isCritical ? 'danger' : 'warning'}
                      />
                      <button
                        type="button"
                        onClick={() => openDocumentDrawer(item)}
                        className="inline-flex items-center gap-1 font-mono text-xs sm:text-sm font-bold text-[#0B1B3A] dark:text-slate-100 hover:text-[#1B5E99] dark:hover:text-[#D9AA32] hover:underline cursor-pointer"
                      >
                        <span>{item.documentNumber}</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                      {item.requiredApproverRole && (
                        <StatusLabel
                          status={`${tr('Otoritas', 'Authority')}: ${item.requiredApproverRole}`}
                          tone={item.requiredApproverRole === 'Direktur' ? 'danger' : 'neutral'}
                        />
                      )}
                    </div>

                    <div className="text-xs sm:text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {lang === 'en' ? item.titleEn : item.titleId}
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span>
                        {tr('Mitra', 'Partner')}:{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {item.counterpartyName}
                        </strong>
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span>
                        {tr('Nominal', 'Amount')}:{' '}
                        <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                          {formatCurrency(item.amountIdr, 'IDR')}
                        </strong>
                        {item.currency !== 'IDR' && (
                          <span className="ml-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            ({formatCurrency(item.originalAmount, item.currency)})
                          </span>
                        )}
                      </span>
                      {item.daysOverdue > 0 && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                            {item.daysOverdue} {tr('hari', 'days')}
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'en' ? item.subtitleEn : item.subtitleId}
                    </p>

                    {item.approvalRequest && item.approvalRequest.triggerReasons.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {item.approvalRequest.triggerReasons.map((reason, idx) => (
                          <span
                            key={`${item.id}_reason_${idx}`}
                            className="inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-300"
                          >
                            <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>{formatApprovalTriggerReasonLabel(reason)}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openDocumentDrawer(item)}
                    >
                      {tr('Detail', 'Details')}
                    </Button>

                    {item.kind === 'approval' && item.canApproveReject && item.approvalRequest && (
                      <>
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          onClick={() => openApprovalModal(item.approvalRequest!, 'Approved')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {tr('Setujui', 'Approve')}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openApprovalModal(item.approvalRequest!, 'Rejected')}
                          className="border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {tr('Tolak', 'Reject')}
                        </Button>
                      </>
                    )}

                    {item.kind === 'approval' && !item.canApproveReject && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => setActiveModule('purchasing')}
                      >
                        {tr('Buka PO', 'Open PO')}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    )}

                    {item.kind === 'overdue_po' && (
                      <>
                        {item.canReceivePo && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => {
                              setModuleTab('inventory', 'gr');
                              setActiveModule('inventory');
                            }}
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            {tr('Terima Barang', 'Receive Goods')}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant={item.canReceivePo ? 'outline' : 'accent'}
                          size="sm"
                          onClick={() => setActiveModule('purchasing')}
                        >
                          {tr('Buka PO', 'Open PO')}
                        </Button>
                      </>
                    )}

                    {item.kind === 'overdue_invoice' && (
                      <>
                        {item.canRecordPayment && item.invoice && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => openPaymentModal(item.invoice!)}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            {tr('Catat Pembayaran', 'Record Payment')}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant={item.canRecordPayment ? 'outline' : 'accent'}
                          size="sm"
                          onClick={() => {
                            setModuleTab('accounting', 'invoices');
                            setActiveModule('accounting');
                          }}
                        >
                          {tr('Buka AP/AR', 'Open AP/AR')}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Mobile Filter Bottom Sheet */}
      <MobileBottomSheet
        open={mobileFilterOpen}
        onOpenChange={setMobileFilterOpen}
        title={tr('Filter Tindakan', 'Filter Action Items')}
        description={tr(
          'Saring daftar tindakan menurut kategori dokumen dan tingkat prioritas.',
          'Narrow action items by document category and urgency.'
        )}
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetFilters();
                setMobileFilterOpen(false);
              }}
            >
              {tr('Reset Filter', 'Reset Filters')}
            </Button>
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => setMobileFilterOpen(false)}
            >
              {tr('Terapkan Filter', 'Apply Filters')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ac-mobile-kind">{tr('Kategori Tindakan', 'Action Category')}</Label>
            <NativeSelect
              id="ac-mobile-kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as KindFilter)}
            >
              <option value="ALL">
                {tr(`Semua Kategori (${summary.total})`, `All Categories (${summary.total})`)}
              </option>
              <option value="approval">
                {tr(`Approval (${summary.approvals})`, `Approvals (${summary.approvals})`)}
              </option>
              <option value="overdue_po">
                {tr(`PO Terlambat (${summary.overduePos})`, `Overdue POs (${summary.overduePos})`)}
              </option>
              <option value="overdue_invoice">
                {tr(`Invoice Jatuh Tempo (${summary.overdueInvoices})`, `Overdue Invoices (${summary.overdueInvoices})`)}
              </option>
            </NativeSelect>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ac-mobile-urgency">{tr('Tingkat Prioritas', 'Urgency Level')}</Label>
            <NativeSelect
              id="ac-mobile-urgency"
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as UrgencyFilter)}
            >
              <option value="ALL">{tr('Semua Urgensi', 'All Urgency Levels')}</option>
              <option value="critical">{tr('Prioritas Kritis', 'Critical Priority')}</option>
              <option value="warning">{tr('Peringatan', 'Warning')}</option>
            </NativeSelect>
          </div>
        </div>
      </MobileBottomSheet>

      {/* Approval Decision Dialog */}
      <Dialog
        open={Boolean(approvalDialog)}
        onOpenChange={(open) => {
          if (!open && !submittingDecision) setApprovalDialog(null);
        }}
      >
        <DialogContent structured size="sm">
          <DialogHeader structured>
            <DialogTitle className="flex items-center gap-2">
              {approvalDialog?.decision === 'Approved' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-red-600 dark:text-red-400" />
              )}
              <span>
                {approvalDialog?.decision === 'Approved'
                  ? tr('Setujui Permintaan Approval', 'Approve Request')
                  : tr('Tolak Permintaan Approval', 'Reject Request')}
              </span>
            </DialogTitle>
            <DialogDescription>
              {approvalDialog
                ? `${approvalDialog.request.requestNumber} · ${approvalDialog.request.documentNumber} (${approvalDialog.request.counterpartyName})`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {approvalDialog && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3 text-xs space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">{tr('Nilai Dokumen', 'Document Amount')}</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(approvalDialog.request.documentAmountIdr, 'IDR')}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">{tr('Pemohon', 'Requested By')}</span>
                  <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {approvalDialog.request.requestedByName} ({approvalDialog.request.requestedByRole})
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="ac-approval-notes">
                {tr('Catatan Keputusan (Opsional)', 'Decision Notes (Optional)')}
              </Label>
              <Textarea
                id="ac-approval-notes"
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder={tr(
                  'Tuliskan alasan persetujuan/penolakan untuk jejak audit...',
                  'Enter approval or rejection notes for the audit trail...'
                )}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingDecision}
              onClick={() => setApprovalDialog(null)}
            >
              {tr('Batal', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant={approvalDialog?.decision === 'Approved' ? 'accent' : 'destructive'}
              disabled={submittingDecision}
              onClick={() => void handleConfirmApproval()}
            >
              {submittingDecision
                ? tr('Memproses...', 'Processing...')
                : approvalDialog?.decision === 'Approved'
                  ? tr('Konfirmasi Setujui', 'Confirm Approval')
                  : tr('Konfirmasi Tolak', 'Confirm Rejection')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invoice Payment Dialog */}
      <Dialog
        open={Boolean(paymentDialogInvoice)}
        onOpenChange={(open) => {
          if (!open && !submittingPayment) setPaymentDialogInvoice(null);
        }}
      >
        <DialogContent structured size="md">
          <DialogHeader structured>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#1B5E99] dark:text-[#D9AA32]" />
              <span>{tr('Catat Pembayaran Invoice', 'Record Invoice Payment')}</span>
            </DialogTitle>
            <DialogDescription>
              {paymentDialogInvoice
                ? `${paymentDialogInvoice.invoiceNumber} (${paymentDialogInvoice.ledgerType}) · ${paymentDialogInvoice.counterpartyName}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {paymentDialogInvoice && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3 text-xs flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tr('Sisa Tagihan Terhutang', 'Remaining Balance Due')}
                </span>
                <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                  {formatCurrency(paymentDialogInvoice.balanceDue, paymentDialogInvoice.currency)}
                  {paymentDialogInvoice.currency !== 'IDR' &&
                    ` (${formatCurrency(
                      convertToIdr(
                        paymentDialogInvoice.balanceDue,
                        paymentDialogInvoice.currency,
                        paymentDialogInvoice.exchangeRate || state.settings.defaultExchangeRateUsdIdr
                      ),
                      'IDR'
                    )})`}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ac-pay-amount">
                  {tr(
                    `Nominal Bayar (${paymentDialogInvoice?.currency || 'IDR'})`,
                    `Payment Amount (${paymentDialogInvoice?.currency || 'IDR'})`
                  )}
                </Label>
                <Input
                  id="ac-pay-amount"
                  type="number"
                  min={0}
                  step="any"
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ac-pay-method">{tr('Metode Pembayaran', 'Payment Method')}</Label>
                <NativeSelect
                  id="ac-pay-method"
                  value={payMethodInput}
                  onChange={(e) => setPayMethodInput(e.target.value)}
                >
                  <option value="Transfer Bank Mandiri">Transfer Bank Mandiri</option>
                  <option value="Transfer Bank BCA">Transfer Bank BCA</option>
                  <option value="Kas Tunai">Kas Tunai</option>
                  <option value="Giro / Cek">Giro / Cek</option>
                </NativeSelect>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {cashBankAccounts.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="ac-pay-coa">{tr('Akun Kas / Bank', 'Cash / Bank Account')}</Label>
                  <NativeSelect
                    id="ac-pay-coa"
                    value={payCashAccountId}
                    onChange={(e) => setPayCashAccountId(e.target.value)}
                  >
                    {cashBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="ac-pay-ref">{tr('No. Referensi / Bukti Transfer', 'Reference / Slip No.')}</Label>
                <Input
                  id="ac-pay-ref"
                  value={payReferenceNo}
                  onChange={(e) => setPayReferenceNo(e.target.value)}
                  placeholder="TRF-2026-..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ac-pay-notes">{tr('Catatan Pembayaran', 'Payment Notes')}</Label>
              <Textarea
                id="ac-pay-notes"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder={tr('Keterangan pelunasan atau termin...', 'Settlement notes...')}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingPayment}
              onClick={() => setPaymentDialogInvoice(null)}
            >
              {tr('Batal', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="accent"
              disabled={submittingPayment}
              onClick={() => void handleConfirmPayment()}
            >
              {submittingPayment
                ? tr('Menyimpan...', 'Recording...')
                : tr('Simpan Pembayaran', 'Record Payment')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
