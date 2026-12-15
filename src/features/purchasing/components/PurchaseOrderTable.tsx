import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  GitCompare,
  PackageCheck,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { EmptyState } from '../../../components/ui/EmptyState';
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  MobileBottomSheet,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { useServerPaginatedCollection } from '../../../hooks/useServerPaginatedCollection';
import { useI18n } from '../../../lib/i18n';
import type { GlobalSearchEntityType, TablePeriodPreset } from '../../../models/erpUpgrades';
import {
  computeThreeWayMatchStatus,
  convertToIdr,
  formatCurrency,
  requiresDirectorApproval,
} from '../../../models/erpLogic';
import {
  buildPurchaseOrderPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  AccountingInvoice,
  CompanySettings,
  JournalEntry,
  PurchaseOrder,
  Supplier,
  Warehouse,
} from '../../../models/types';
import { exportPurchaseOrderCsv, exportPurchaseOrderPdf } from '../../../services/exportService';
import { getMatchTone, getPoStatusTone } from './purchasingShared';

const PO_STATUS_FILTER_OPTIONS = [
  { value: 'ALL', labelId: 'Semua Status PO', labelEn: 'All PO Statuses' },
  { value: 'Draft', labelId: 'Draft', labelEn: 'Draft' },
  {
    value: 'Submitted',
    labelId: 'Submitted (Menunggu Approval)',
    labelEn: 'Submitted (Pending Approval)',
  },
  {
    value: 'Approved by Manager',
    labelId: 'Approved by Manager',
    labelEn: 'Approved by Manager',
  },
  { value: 'Ordered', labelId: 'Ordered (Dipesan)', labelEn: 'Ordered' },
  {
    value: 'Partially Received',
    labelId: 'Partially Received (Parsial)',
    labelEn: 'Partially Received',
  },
  {
    value: 'Fully Received',
    labelId: 'Fully Received (Diterima Penuh)',
    labelEn: 'Fully Received',
  },
  { value: 'Closed', labelId: 'Closed (Selesai)', labelEn: 'Closed' },
];

const PERIOD_LABELS: Record<TablePeriodPreset, { id: string; en: string }> = {
  all: { id: 'Semua', en: 'All' },
  month: { id: 'Bulan Ini', en: 'This Month' },
  '30d': { id: '30 Hari', en: '30 Days' },
  '90d': { id: '90 Hari', en: '90 Days' },
};

export interface PurchaseOrderTableProps {
  purchaseOrders: PurchaseOrder[];
  invoices: AccountingInvoice[];
  journalEntries: JournalEntry[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  settings: CompanySettings;
  rate: number;
  managerLimitIdr: number;
  poSearch?: string;
  onPoSearchChange?: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
  periodPreset: TablePeriodPreset;
  onPeriodPresetChange: (period: TablePeriodPreset) => void;
  filteredPos: PurchaseOrder[];
  pagedPos: ReturnType<typeof useServerPaginatedCollection<PurchaseOrder>>;
  poSelection: ReturnType<typeof useBulkSelection>;
  selectedSubmittedPoIds: string[];
  canCreate: boolean;
  canApprove: boolean;
  canReceive: boolean;
  canDelete: boolean;
  onPoPageChange: (page: number) => void;
  onPoPageSizeChange: (size: number) => void;
  onSyncMissingPoApInvoices: () => Promise<unknown>;
  onExportSelectedPos: () => void;
  onBulkApprovePurchaseOrders: (ids: string[]) => Promise<unknown>;
  onBulkDeletePurchaseOrders: (ids: string[]) => Promise<unknown>;
  onOpenPoDetail: (po: PurchaseOrder, openGr?: boolean) => void;
  onOpenDetailDrawer: (target: { entityType: GlobalSearchEntityType; id: string }) => void;
  onCloneDraft: (kind: 'po', id: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onRequestDeletePo: (po: PurchaseOrder) => void;
  hasActiveFilter?: boolean;
  onCreatePo?: () => void;
  onResetFilter?: () => void;
}

export function PurchaseOrderTable({
  purchaseOrders,
  invoices,
  journalEntries,
  suppliers,
  warehouses,
  settings,
  rate,
  managerLimitIdr,
  poSearch = '',
  onPoSearchChange,
  statusFilter,
  onStatusFilterChange,
  periodPreset,
  onPeriodPresetChange,
  filteredPos,
  pagedPos,
  poSelection,
  selectedSubmittedPoIds,
  canCreate,
  canApprove,
  canReceive,
  canDelete,
  onPoPageChange,
  onPoPageSizeChange,
  onSyncMissingPoApInvoices,
  onExportSelectedPos,
  onBulkApprovePurchaseOrders,
  onBulkDeletePurchaseOrders,
  onOpenPoDetail,
  onOpenDetailDrawer,
  onCloneDraft,
  onOpenPrintPreview,
  onRequestDeletePo,
  hasActiveFilter,
  onCreatePo,
  onResetFilter,
}: PurchaseOrderTableProps) {
  const { tr } = useI18n();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const isFiltered =
    hasActiveFilter ??
    (statusFilter !== 'ALL' || periodPreset !== 'all' || Boolean(poSearch.trim()));

  const handleResetFilters = () => {
    if (onResetFilter) {
      onResetFilter();
      return;
    }
    onPoSearchChange?.('');
    onStatusFilterChange('ALL');
    onPeriodPresetChange('all');
  };

  const activeFilterChips: Array<{ id: string; label: string; onRemove: () => void }> = [];
  if (statusFilter !== 'ALL') {
    const matchedOpt = PO_STATUS_FILTER_OPTIONS.find((o) => o.value === statusFilter);
    activeFilterChips.push({
      id: 'status',
      label: `${tr('Status', 'Status')}: ${matchedOpt ? tr(matchedOpt.labelId, matchedOpt.labelEn) : statusFilter}`,
      onRemove: () => onStatusFilterChange('ALL'),
    });
  }
  if (periodPreset !== 'all') {
    activeFilterChips.push({
      id: 'period',
      label: `${tr('Periode', 'Period')}: ${tr(PERIOD_LABELS[periodPreset].id, PERIOD_LABELS[periodPreset].en)}`,
      onRemove: () => onPeriodPresetChange('all'),
    });
  }

  const poEmptyState = (
    <EmptyState
      icon={<ClipboardList className="h-6 w-6" />}
      title={
        isFiltered
          ? tr('Tidak Ada Purchase Order pada Filter Ini', 'No Purchase Orders Match This Filter')
          : tr('Belum Ada Data Purchase Order', 'No Purchase Orders Yet')
      }
      description={
        isFiltered
          ? tr(
              'Tidak ada Purchase Order yang sesuai dengan status atau rentang periode yang dipilih. Reset filter untuk menampilkan semua PO.',
              'No Purchase Orders match the selected status or period filter. Reset filters to view all purchase orders.'
            )
          : tr(
              'Buat Purchase Order baru ke supplier untuk memulai pengadaan barang, approval bertingkat, penerimaan gudang, dan 3-Way Matching.',
              'Create a new Purchase Order to a supplier to start procurement, tiered approval, goods receipt, and 3-Way Matching.'
            )
      }
      primaryAction={
        isFiltered
          ? {
              label: tr('Reset Filter', 'Reset Filters'),
              onClick: handleResetFilters,
              icon: <RotateCcw className="h-3.5 w-3.5" />,
              variant: 'outline',
            }
          : canCreate && onCreatePo
            ? {
                label: tr('Buat Purchase Order', 'Create Purchase Order'),
                onClick: onCreatePo,
                icon: <Plus className="h-4 w-4" />,
              }
            : undefined
      }
      secondaryAction={
        isFiltered && canCreate && onCreatePo
          ? {
              label: tr('Buat Purchase Order', 'Create Purchase Order'),
              onClick: onCreatePo,
              icon: <Plus className="h-4 w-4" />,
              variant: 'accent',
            }
          : undefined
      }
      className="border-0 bg-transparent py-8"
    />
  );

  const poSyncStats = useMemo(() => {
    const relevantPos = purchaseOrders.filter((p) =>
      ['Partially Received', 'Fully Received', 'Closed'].includes(p.status)
    );
    let syncedCount = 0;
    const unsyncedPos: PurchaseOrder[] = [];
    const activeJournals = journalEntries.filter((j) => j.status !== 'Void');

    relevantPos.forEach((po) => {
      const linkedAp = invoices.find(
        (inv) => inv.referenceOrderId === po.id && inv.ledgerType === 'AP'
      );
      const hasJournal =
        !!linkedAp &&
        activeJournals.some(
          (j) =>
            j.referenceId === linkedAp.id ||
            (linkedAp.invoiceNumber && j.referenceNumber === linkedAp.invoiceNumber)
        );
      const hasUnfulfilledClosed =
        (po.status === 'Fully Received' || po.status === 'Closed') &&
        po.items.some((it) => Number(it.fulfilledQty || 0) < Number(it.qty || 0));
      if (linkedAp && hasJournal && !hasUnfulfilledClosed) {
        syncedCount += 1;
      } else {
        unsyncedPos.push(po);
      }
    });

    return {
      totalRelevant: relevantPos.length,
      syncedCount,
      unsyncedPos,
    };
  }, [invoices, journalEntries, purchaseOrders]);

  return (
    <>
      <Card className="border border-slate-200 dark:border-slate-700/80 bg-gradient-to-r from-slate-50 via-white to-blue-50/30 dark:from-[#0D1B35] dark:via-[#0D1B35] dark:to-[#10213F]">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl ${
                  poSyncStats.unsyncedPos.length > 0
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                }`}
              >
                {poSyncStats.unsyncedPos.length > 0 ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100 flex flex-wrap items-center gap-2">
                  <span>Status Sinkronisasi PO-to-GL (Buku Besar AP)</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                      poSyncStats.unsyncedPos.length > 0
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                    }`}
                  >
                    {poSyncStats.unsyncedPos.length > 0
                      ? `${poSyncStats.unsyncedPos.length} Pending Sync`
                      : '100% Sync OK'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Memantau otomatis keterkaitan Purchase Order (Received/Closed) terhadap Faktur
                  AP dan Entri Jurnal Hutang Usaha di Buku Besar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {poSyncStats.unsyncedPos.length > 0 && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={async () => {
                    await onSyncMissingPoApInvoices();
                  }}
                  className="bg-[#154C7E] hover:bg-[#0B1B3A] text-white text-xs"
                >
                  <GitCompare className="h-3.5 w-3.5 mr-1" />
                  Sinkronkan {poSyncStats.unsyncedPos.length} PO ke GL
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="rounded-lg bg-white dark:bg-[#10213F] p-2.5 border border-slate-200/70 dark:border-slate-700/80 shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                PO Relevan (Recv/Closed)
              </div>
              <div className="text-base font-bold font-mono text-[#0B1B3A] dark:text-slate-100 mt-0.5">
                {poSyncStats.totalRelevant}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#10213F] p-2.5 border border-slate-200/70 dark:border-slate-700/80 shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                Tersinkron (GL / AP)
              </div>
              <div className="text-base font-bold font-mono text-emerald-600 dark:text-emerald-300 mt-0.5">
                {poSyncStats.syncedCount}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#10213F] p-2.5 border border-slate-200/70 dark:border-slate-700/80 shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                Belum Berjurnal AP
              </div>
              <div
                className={`text-base font-bold font-mono mt-0.5 ${
                  poSyncStats.unsyncedPos.length > 0
                    ? 'text-amber-600 dark:text-amber-300'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {poSyncStats.unsyncedPos.length}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#10213F] p-2.5 border border-slate-200/70 dark:border-slate-700/80 shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                Rasio Kepatuhan GL
              </div>
              <div className="text-base font-bold font-mono text-[#154C7E] dark:text-sky-300 mt-0.5">
                {poSyncStats.totalRelevant > 0
                  ? `${Math.round((poSyncStats.syncedCount / poSyncStats.totalRelevant) * 100)}%`
                  : '100%'}
              </div>
            </div>
          </div>

          {poSyncStats.unsyncedPos.length > 0 && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700/70 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5 text-amber-950 dark:text-amber-100">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Perhatian: Ditemukan {poSyncStats.unsyncedPos.length} Purchase Order tanpa Entri
                  AP / Hutang Usaha
                </span>
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-1.5">
                <span>Nomor PO tertinggal:</span>
                {poSyncStats.unsyncedPos.map((p) => (
                  <span
                    key={p.id}
                    className="font-mono bg-amber-100 dark:bg-amber-900/70 text-amber-900 dark:text-amber-100 px-1.5 py-0.5 rounded text-[10px] font-bold"
                  >
                    {p.poNumber} ({formatCurrency(p.totalAmount, p.currency)})
                  </span>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div
        data-testid="po-table-toolbar"
        className="bg-white dark:bg-[#0D1B35] border border-slate-200 dark:border-slate-700/80 rounded-xl p-3 sm:p-4 space-y-2.5"
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            <div className="flex items-center gap-2 w-full sm:w-auto flex-1 md:flex-initial">
              {onPoSearchChange && (
                <div className="relative flex-1 sm:w-60 xl:w-64">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    aria-label={tr(
                      'Cari Purchase Order (No. PO, supplier, gudang)',
                      'Search Purchase Orders (PO No., supplier, warehouse)'
                    )}
                    placeholder={tr(
                      'Cari No. PO, supplier, gudang...',
                      'Search PO No., supplier, warehouse...'
                    )}
                    value={poSearch}
                    onChange={(e) => onPoSearchChange(e.target.value)}
                    className="pl-9 pr-8 h-10 md:h-9 min-h-[40px] md:min-h-[36px]"
                  />
                  {poSearch.trim() !== '' && (
                    <button
                      type="button"
                      aria-label={tr('Hapus pencarian Purchase Order', 'Clear Purchase Order search')}
                      onClick={() => onPoSearchChange('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Mobile Single Filter Button */}
              <Button
                type="button"
                variant={activeFilterChips.length > 0 ? 'accent' : 'outline'}
                size="sm"
                data-testid="po-mobile-filter-btn"
                onClick={() => setFilterSheetOpen(true)}
                className="md:hidden min-h-[40px] px-3 shrink-0"
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>{tr('Filter', 'Filters')}</span>
                {activeFilterChips.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#D9AA32] text-[#0B1B3A] text-[10px] font-bold font-mono tabular-nums">
                    {activeFilterChips.length}
                  </span>
                )}
              </Button>
            </div>

            <div className="hidden md:block w-44 xl:w-48">
              <NativeSelect
                aria-label={tr('Filter status Purchase Order', 'Filter Purchase Order status')}
                value={statusFilter}
                onChange={(e) => onStatusFilterChange(e.target.value)}
                className="h-9 min-h-[36px] md:min-h-[36px] text-xs font-medium bg-[#F8FAFC] dark:bg-[#10213F]"
              >
                {PO_STATUS_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {tr(opt.labelId, opt.labelEn)}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="hidden md:flex">
              <PeriodFilterChips value={periodPreset} onChange={onPeriodPresetChange} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <DensityToggleButton />
            {canCreate && onCreatePo && (
              <Button type="button" variant="accent" size="sm" onClick={onCreatePo}>
                <Plus className="h-4 w-4" />
                {tr('Buat Purchase Order', 'Create Purchase Order')}
              </Button>
            )}
          </div>
        </div>

        {/* Active Filter Chips directly below search bar */}
        {activeFilterChips.length > 0 && (
          <div data-testid="po-active-filter-chips" className="flex flex-wrap items-center gap-1.5">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#BFD9EF] dark:border-sky-700/80 bg-[#EBF3FA] dark:bg-sky-950/60 px-2.5 py-1 text-[11px] font-medium text-[#0B1B3A] dark:text-sky-100 hover:bg-[#dcebf7] dark:hover:bg-sky-900/70 transition-colors cursor-pointer"
              >
                <span>{chip.label}</span>
                <X className="h-3 w-3 text-[#1B5E99] dark:text-sky-300" aria-hidden="true" />
              </button>
            ))}
            {activeFilterChips.length > 1 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[11px] font-semibold text-[#1B5E99] dark:text-[#D9AA32] hover:underline px-1.5 py-1 cursor-pointer"
              >
                {tr('Reset semua', 'Reset all')}
              </button>
            )}
          </div>
        )}
      </div>

      <MobileBottomSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        title={tr('Filter Purchase Order', 'Purchase Order Filters')}
        description={tr(
          'Saring daftar Purchase Order berdasarkan status persetujuan dan periode.',
          'Filter Purchase Orders by approval status and date range.'
        )}
        footer={
          <div className="grid grid-cols-2 gap-2 w-full">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                handleResetFilters();
                setFilterSheetOpen(false);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {tr('Reset Filter', 'Reset Filters')}
            </Button>
            <Button type="button" variant="accent" onClick={() => setFilterSheetOpen(false)}>
              {tr('Terapkan', 'Apply')} ({filteredPos.length})
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="m-po-status">{tr('Status Purchase Order', 'Purchase Order Status')}</Label>
            <NativeSelect
              id="m-po-status"
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
            >
              {PO_STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {tr(opt.labelId, opt.labelEn)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label>{tr('Periode Transaksi', 'Transaction Period')}</Label>
            <PeriodFilterChips value={periodPreset} onChange={onPeriodPresetChange} />
          </div>
        </div>
      </MobileBottomSheet>

      {filteredPos.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={poSelection.allVisibleSelected}
              indeterminate={poSelection.someVisibleSelected}
              onChange={poSelection.toggleAllVisible}
              ariaLabel="Pilih semua Purchase Order"
            />
            <span>{tr('Pilih Semua', 'Select All')} ({filteredPos.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={poSelection.selectedCount}
        itemLabel="Purchase Order"
        onClear={poSelection.clearSelection}
        actions={[
          {
            id: 'export-po-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedPos,
          },
          ...(canApprove && selectedSubmittedPoIds.length > 0
            ? [
                {
                  id: 'approve-po-bulk',
                  label: `Setujui PO (${selectedSubmittedPoIds.length})`,
                  icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                  variant: 'accent' as const,
                  onClick: async () => {
                    await onBulkApprovePurchaseOrders(selectedSubmittedPoIds);
                    poSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDelete
            ? [
                {
                  id: 'delete-po-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${poSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeletePurchaseOrders(Array.from(poSelection.selectedIds));
                    poSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile PO Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedPos.items.length === 0 ? (
          <Card>
            <CardContent className="p-2">{poEmptyState}</CardContent>
          </Card>
        ) : (
          pagedPos.items.map((po) => {
            const match = computeThreeWayMatchStatus(po, invoices, rate);
            const poIdr = convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate);
            const tier =
              po.approvalTierRequired ||
              (requiresDirectorApproval(poIdr, managerLimitIdr) ? 'Direktur' : 'Manager');
            const canRecvPo =
              canReceive &&
              ['Approved by Manager', 'Ordered', 'Partially Received'].includes(po.status);
            return (
              <Card
                key={`m_po_${po.id}`}
                className={
                  poSelection.isSelected(po.id)
                    ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-sky-950/30'
                    : ''
                }
              >
                <CardContent className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <SelectCheckbox
                        checked={poSelection.isSelected(po.id)}
                        onChange={() => poSelection.toggleOne(po.id)}
                        ariaLabel={`Pilih PO ${po.poNumber}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                          {po.poNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {po.items.length} item · Target {po.expectedDate || '-'} · Tier {tier}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusLabel status={po.status} tone={getPoStatusTone(po.status)} />
                      <StatusLabel status={`3W: ${match.status}`} tone={getMatchTone(match.status)} />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {po.supplierName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tr('Gudang', 'Warehouse')}: {po.warehouseName}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-[#0D1A33] px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Total PO</span>
                    <span className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                      {formatCurrency(po.totalAmount, po.currency)}
                    </span>
                  </div>

                  <div className={canRecvPo ? 'grid grid-cols-2 gap-2 pt-1' : 'pt-1'}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={canRecvPo ? '' : 'w-full'}
                      onClick={() => onOpenPoDetail(po, false)}
                    >
                      Detail PO
                    </Button>
                    {canRecvPo && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => onOpenPoDetail(po, true)}
                      >
                        <PackageCheck className="h-3.5 w-3.5" />
                        Terima Barang
                      </Button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur dokumen PO ${po.poNumber}`}
                        onClick={() =>
                          onOpenDetailDrawer({ entityType: 'purchase_order', id: po.id })
                        }
                      >
                        Alur
                      </Button>
                      {canCreate && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat PO ${po.poNumber}`}
                          onClick={() => onCloneDraft('po', po.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Cetak Preview PO ${po.poNumber}`}
                        onClick={() => {
                          const sup = suppliers.find((s) => s.id === po.supplierId);
                          const wh = warehouses.find((w) => w.id === po.warehouseId);
                          onOpenPrintPreview(
                            buildPurchaseOrderPrintDoc(po, settings, sup, wh),
                            () => exportPurchaseOrderPdf(po, settings, sup, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-200" />
                        Cetak
                      </Button>
                    </div>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus PO ${po.poNumber}`}
                        onClick={() => onRequestDeletePo(po)}
                        className="text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedPos.totalItems}
          currentPage={pagedPos.currentPage}
          totalPages={pagedPos.totalPages}
          pageSize={pagedPos.pageSize}
          startIndex={pagedPos.startIndex}
          endIndex={pagedPos.endIndex}
          onPageChange={onPoPageChange}
          onPageSizeChange={onPoPageSizeChange}
        />
      </div>

      {/* Desktop PO Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={poSelection.allVisibleSelected}
                    indeterminate={poSelection.someVisibleSelected}
                    onChange={poSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Purchase Order"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Nomor PO</th>
                <th className="py-3 px-3 font-semibold">Supplier</th>
                <th className="py-3 px-3 font-semibold">Gudang Tujuan</th>
                <th className="py-3 px-3 font-semibold">Target Kirim</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold">3-Way Match</th>
                <th className="py-3 px-3 font-semibold">Status &amp; Tier</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pagedPos.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-4">
                    {poEmptyState}
                  </td>
                </tr>
              ) : (
                pagedPos.items.map((po) => {
                  const match = computeThreeWayMatchStatus(po, invoices, rate);
                  const poIdr = convertToIdr(
                    po.totalAmount,
                    po.currency,
                    po.exchangeRate || rate
                  );
                  const tier =
                    po.approvalTierRequired ||
                    (requiresDirectorApproval(poIdr, managerLimitIdr) ? 'Direktur' : 'Manager');
                  return (
                    <tr
                      key={po.id}
                      className={
                        poSelection.isSelected(po.id)
                          ? 'bg-[#F0F6FC] dark:bg-sky-950/35'
                          : 'hover:bg-slate-50/70 dark:hover:bg-white/5'
                      }
                    >
                      <td className="py-3 pl-4 pr-2">
                        <SelectCheckbox
                          checked={poSelection.isSelected(po.id)}
                          onChange={() => poSelection.toggleOne(po.id)}
                          ariaLabel={`Pilih PO ${po.poNumber}`}
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {po.poNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {po.items.length} item · Tier {tier}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200">
                        {po.supplierName}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {po.warehouseName}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {po.expectedDate || '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {formatCurrency(po.totalAmount, po.currency)}
                      </td>
                      <td className="py-3 px-3">
                        <StatusLabel status={match.status} tone={getMatchTone(match.status)} />
                      </td>
                      <td className="py-3 px-3">
                        <StatusLabel status={po.status} tone={getPoStatusTone(po.status)} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap sticky-action-col">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Alur dokumen PO ${po.poNumber}`}
                          onClick={() =>
                            onOpenDetailDrawer({ entityType: 'purchase_order', id: po.id })
                          }
                        >
                          Alur
                        </Button>
                        {canCreate && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Duplikat PO ${po.poNumber}`}
                            onClick={() => onCloneDraft('po', po.id)}
                          >
                            <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                            Duplikat
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Cetak Preview PO ${po.poNumber}`}
                          onClick={() => {
                            const sup = suppliers.find((s) => s.id === po.supplierId);
                            const wh = warehouses.find((w) => w.id === po.warehouseId);
                            onOpenPrintPreview(
                              buildPurchaseOrderPrintDoc(po, settings, sup, wh),
                              () => exportPurchaseOrderPdf(po, settings, sup, wh)
                            );
                          }}
                        >
                          <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-200" />
                          Cetak
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Export CSV ${po.poNumber}`}
                          onClick={() => exportPurchaseOrderCsv(po)}
                        >
                          <Download className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                          CSV
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenPoDetail(po, false)}
                        >
                          Detail
                        </Button>
                        {canReceive &&
                          ['Approved by Manager', 'Ordered', 'Partially Received'].includes(
                            po.status
                          ) && (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => onOpenPoDetail(po, true)}
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              Terima Barang
                            </Button>
                          )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus PO ${po.poNumber}`}
                            onClick={() => onRequestDeletePo(po)}
                            className="text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedPos.totalItems}
            currentPage={pagedPos.currentPage}
            totalPages={pagedPos.totalPages}
            pageSize={pagedPos.pageSize}
            startIndex={pagedPos.startIndex}
            endIndex={pagedPos.endIndex}
            onPageChange={onPoPageChange}
            onPageSizeChange={onPoPageSizeChange}
          />
        </div>
      </Card>
    </>
  );
}
