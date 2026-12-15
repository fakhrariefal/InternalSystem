import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  PackagePlus,
  Play,
  RotateCcw,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';
import {
  convertToIdr,
  formatCurrency,
  getEffectiveTaxRatePercent,
  groupMrpRecommendationsBySupplier,
  shiftIsoDateDays,
} from '../models/erpLogic';
import { hasPermission } from '../models/rbac';
import type { MrpRecommendationItem, MrpUrgencyStatus, PurchaseOrder } from '../models/types';

type WizardStep = 1 | 2 | 3;
type StatusFilter = 'ALL' | 'SHORTAGE' | 'URGENT' | 'OK';

function urgencyTone(
  status: MrpUrgencyStatus
): 'danger' | 'warning' | 'info' | 'success' {
  switch (status) {
    case 'URGENT_OVERDUE':
      return 'danger';
    case 'SHORTAGE':
      return 'warning';
    case 'WARNING':
      return 'info';
    case 'OK':
      return 'success';
  }
}

export function MrpWizardView({ erp }: { erp: ErpController }) {
  const { tr } = useI18n();
  const { state, currentUser } = erp;
  const canCreatePo = hasPermission(currentUser?.role, 'po:create');

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const activeWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.active !== false),
    [state.warehouses]
  );
  const activeSuppliers = useMemo(
    () => state.suppliers.filter((s) => s.active !== false),
    [state.suppliers]
  );

  const [step, setStep] = useState<WizardStep>(1);
  const [horizonEndDate, setHorizonEndDate] = useState<string>(() =>
    shiftIsoDateDays(new Date().toISOString().slice(0, 10), 30)
  );
  const [warehouseId, setWarehouseId] = useState<string>('ALL');
  const [poTargetWarehouseId, setPoTargetWarehouseId] = useState<string>(
    () => activeWarehouses[0]?.id || 'wh_jkt_01'
  );
  const [includeDraftOrders, setIncludeDraftOrders] = useState<boolean>(false);
  const [onlyShortage, setOnlyShortage] = useState<boolean>(false);

  const [runningSimulation, setRunningSimulation] = useState<boolean>(false);
  const [recommendations, setRecommendations] = useState<MrpRecommendationItem[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<Record<string, boolean>>({});
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [supplierOverrides, setSupplierOverrides] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [executingPo, setExecutingPo] = useState<boolean>(false);
  const [createdPos, setCreatedPos] = useState<PurchaseOrder[]>([]);

  // Live overview snapshot for Step 1
  const snapshotSummary = useMemo(() => {
    const physicalProducts = state.products.filter((p) => p.active !== false && !p.isService);
    const totalOnHand = physicalProducts.reduce((sum, p) => {
      if (warehouseId === 'ALL') {
        return (
          sum +
          Object.values(p.warehouseStocks || {}).reduce(
            (s, qty) => s + Math.max(0, Number(qty) || 0),
            0
          )
        );
      }
      return sum + Math.max(0, Number(p.warehouseStocks?.[warehouseId] || 0));
    }, 0);

    const openPoStatuses = new Set([
      'Open',
      'Submitted',
      'Approved by Manager',
      'Ordered',
      'Partially Received',
      ...(includeDraftOrders ? ['Draft'] : []),
    ]);
    const openSoStatuses = new Set([
      'Open',
      'Confirmed',
      'Partially Delivered',
      ...(includeDraftOrders ? ['Draft'] : []),
    ]);

    const openPoCount = state.purchaseOrders.filter(
      (po) =>
        openPoStatuses.has(po.status) &&
        (warehouseId === 'ALL' || po.warehouseId === warehouseId) &&
        (!po.expectedDate || po.expectedDate <= horizonEndDate)
    ).length;

    const openSoCount = state.salesOrders.filter(
      (so) =>
        openSoStatuses.has(so.status) &&
        (warehouseId === 'ALL' || so.warehouseId === warehouseId) &&
        (!so.dueDate || so.dueDate <= horizonEndDate)
    ).length;

    return {
      skuCount: physicalProducts.length,
      totalOnHand: Math.round(totalOnHand * 100) / 100,
      openPoCount,
      openSoCount,
    };
  }, [
    horizonEndDate,
    includeDraftOrders,
    state.products,
    state.purchaseOrders,
    state.salesOrders,
    warehouseId,
  ]);

  const handleRunSimulation = async () => {
    if (!horizonEndDate) {
      toast.error(tr('Pilih tanggal horizon perencanaan terlebih dahulu.', 'Please choose a planning horizon date first.'));
      return;
    }
    setRunningSimulation(true);
    setCreatedPos([]);
    try {
      const res = await erp.runMrpSimulation({
        horizonEndDate,
        warehouseId,
        includeDraftOrders,
        onlyShortage,
      });

      const nextSelected: Record<string, boolean> = {};
      const nextQtys: Record<string, number> = {};
      const nextSups: Record<string, string> = {};

      for (const item of res.items) {
        nextQtys[item.productId] = item.recommendedOrderQty;
        nextSups[item.productId] = item.primarySupplierId;
        if (item.recommendedOrderQty > 0) {
          nextSelected[item.productId] = true;
        }
      }

      setRecommendations(res.items);
      setSelectedProductIds(nextSelected);
      setQtyOverrides(nextQtys);
      setSupplierOverrides(nextSups);
      if (warehouseId !== 'ALL') {
        setPoTargetWarehouseId(warehouseId);
      } else if (activeWarehouses[0]?.id) {
        setPoTargetWarehouseId(activeWarehouses[0].id);
      }
      setStatusFilter('ALL');
      setSearchQuery('');
      setStep(2);

      const recCount = res.items.filter((it) => it.recommendedOrderQty > 0).length;
      toast.success(
        tr(
          `Simulasi MRP selesai: ${res.items.length} SKU dianalisis, ${recCount} SKU perlu pengadaan.`,
          `MRP simulation completed: ${res.items.length} SKUs analyzed, ${recCount} SKUs need replenishment.`
        )
      );
    } finally {
      setRunningSimulation(false);
    }
  };

  const filteredRecommendations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recommendations.filter((item) => {
      if (statusFilter === 'SHORTAGE' && item.recommendedOrderQty <= 0) return false;
      if (statusFilter === 'URGENT' && item.urgencyStatus !== 'URGENT_OVERDUE') return false;
      if (statusFilter === 'OK' && item.recommendedOrderQty > 0) return false;
      if (!q) return true;
      const supName =
        activeSuppliers.find((s) => s.id === (supplierOverrides[item.productId] || item.primarySupplierId))
          ?.name || item.primarySupplierName;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q)
      );
    });
  }, [activeSuppliers, recommendations, searchQuery, statusFilter, supplierOverrides]);

  const step2Stats = useMemo(() => {
    let shortageCount = 0;
    let urgentCount = 0;
    let selectedCount = 0;
    let selectedTotalIdr = 0;

    for (const item of recommendations) {
      if (item.recommendedOrderQty > 0) shortageCount += 1;
      if (item.urgencyStatus === 'URGENT_OVERDUE') urgentCount += 1;
      const isChecked = Boolean(selectedProductIds[item.productId]);
      const qty = Math.max(0, Number(qtyOverrides[item.productId] ?? item.recommendedOrderQty) || 0);
      if (isChecked && qty > 0) {
        selectedCount += 1;
        const originCost = qty * item.unitBuyPrice;
        selectedTotalIdr += convertToIdr(
          originCost,
          item.currency,
          item.currency === 'USD' ? state.settings.defaultExchangeRateUsdIdr : 1
        );
      }
    }

    return {
      totalAnalyzed: recommendations.length,
      shortageCount,
      urgentCount,
      selectedCount,
      selectedTotalIdr: Math.round(selectedTotalIdr),
    };
  }, [
    qtyOverrides,
    recommendations,
    selectedProductIds,
    state.settings.defaultExchangeRateUsdIdr,
  ]);

  const supplierPoGroups = useMemo(() => {
    const chosen = recommendations
      .filter((item) => Boolean(selectedProductIds[item.productId]))
      .map((item) => ({
        recommendation: item,
        orderQty: Math.max(0, Number(qtyOverrides[item.productId] ?? item.recommendedOrderQty) || 0),
        supplierIdOverride: supplierOverrides[item.productId] || item.primarySupplierId,
      }))
      .filter((entry) => entry.orderQty > 0);

    return groupMrpRecommendationsBySupplier({
      selectedItems: chosen,
      suppliers: state.suppliers,
      warehouses: state.warehouses,
      settings: state.settings,
      targetWarehouseId: warehouseId === 'ALL' ? poTargetWarehouseId : warehouseId,
    });
  }, [
    poTargetWarehouseId,
    qtyOverrides,
    recommendations,
    selectedProductIds,
    state.settings,
    state.suppliers,
    state.warehouses,
    supplierOverrides,
    warehouseId,
  ]);

  const toggleItemSelection = (item: MrpRecommendationItem) => {
    setSelectedProductIds((prev) => {
      const nextVal = !prev[item.productId];
      if (nextVal && (qtyOverrides[item.productId] ?? item.recommendedOrderQty) <= 0) {
        const defaultManualQty = Math.max(item.moq, item.netRequirementQty || 1);
        setQtyOverrides((qPrev) => ({ ...qPrev, [item.productId]: defaultManualQty }));
      }
      return { ...prev, [item.productId]: nextVal };
    });
  };

  const handleSelectAllShortages = () => {
    const next: Record<string, boolean> = {};
    for (const item of recommendations) {
      if ((qtyOverrides[item.productId] ?? item.recommendedOrderQty) > 0) {
        next[item.productId] = true;
      }
    }
    setSelectedProductIds(next);
  };

  const handleCreateDraftPos = async () => {
    if (!canCreatePo) {
      toast.error(
        tr(
          'Role Anda tidak memiliki izin membuat Draft Purchase Order.',
          'Your role does not have permission to create Draft Purchase Orders.'
        )
      );
      return;
    }
    if (supplierPoGroups.length === 0) {
      toast.error(
        tr(
          'Tidak ada kelompok item valid untuk dibuat menjadi Draft PO.',
          'No valid supplier item group available to create Draft POs.'
        )
      );
      return;
    }
    setExecutingPo(true);
    try {
      const created = await erp.createDraftPurchaseOrdersFromMrp({
        groups: supplierPoGroups,
        horizonEndDate,
        warehouseId: warehouseId === 'ALL' ? poTargetWarehouseId : warehouseId,
        includeDraftOrders,
        analyzedSkuCount: recommendations.length,
        recommendedSkuCount: step2Stats.selectedCount,
      });
      if (created.length > 0) {
        setCreatedPos(created);
      }
    } finally {
      setExecutingPo(false);
    }
  };

  const handleResetWizard = () => {
    setStep(1);
    setCreatedPos([]);
    setRecommendations([]);
    setSelectedProductIds({});
    setQtyOverrides({});
    setSupplierOverrides({});
    setSearchQuery('');
    setStatusFilter('ALL');
  };

  const taxRatePercent = getEffectiveTaxRatePercent(state.settings);
  const selectedWarehouseLabel =
    warehouseId === 'ALL'
      ? tr('Semua Gudang (Konsolidasi)', 'All Warehouses (Consolidated)')
      : activeWarehouses.find((w) => w.id === warehouseId)?.name || warehouseId;

  return (
    <div className="space-y-6">
      {/* Header & Wizard Stepper */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B1B3A]">
            {tr('MRP Wizard (Perencanaan Kebutuhan Material)', 'MRP Wizard (Material Requirements Planning)')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            {tr(
              'Analisis otomatis kebutuhan pembelian berdasarkan stok gudang, Open PO/SO, Safety Stock, Lead Time & MOQ supplier.',
              'Automated procurement planning based on on-hand inventory, Open PO/SO, Safety Stock, Supplier Lead Time & MOQ.'
            )}
          </p>
        </div>

        <nav
          aria-label={tr('Tahapan MRP Wizard', 'MRP Wizard steps')}
          className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0"
        >
          {(
            [
              { num: 1 as WizardStep, idLabel: '1. Horizon & Gudang', enLabel: '1. Horizon & Warehouse' },
              { num: 2 as WizardStep, idLabel: '2. Rekomendasi Item', enLabel: '2. Recommendations' },
              { num: 3 as WizardStep, idLabel: '3. Konversi Draft PO', enLabel: '3. Generate Draft POs' },
            ]
          ).map((item) => {
            const isActive = step === item.num;
            const isReachable =
              item.num === 1 ||
              (item.num === 2 && recommendations.length > 0) ||
              (item.num === 3 && supplierPoGroups.length > 0);
            return (
              <button
                key={item.num}
                type="button"
                disabled={!isReachable || executingPo}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => isReachable && setStep(item.num)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                  isActive
                    ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white border-[#0B1B3A] dark:border-[#1B5E99] shadow-xs'
                    : isReachable
                      ? 'bg-white dark:bg-[#0D1A33] text-[#0B1B3A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-[#EBF3FA] dark:hover:bg-white/10'
                      : 'bg-slate-50 dark:bg-[#10213F] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800'
                )}
              >
                {tr(item.idLabel, item.enLabel)}
              </button>
            );
          })}
        </nav>
      </div>

      {/* LANGKAH 1: PARAMETER HORIZON & GUDANG */}
      {step === 1 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('SKU Fisik Aktif', 'Active Physical SKUs')}
                </div>
                <div className="mt-1 text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {snapshotSummary.skuCount}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('Total On-Hand Saat Ini', 'Current On-Hand Stock')}
                </div>
                <div className="mt-1 text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {snapshotSummary.totalOnHand.toLocaleString('id-ID')}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('PO Terbuka (Supply)', 'Open POs (Supply)')}
                </div>
                <div className="mt-1 text-2xl font-bold text-[#1B5E99] dark:text-sky-300 tabular-nums">
                  {snapshotSummary.openPoCount}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('SO Terbuka (Demand)', 'Open SOs (Demand)')}
                </div>
                <div className="mt-1 text-2xl font-bold text-[#8F670D] dark:text-[#D9AA32] tabular-nums">
                  {snapshotSummary.openSoCount}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32]" />
                {tr('Langkah 1: Konfigurasi Horizon Perencanaan & Cakupan Gudang', 'Step 1: Planning Horizon & Warehouse Scope')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <Label htmlFor="mrp-horizon-date">
                    {tr('Horizon Tanggal Perencanaan (s/d)', 'Planning Horizon End Date')}
                  </Label>
                  <Input
                    id="mrp-horizon-date"
                    type="date"
                    value={horizonEndDate}
                    onChange={(e) => setHorizonEndDate(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {[14, 30, 60, 90].map((days) => {
                      const presetDate = shiftIsoDateDays(todayIso, days);
                      const activePreset = horizonEndDate === presetDate;
                      return (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setHorizonEndDate(presetDate)}
                          className={cn(
                            'px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap',
                            activePreset
                              ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                              : 'bg-white dark:bg-[#10213F] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-[#EBF3FA] dark:hover:bg-white/10'
                          )}
                        >
                          +{days} {tr('Hari', 'Days')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mrp-warehouse-select">
                    {tr('Gudang yang Dianalisis', 'Target Warehouse Scope')}
                  </Label>
                  <NativeSelect
                    id="mrp-warehouse-select"
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                  >
                    <option value="ALL">
                      {tr('Semua Gudang — Analisis Konsolidasi', 'All Warehouses — Consolidated Analysis')}
                    </option>
                    {activeWarehouses.map((wh) => (
                      <option key={wh.id} value={wh.id}>
                        {wh.code} — {wh.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Analisis per gudang mendeteksi defisit stok spesifik gudang regional walaupun stok pusat mencukupi.',
                      'Single-warehouse analysis detects regional warehouse deficits even if central stock is positive.'
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <label
                  htmlFor="mrp-include-draft"
                  className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#10213F]/70 hover:bg-white dark:hover:bg-[#10213F] transition-colors cursor-pointer"
                >
                  <input
                    id="mrp-include-draft"
                    type="checkbox"
                    checked={includeDraftOrders}
                    onChange={(e) => setIncludeDraftOrders(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#1B5E99] focus:ring-[#1B5E99]"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Sertakan PO & SO berstatus Draft', 'Include Draft Purchase & Sales Orders')}
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {tr(
                        'Memperhitungkan dokumen Draft sebagai rencana pasokan/permintaan berjalan.',
                        'Include Draft documents as planned supply and demand signals.'
                      )}
                    </span>
                  </span>
                </label>

                <label
                  htmlFor="mrp-only-shortage"
                  className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#10213F]/70 hover:bg-white dark:hover:bg-[#10213F] transition-colors cursor-pointer"
                >
                  <input
                    id="mrp-only-shortage"
                    type="checkbox"
                    checked={onlyShortage}
                    onChange={(e) => setOnlyShortage(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#1B5E99] focus:ring-[#1B5E99]"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Tampilkan hanya item perlu beli', 'Show shortage SKUs only')}
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {tr(
                        'Menyaring tabel Langkah 2 khusus SKU dengan Projected Available Stock di bawah 0.',
                        'Filter Step 2 results to SKUs with negative Projected Available Stock.'
                      )}
                    </span>
                  </span>
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5 text-[#1B5E99] dark:text-[#D9AA32]" />
                    {tr('Rumus Kalkulasi Net Requirements SAP MRP', 'SAP MRP Net Requirements Formula')}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                    Projected Available = (On-Hand + Open PO) - (Open SO + Safety Stock) · Order Qty = MAX(|Projected|, MOQ) · Order Date = Required Date - Lead Time
                  </p>
                </div>
                <Button
                  type="button"
                  variant="accent"
                  size="lg"
                  disabled={runningSimulation}
                  onClick={handleRunSimulation}
                  className="whitespace-nowrap"
                >
                  <Play className="h-4 w-4" />
                  {runningSimulation
                    ? tr('Menghitung MRP...', 'Running MRP...')
                    : tr('Jalankan Simulasi MRP', 'Run MRP Simulation')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* LANGKAH 2: TABEL REKOMENDASI & EDIT KUANTITAS */}
      {step === 2 && (
        <div className="space-y-5">
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('SKU Dianalisis', 'Analyzed SKUs')}
                </div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {step2Stats.totalAnalyzed}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {selectedWarehouseLabel} · s/d {horizonEndDate}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('Item Perlu Beli (Shortage)', 'Replenishment Required')}
                </div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-[#8F670D] dark:text-[#D9AA32] tabular-nums">
                  {step2Stats.shortageCount} SKU
                </div>
                <div className="mt-0.5 text-[11px] text-red-700 dark:text-red-400 font-medium tabular-nums">
                  {step2Stats.urgentCount} {tr('mendesak / overdue', 'urgent / overdue')}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('Item Dipilih untuk PO', 'Selected for Draft PO')}
                </div>
                <div className="mt-1 text-xl sm:text-2xl font-bold text-[#1B5E99] dark:text-sky-300 tabular-nums">
                  {step2Stats.selectedCount} SKU
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {supplierPoGroups.length} {tr('kelompok supplier', 'supplier PO groups')}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('Estimasi Nilai Belanja (DPP)', 'Estimated Purchase Value')}
                </div>
                <div className="mt-1 text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums truncate">
                  {formatCurrency(step2Stats.selectedTotalIdr, 'IDR')}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Belum termasuk PPN', 'Before VAT')} ({taxRatePercent}%)
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle>
                  {tr('Langkah 2: Tabel Rekomendasi Pengadaan MRP', 'Step 2: MRP Replenishment Recommendations')}
                </CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Sesuaikan kuantitas order atau ganti supplier per SKU sebelum mengonversi ke Draft Purchase Order.',
                    'Adjust order quantities or switch suppliers per SKU before generating grouped Draft Purchase Orders.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleSelectAllShortages}>
                  {tr('Pilih Semua Shortage', 'Select All Shortages')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedProductIds({})}
                >
                  {tr('Kosongkan Pilihan', 'Clear Selection')}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Toolbar Filter */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div
                  role="group"
                  aria-label={tr('Filter status MRP', 'MRP status filter')}
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-1"
                >
                  {(
                    [
                      { key: 'ALL' as StatusFilter, label: tr('Semua', 'All') },
                      { key: 'SHORTAGE' as StatusFilter, label: tr('Perlu Beli', 'Need Order') },
                      { key: 'URGENT' as StatusFilter, label: tr('Mendesak', 'Urgent') },
                      { key: 'OK' as StatusFilter, label: tr('Stok Aman', 'Healthy') },
                    ]
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={cn(
                        'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer',
                        statusFilter === tab.key
                          ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-80">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="search"
                    aria-label={tr('Cari SKU, nama item, atau supplier', 'Search SKU, item name, or supplier')}
                    placeholder={tr('Cari SKU, nama produk, supplier...', 'Search SKU, product, supplier...')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 min-h-[38px]"
                  />
                </div>
              </div>

              {/* Recommendation Table (Mobile Cards + Desktop Table) */}
              {filteredRecommendations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-10 px-4 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {tr('Tidak ada SKU yang cocok dengan filter aktif.', 'No SKUs match the active filter.')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Ubah kata kunci pencarian atau pilih filter "Semua" untuk melihat seluruh item.',
                      'Clear the search query or switch to "All" to inspect all analyzed items.'
                    )}
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Recommendation Cards */}
                  <div className="space-y-3 md:hidden">
                    {filteredRecommendations.map((item) => {
                      const isChecked = Boolean(selectedProductIds[item.productId]);
                      const editedQty = Math.max(
                        0,
                        Number(qtyOverrides[item.productId] ?? item.recommendedOrderQty) || 0
                      );
                      const selectedSupId = supplierOverrides[item.productId] || item.primarySupplierId;
                      const rowOriginCost = Math.round(editedQty * item.unitBuyPrice * 100) / 100;
                      const rowIdrCost = convertToIdr(
                        rowOriginCost,
                        item.currency,
                        item.currency === 'USD' ? state.settings.defaultExchangeRateUsdIdr : 1
                      );
                      const belowMoqWarning = editedQty > 0 && editedQty < item.moq;

                      return (
                        <div
                          key={`m_mrp_${item.productId}`}
                          className={cn(
                            'rounded-xl border p-3.5 space-y-3 text-xs transition-colors',
                            isChecked
                              ? 'border-[#1B5E99] bg-[#EBF3FA]/50 dark:bg-sky-950/30'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33]'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                aria-label={tr(
                                  `Pilih ${item.sku} untuk dibuat PO`,
                                  `Select ${item.sku} for PO`
                                )}
                                onChange={() => toggleItemSelection(item)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1B5E99] focus:ring-[#1B5E99] cursor-pointer"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 leading-snug">
                                  {item.productName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                  {item.sku} · {item.uomCode} · MOQ {item.moq} · LT {item.leadTimeDays}h
                                </div>
                              </div>
                            </label>
                            <StatusLabel
                              status={
                                item.urgencyStatus === 'URGENT_OVERDUE'
                                  ? tr('Order Segera', 'Order Now')
                                  : item.urgencyStatus === 'SHORTAGE'
                                    ? tr('Perlu Beli', 'Shortage')
                                    : item.urgencyStatus === 'WARNING'
                                      ? tr('Menipis', 'Low Buffer')
                                      : tr('Aman', 'Healthy')
                              }
                              tone={urgencyTone(item.urgencyStatus)}
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5 text-[11px] tabular-nums">
                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block">On-Hand / Saf</span>
                              <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                                {item.currentOnHand.toLocaleString('id-ID')} / {item.minSafetyStock.toLocaleString('id-ID')}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 dark:text-slate-400 block">Open PO / SO</span>
                              <span className="font-semibold text-[#1B5E99] dark:text-sky-300">
                                +{item.openPoQty.toLocaleString('id-ID')} / -{item.openSoQty.toLocaleString('id-ID')}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-slate-500 dark:text-slate-400 block">{tr('Proyeksi', 'Projected')}</span>
                              <span
                                className={cn(
                                  'font-bold',
                                  item.projectedAvailableStock < 0
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                )}
                              >
                                {item.projectedAvailableStock > 0
                                  ? `+${item.projectedAvailableStock.toLocaleString('id-ID')}`
                                  : item.projectedAvailableStock.toLocaleString('id-ID')}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="space-y-1">
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                                {tr('Supplier', 'Supplier')}
                              </span>
                              <NativeSelect
                                aria-label={`Supplier untuk ${item.sku}`}
                                value={selectedSupId}
                                onChange={(e) =>
                                  setSupplierOverrides((prev) => ({
                                    ...prev,
                                    [item.productId]: e.target.value,
                                  }))
                                }
                                className="min-h-[36px] text-xs py-1 px-2"
                              >
                                {activeSuppliers.map((sup) => (
                                  <option key={sup.id} value={sup.id}>
                                    {sup.name} ({sup.leadTimeDays ?? 7}h)
                                  </option>
                                ))}
                              </NativeSelect>
                            </div>
                            <div className="space-y-1">
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                                {tr('Qty Order', 'Order Qty')}
                              </span>
                              <Input
                                type="number"
                                min={0}
                                step="1"
                                aria-label={`Qty order untuk ${item.sku}`}
                                value={editedQty}
                                onChange={(e) => {
                                  const raw = Number(e.target.value);
                                  const clean = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                                  setQtyOverrides((prev) => ({ ...prev, [item.productId]: clean }));
                                  setSelectedProductIds((prev) => ({
                                    ...prev,
                                    [item.productId]: clean > 0,
                                  }));
                                }}
                                className="min-h-[36px] text-right tabular-nums py-1 px-2"
                              />
                              {belowMoqWarning && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQtyOverrides((prev) => ({
                                      ...prev,
                                      [item.productId]: item.moq,
                                    }))
                                  }
                                  className="text-[11px] font-semibold text-[#8F670D] dark:text-[#D9AA32] hover:underline cursor-pointer"
                                >
                                  {tr(`Pakai MOQ (${item.moq})`, `Apply MOQ (${item.moq})`)}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                              Order: <strong className="text-[#0B1B3A] dark:text-slate-100">{item.recommendedOrderDate}</strong>
                            </span>
                            <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                              {formatCurrency(rowOriginCost, item.currency)}
                              {item.currency !== 'IDR' ? ` (≈ ${formatCurrency(rowIdrCost, 'IDR')})` : ''}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Recommendation Table */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-[#10213F] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-2 w-8 text-center">
                            <span className="sr-only">{tr('Pilih', 'Select')}</span>
                          </th>
                          <th className="py-2.5 px-2 font-semibold min-w-[165px] max-w-[210px]">
                            {tr('SKU & Nama Barang', 'SKU & Product')}
                          </th>
                          <th className="py-2.5 px-1.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('On-Hand', 'On-Hand')}
                          </th>
                          <th className="py-2.5 px-1.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('Open PO', 'Open PO')}
                          </th>
                          <th className="py-2.5 px-1.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('Open SO', 'Open SO')}
                          </th>
                          <th className="py-2.5 px-1.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('Safety', 'Safety')}
                          </th>
                          <th className="py-2.5 px-1.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('Proyeksi', 'Projected')}
                          </th>
                          <th className="py-2.5 px-2 font-semibold whitespace-nowrap">
                            {tr('Order Date', 'Order Date')}
                          </th>
                          <th className="py-2.5 px-2 font-semibold w-[144px]">
                            {tr('Supplier', 'Supplier')}
                          </th>
                          <th className="py-2.5 px-2 font-semibold text-right w-[94px]">
                            {tr('Qty Order', 'Order Qty')}
                          </th>
                          <th className="py-2.5 px-2.5 font-semibold text-right tabular-nums whitespace-nowrap">
                            {tr('Est. Biaya', 'Est. Cost')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-[#0D1A33]">
                        {filteredRecommendations.map((item) => {
                          const isChecked = Boolean(selectedProductIds[item.productId]);
                          const editedQty = Math.max(
                            0,
                            Number(qtyOverrides[item.productId] ?? item.recommendedOrderQty) || 0
                          );
                          const selectedSupId = supplierOverrides[item.productId] || item.primarySupplierId;
                          const rowOriginCost = Math.round(editedQty * item.unitBuyPrice * 100) / 100;
                          const rowIdrCost = convertToIdr(
                            rowOriginCost,
                            item.currency,
                            item.currency === 'USD' ? state.settings.defaultExchangeRateUsdIdr : 1
                          );
                          const belowMoqWarning = editedQty > 0 && editedQty < item.moq;

                          return (
                            <tr
                              key={item.productId}
                              className={cn(
                                'hover:bg-[#F4F7FB]/80 dark:hover:bg-white/5 transition-colors align-top',
                                isChecked && 'bg-[#EBF3FA]/40 dark:bg-sky-950/30'
                              )}
                            >
                              <td className="py-3 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  aria-label={tr(
                                    `Pilih ${item.sku} untuk dibuat PO`,
                                    `Select ${item.sku} for PO`
                                  )}
                                  onChange={() => toggleItemSelection(item)}
                                  className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1B5E99] focus:ring-[#1B5E99] cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-2 space-y-0.5 max-w-[210px]">
                                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 leading-snug">
                                  {item.productName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                  {item.sku} · {item.uomCode} · MOQ {item.moq} · LT {item.leadTimeDays}h
                                </div>
                              </td>
                              <td className="py-3 px-1.5 text-right tabular-nums font-medium text-[#0B1B3A] dark:text-slate-100">
                                {item.currentOnHand.toLocaleString('id-ID')}
                              </td>
                              <td className="py-3 px-1.5 text-right tabular-nums text-[#1B5E99] dark:text-sky-400">
                                {item.openPoQty > 0 ? `+${item.openPoQty.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td className="py-3 px-1.5 text-right tabular-nums text-[#8F670D] dark:text-[#D9AA32]">
                                {item.openSoQty > 0 ? `-${item.openSoQty.toLocaleString('id-ID')}` : '0'}
                              </td>
                              <td className="py-3 px-1.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                {item.minSafetyStock.toLocaleString('id-ID')}
                              </td>
                              <td
                                className={cn(
                                  'py-3 px-1.5 text-right tabular-nums font-bold',
                                  item.projectedAvailableStock < 0
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                )}
                              >
                                {item.projectedAvailableStock > 0
                                  ? `+${item.projectedAvailableStock.toLocaleString('id-ID')}`
                                  : item.projectedAvailableStock.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-2 space-y-1 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <StatusLabel
                                    status={
                                      item.urgencyStatus === 'URGENT_OVERDUE'
                                        ? tr('Order Segera', 'Order Now')
                                        : item.urgencyStatus === 'SHORTAGE'
                                          ? tr('Perlu Beli', 'Shortage')
                                          : item.urgencyStatus === 'WARNING'
                                            ? tr('Menipis', 'Low Buffer')
                                            : tr('Aman', 'Healthy')
                                    }
                                    tone={urgencyTone(item.urgencyStatus)}
                                  />
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                  {tr('Order:', 'Order:')}{' '}
                                  <span
                                    className={cn(
                                      'font-semibold',
                                      item.recommendedOrderDate <= todayIso && item.recommendedOrderQty > 0
                                        ? 'text-red-700 dark:text-red-400'
                                        : 'text-[#0B1B3A] dark:text-slate-100'
                                    )}
                                  >
                                    {item.recommendedOrderDate}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {tr('Butuh:', 'Req:')} {item.requiredDate}
                                </div>
                              </td>
                              <td className="py-2.5 px-2">
                                <NativeSelect
                                  aria-label={`Supplier untuk ${item.sku}`}
                                  value={selectedSupId}
                                  onChange={(e) =>
                                    setSupplierOverrides((prev) => ({
                                      ...prev,
                                      [item.productId]: e.target.value,
                                    }))
                                  }
                                  className="min-h-[34px] text-xs py-1 px-1.5 w-[144px]"
                                >
                                  {activeSuppliers.map((sup) => (
                                    <option key={sup.id} value={sup.id}>
                                      {sup.name} ({sup.leadTimeDays ?? 7}h)
                                    </option>
                                  ))}
                                </NativeSelect>
                              </td>
                              <td className="py-2.5 px-2 text-right space-y-1">
                                <Input
                                  type="number"
                                  min={0}
                                  step="1"
                                  aria-label={`Qty order untuk ${item.sku}`}
                                  value={editedQty}
                                  onChange={(e) => {
                                    const raw = Number(e.target.value);
                                    const clean = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                                    setQtyOverrides((prev) => ({ ...prev, [item.productId]: clean }));
                                    setSelectedProductIds((prev) => ({
                                      ...prev,
                                      [item.productId]: clean > 0,
                                    }));
                                  }}
                                  className="min-h-[34px] text-right tabular-nums py-1 px-2 w-20 ml-auto"
                                />
                                {belowMoqWarning && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQtyOverrides((prev) => ({
                                        ...prev,
                                        [item.productId]: item.moq,
                                      }))
                                    }
                                    className="text-[11px] font-semibold text-[#8F670D] dark:text-[#D9AA32] hover:underline cursor-pointer"
                                  >
                                    {tr(`Pakai MOQ (${item.moq})`, `Apply MOQ (${item.moq})`)}
                                  </button>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                                  {formatCurrency(rowOriginCost, item.currency)}
                                </div>
                                {item.currency !== 'IDR' && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    ≈ {formatCurrency(rowIdrCost, 'IDR')}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* Bottom Step 2 Navigation Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" />
                  {tr('Kembali ke Parameter', 'Back to Parameters')}
                </Button>

                <div className="flex flex-wrap items-center gap-3 justify-end">
                  <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    {tr('Dipilih:', 'Selected:')}{' '}
                    <span className="font-bold text-[#0B1B3A] dark:text-slate-100">
                      {step2Stats.selectedCount} SKU
                    </span>
                    {' · '}
                    <span className="font-bold text-[#1B5E99] dark:text-sky-400">
                      {formatCurrency(step2Stats.selectedTotalIdr, 'IDR')}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="accent"
                    disabled={supplierPoGroups.length === 0}
                    onClick={() => setStep(3)}
                  >
                    {tr('Lanjut ke Pratinjau PO per Supplier', 'Continue to Supplier PO Preview')}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* LANGKAH 3: KONVERSI SATU KLIK DRAFT PO PER SUPPLIER */}
      {step === 3 && (
        <div className="space-y-5">
          {createdPos.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  {tr(
                    `${createdPos.length} Draft Purchase Order Berhasil Dibuat`,
                    `${createdPos.length} Draft Purchase Orders Successfully Created`
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {tr(
                    'Seluruh dokumen telah tersimpan sebagai Draft di modul Purchase Order untuk ditinjau & disetujui Manager/Direktur sebelum dikirim ke supplier.',
                    'All documents have been saved as Drafts in the Purchase Orders module for Manager/Director review and approval.'
                  )}
                </p>

                {/* Mobile Created POs Cards */}
                <div className="space-y-2.5 md:hidden">
                  {createdPos.map((po) => (
                    <div
                      key={`m_cpo_${po.id}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#1B5E99] dark:text-sky-400">
                          {po.poNumber}
                        </span>
                        <StatusLabel status={po.status} tone="info" />
                      </div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {po.supplierName}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{po.warehouseName} · {po.items.length} SKU</span>
                        <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                          {formatCurrency(po.totalAmount, po.currency)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Created POs Table */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">{tr('Nomor PO', 'PO Number')}</th>
                        <th className="py-2.5 px-3 font-semibold">{tr('Supplier', 'Supplier')}</th>
                        <th className="py-2.5 px-3 font-semibold">{tr('Gudang Tujuan', 'Warehouse')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right tabular-nums">
                          {tr('Jumlah SKU', 'Line Items')}
                        </th>
                        <th className="py-2.5 px-3 font-semibold">{tr('Est. Kedatangan', 'Expected Date')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right tabular-nums">
                          {tr('Total (Inc. PPN)', 'Grand Total')}
                        </th>
                        <th className="py-2.5 px-3 font-semibold">{tr('Status', 'Status')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-[#0D1A33]">
                      {createdPos.map((po) => (
                        <tr key={po.id}>
                          <td className="py-3 px-3 font-mono font-bold text-[#1B5E99] dark:text-sky-400">
                            {po.poNumber}
                          </td>
                          <td className="py-3 px-3 font-medium text-[#0B1B3A] dark:text-slate-100">
                            {po.supplierName}
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                            {po.warehouseName}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">{po.items.length}</td>
                          <td className="py-3 px-3 tabular-nums text-slate-600 dark:text-slate-300">
                            {po.expectedDate || '-'}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(po.totalAmount, po.currency)}
                          </td>
                          <td className="py-3 px-3">
                            <StatusLabel status={po.status} tone="info" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={handleResetWizard}>
                    <RotateCcw className="h-4 w-4" />
                    {tr('Buat Simulasi MRP Baru', 'New MRP Simulation')}
                  </Button>
                  <Button
                    type="button"
                    variant="accent"
                    onClick={() => erp.setActiveModule('purchasing')}
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {tr('Buka Modul Purchase Order', 'Open Purchase Orders Module')}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <PackagePlus className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                      {tr(
                        `Langkah 3: Pratinjau ${supplierPoGroups.length} Draft PO per Supplier`,
                        `Step 3: Preview ${supplierPoGroups.length} Supplier Draft POs`
                      )}
                    </CardTitle>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {tr(
                        'Item terpilih telah dikelompokkan otomatis per Supplier & Mata Uang sebelum konversi satu klik.',
                        'Selected SKUs are grouped automatically by Supplier & Currency prior to one-click Draft PO generation.'
                      )}
                    </p>
                  </div>

                  {warehouseId === 'ALL' && (
                    <div className="flex items-center gap-2">
                      <Label htmlFor="mrp-po-target-wh" className="whitespace-nowrap">
                        {tr('Gudang Tujuan PO:', 'PO Destination Warehouse:')}
                      </Label>
                      <NativeSelect
                        id="mrp-po-target-wh"
                        value={poTargetWarehouseId}
                        onChange={(e) => setPoTargetWarehouseId(e.target.value)}
                        className="min-h-[36px] text-xs w-60"
                      >
                        {activeWarehouses.map((wh) => (
                          <option key={wh.id} value={wh.id}>
                            {wh.code} — {wh.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                </CardHeader>

                <CardContent className="space-y-5">
                  {supplierPoGroups.map((group, idx) => (
                    <div
                      key={`${group.supplierId}-${group.currency}-${idx}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-[#0D1A33]"
                    >
                      <div className="px-4 py-3 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100">
                              {group.supplierName}
                            </span>
                            <StatusLabel
                              status={
                                group.supplierVerified
                                  ? tr('Supplier Verified', 'Verified Supplier')
                                  : tr('Perlu Verifikasi Admin', 'Verification Pending')
                              }
                              tone={group.supplierVerified ? 'success' : 'warning'}
                            />
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {group.warehouseName} · {group.currency} · {tr('Target Tiba:', 'Expected:')}{' '}
                            <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">
                              {group.expectedDate}
                            </span>
                          </div>
                        </div>
                        <div className="text-left sm:text-right tabular-nums">
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {tr('Grand Total (Inc. PPN)', 'Grand Total (Inc. VAT)')}
                          </div>
                          <div className="text-base font-bold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(group.totalAmount, group.currency)}
                          </div>
                          {group.currency !== 'IDR' && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              ≈ {formatCurrency(group.totalAmountIdr, 'IDR')}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Mobile PO Preview Line Items */}
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                        {group.items.map((it) => (
                          <div key={`m_g_${it.productId}`} className="p-3 space-y-1 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                                  {it.productName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {it.sku} · {it.qty.toLocaleString('id-ID')} {it.uomCode} × {formatCurrency(it.unitPrice, group.currency)}
                                </div>
                              </div>
                              <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 shrink-0">
                                {formatCurrency(it.lineTotal, group.currency)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Desktop PO Preview Line Items Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <tr>
                              <th className="py-2 px-4 font-semibold">SKU</th>
                              <th className="py-2 px-3 font-semibold">{tr('Nama Item', 'Product')}</th>
                              <th className="py-2 px-3 font-semibold text-right tabular-nums">Qty</th>
                              <th className="py-2 px-3 font-semibold text-right tabular-nums">
                                {tr('Harga Beli', 'Unit Price')}
                              </th>
                              <th className="py-2 px-4 font-semibold text-right tabular-nums">
                                Subtotal
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {group.items.map((it) => (
                              <tr key={it.productId}>
                                <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                                  {it.sku}
                                </td>
                                <td className="py-2.5 px-3 font-medium text-[#0B1B3A] dark:text-slate-100">
                                  {it.productName}
                                  <span className="text-slate-400 font-normal"> · {it.uomCode}</span>
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                                  {it.qty.toLocaleString('id-ID')}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                  {formatCurrency(it.unitPrice, group.currency)}
                                </td>
                                <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                                  {formatCurrency(it.lineTotal, group.currency)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}

                  {!canCreatePo && (
                    <div className="rounded-lg border border-amber-200 bg-[#FDF7E3] px-4 py-3 text-xs text-[#8F670D] flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        {tr(
                          'Role aktif Anda tidak memiliki izin membuat PO (hanya Purchasing, Manager, atau Direktur).',
                          'Your current role cannot create POs (requires Purchasing, Manager, or Director).'
                        )}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={executingPo}
                      onClick={() => setStep(2)}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      {tr('Kembali Edit Rekomendasi', 'Back to Recommendations')}
                    </Button>

                    <Button
                      type="button"
                      variant="gold"
                      size="lg"
                      disabled={executingPo || !canCreatePo || supplierPoGroups.length === 0}
                      onClick={handleCreateDraftPos}
                    >
                      <ClipboardCheck className="h-4 w-4" />
                      {executingPo
                        ? tr('Membuat Draft PO...', 'Creating Draft POs...')
                        : tr(
                            `Buat ${supplierPoGroups.length} Draf Purchase Order`,
                            `Create ${supplierPoGroups.length} Draft Purchase Orders`
                          )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
}
