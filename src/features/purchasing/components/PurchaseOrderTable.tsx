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
  Trash2,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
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
      <Card className="border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827]">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl ${
                  poSyncStats.unsyncedPos.length > 0
                    ? 'bg-amber-100 dark:bg-amber-500/18 text-amber-700 dark:text-amber-400'
                    : 'bg-emerald-100 dark:bg-emerald-500/18 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {poSyncStats.unsyncedPos.length > 0 ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
                  <span>Status Sinkronisasi PO-to-GL (Buku Besar AP)</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                      poSyncStats.unsyncedPos.length > 0
                        ? 'bg-amber-100 dark:bg-amber-500/18 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-100 dark:bg-emerald-500/18 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {poSyncStats.unsyncedPos.length > 0
                      ? `${poSyncStats.unsyncedPos.length} Pending Sync`
                      : '100% Sync OK'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.06] text-xs">
            <div className="rounded-lg bg-white dark:bg-[#111827] p-2.5 border border-slate-200/70 dark:border-white/[0.07] shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">PO Relevan (Recv/Closed)</div>
              <div className="text-base font-bold font-mono text-[#0B1B3A] dark:text-slate-100 mt-0.5">
                {poSyncStats.totalRelevant}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#111827] p-2.5 border border-slate-200/70 dark:border-white/[0.07] shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">Tersinkron (GL / AP)</div>
              <div className="text-base font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {poSyncStats.syncedCount}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#111827] p-2.5 border border-slate-200/70 dark:border-white/[0.07] shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">Belum Berjurnal AP</div>
              <div
                className={`text-base font-bold font-mono mt-0.5 ${
                  poSyncStats.unsyncedPos.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {poSyncStats.unsyncedPos.length}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#111827] p-2.5 border border-slate-200/70 dark:border-white/[0.07] shadow-xs">
              <div className="text-slate-500 dark:text-slate-400 text-[11px]">Rasio Kepatuhan GL</div>
              <div className="text-base font-bold font-mono text-[#154C7E] dark:text-sky-300 mt-0.5">
                {poSyncStats.totalRelevant > 0
                  ? `${Math.round((poSyncStats.syncedCount / poSyncStats.totalRelevant) * 100)}%`
                  : '100%'}
              </div>
            </div>
          </div>

          {poSyncStats.unsyncedPos.length > 0 && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5 text-amber-950 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Perhatian: Ditemukan {poSyncStats.unsyncedPos.length} Purchase Order tanpa Entri
                  AP / Hutang Usaha
                </span>
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-300 flex flex-wrap items-center gap-1.5">
                <span>Nomor PO tertinggal:</span>
                {poSyncStats.unsyncedPos.map((p) => (
                  <span
                    key={p.id}
                    className="font-mono bg-amber-100 dark:bg-amber-500/18 text-amber-900 dark:text-amber-200 px-1.5 py-0.5 rounded text-[10px] font-bold"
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
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {onPoSearchChange && (
            <div className="relative w-full sm:w-60 xl:w-64">
              <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                className="pl-9 pr-8 h-9 min-h-[36px] md:min-h-[36px]"
              />
              {poSearch.trim() !== '' && (
                <button
                  type="button"
                  aria-label={tr('Hapus pencarian Purchase Order', 'Clear Purchase Order search')}
                  onClick={() => onPoSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="w-full sm:w-44 xl:w-48">
            <NativeSelect
              aria-label={tr('Filter status Purchase Order', 'Filter Purchase Order status')}
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="h-9 min-h-[36px] md:min-h-[36px] text-xs font-medium bg-[#F8FAFC] dark:bg-white/[0.03]"
            >
              {PO_STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {tr(opt.labelId, opt.labelEn)}
                </option>
              ))}
            </NativeSelect>
          </div>

          <PeriodFilterChips value={periodPreset} onChange={onPeriodPresetChange} />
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

      {filteredPos.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={poSelection.allVisibleSelected}
              indeterminate={poSelection.someVisibleSelected}
              onChange={poSelection.toggleAllVisible}
              ariaLabel="Pilih semua Purchase Order"
            />
            <span>Pilih Semua ({filteredPos.length})</span>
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
                className={poSelection.isSelected(po.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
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
                    <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{po.supplierName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Gudang: {po.warehouseName}</div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] px-3 py-2.5">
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

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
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
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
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
                        className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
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
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={poSelection.allVisibleSelected}
                    indeterminate={poSelection.someVisibleSelected}
                    onChange={poSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Purchase Order"
                  />
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Nomor PO</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Supplier</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Gudang Tujuan</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Target Kirim</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Total</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">3-Way Match</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Status &amp; Tier</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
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
                        poSelection.isSelected(po.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                      }
                    >
                      <td className="py-3 pl-4 pr-2">
                        <SelectCheckbox
                          checked={poSelection.isSelected(po.id)}
                          onChange={() => poSelection.toggleOne(po.id)}
                          ariaLabel={`Pilih PO ${po.poNumber}`}
                        />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap min-w-[132px]">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{po.poNumber}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {po.items.length} item · Tier {tier}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200 min-w-[165px]">{po.supplierName}</td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 min-w-[130px]">{po.warehouseName}</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {po.expectedDate || '-'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrency(po.totalAmount, po.currency)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusLabel status={match.status} tone={getMatchTone(match.status)} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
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
                          <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                          Cetak
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Export CSV ${po.poNumber}`}
                          onClick={() => exportPurchaseOrderCsv(po)}
                        >
                          <Download className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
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
                            className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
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
