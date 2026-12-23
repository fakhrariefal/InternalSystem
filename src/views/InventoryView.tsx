import {
  ArrowDownUp,
  ArrowLeftRight,
  Boxes,
  History,
  ScrollText,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar, SegmentedSubToggle } from '../components/SubMenuNav';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsContent,
} from '../components/ui/primitives';
import { resolvePrimarySubTab } from '../models/navigationModel';
import type { ErpController } from '../controllers/useErpController';
import { GoodsIssueForm } from '../features/inventory/components/GoodsIssueForm';
import { GoodsReceiptForm } from '../features/inventory/components/GoodsReceiptForm';
import { InventoryBatchTable } from '../features/inventory/components/InventoryBatchTable';
import {
  type BatchModalState,
  type InventoryConfirmDeletePayload,
} from '../features/inventory/components/inventoryShared';
import { InventoryValuationTab } from '../features/inventory/components/InventoryValuationTab';
import { LandedCostTab } from '../features/inventory/components/LandedCostTab';
import { RealTimeStockTable } from '../features/inventory/components/RealTimeStockTable';
import { StockMovementTable } from '../features/inventory/components/StockMovementTable';
import { StockOpnameForm } from '../features/inventory/components/StockOpnameForm';
import { WarehouseTransferForm } from '../features/inventory/components/WarehouseTransferForm';
import { WmsProPanel } from '../features/inventory/components/WmsProPanel';
import {
  computeStockQuickCounts,
  extractInventoryFilterOptions,
  filterAndSortStockProducts,
  type StockAvailabilityFilter,
  type StockSortOption,
} from '../features/inventory/utils/inventoryStockFilters';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  allocateLandedCostProportionally,
  buildAutoJournalPreviewForLandedCost,
  buildProductStockCard,
  computeBatchAlerts,
  computeProductValuationSummary,
  convertToIdr,
  getProductLeadTimeDays,
  getTotalProductStock,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../models/erpLogic';
import {
  computeStockReservationMap,
  computeWarehouseStockReservationMap,
  filterByPeriodPreset,
  paginateItems,
  type TablePeriodPreset,
} from '../models/erpUpgrades';
import { hasPermission } from '../models/rbac';
import type {
  GoodsReceipt,
  InventoryBatch,
  InventoryValuationMethod,
  LandedCostAllocationMethod,
  LandedCostCreditAccountType,
} from '../models/types';
import { exportTableToCsv, exportTableToExcel } from '../services/exportService';

export function InventoryView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const canInventory = hasPermission(currentUser?.role, 'inventory:write');
  const canReceive = hasPermission(currentUser?.role, 'po:receive');
  const canDeleteBatch = hasPermission(currentUser?.role, 'master:users');

  const { openDetailDrawer, getModuleTab, setModuleTab } = useUiPreferences();
  const activeTab = getModuleTab('inventory', 'stock');
  const setActiveTab = (tab: string) => setModuleTab('inventory', tab);

  // Physical stock products only (exclude Service / Non-Stok)
  const stockProducts = useMemo(
    () => state.products.filter((p) => !p.isService),
    [state.products]
  );
  const reservedMap = useMemo(
    () => computeStockReservationMap(state.salesOrders, state.products),
    [state.products, state.salesOrders]
  );
  const warehouseReservedMap = useMemo(
    () => computeWarehouseStockReservationMap(state.salesOrders, state.products),
    [state.products, state.salesOrders]
  );

  // Filter warehouse, SKU search, period & pagination
  const [selectedWh, setSelectedWh] = useState<string>('ALL');
  const [onlyInSelectedWh, setOnlyInSelectedWh] = useState<boolean>(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<StockAvailabilityFilter>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<StockSortOption>('DEFAULT');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<'lookup' | 'gr' | 'gi' | 'opname'>('lookup');
  const [movPeriod, setMovPeriod] = useState<TablePeriodPreset>('all');
  const [stockPage, setStockPage] = useState(1);
  const [stockPageSize, setStockPageSize] = useState(25);
  const [movPage, setMovPage] = useState(1);
  const [movPageSize, setMovPageSize] = useState(25);
  const [batchPage, setBatchPage] = useState(1);
  const [batchPageSize, setBatchPageSize] = useState(25);
  const [confirmDelete, setConfirmDelete] = useState<InventoryConfirmDeletePayload | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Batch / Serial modal state
  const [batchModal, setBatchModal] = useState<BatchModalState>({
    open: false,
    isNew: true,
    productId: stockProducts[0]?.id || '',
    warehouseId: state.warehouses[0]?.id || '',
    batchNumber: '',
    serialNumber: '',
    qty: '1',
    warrantyUntil: '',
    expiryDate: '',
    status: 'Active',
    notes: '',
  });
  const batchAlerts = computeBatchAlerts(state.inventoryBatches);

  const openBatchModal = (existing?: InventoryBatch) => {
    if (existing) {
      setBatchModal({
        open: true,
        isNew: false,
        id: existing.id,
        productId: existing.productId,
        warehouseId: existing.warehouseId,
        batchNumber: existing.batchNumber,
        serialNumber: existing.serialNumber || '',
        qty: String(existing.qty),
        warrantyUntil: existing.warrantyUntil || '',
        expiryDate: existing.expiryDate || '',
        status: existing.status,
        notes: existing.notes || '',
      });
    } else {
      setBatchModal({
        open: true,
        isNew: true,
        productId: stockProducts[0]?.id || '',
        warehouseId: state.warehouses[0]?.id || '',
        batchNumber: '',
        serialNumber: '',
        qty: '10',
        warrantyUntil: '',
        expiryDate: '',
        status: 'Active',
        notes: '',
      });
    }
  };

  // Goods Receipt from PO state
  const receivablePos = state.purchaseOrders.filter((p) =>
    ['Approved by Manager', 'Ordered', 'Partially Received'].includes(p.status)
  );
  const [grPoId, setGrPoId] = useState<string>(receivablePos[0]?.id || '');
  const [grQtys, setGrQtys] = useState<Record<string, string>>({});
  const [grNotes, setGrNotes] = useState('');

  // Goods Issue state
  const [giProdId, setGiProdId] = useState(stockProducts[0]?.id || '');
  const [giWhId, setGiWhId] = useState(state.warehouses[0]?.id || '');
  const [giQty, setGiQty] = useState('1');
  const [giNotes, setGiNotes] = useState('');

  // Transfer state
  const [trProdId, setTrProdId] = useState(stockProducts[0]?.id || '');
  const [trFromWh, setTrFromWh] = useState(state.warehouses[0]?.id || '');
  const [trToWh, setTrToWh] = useState(state.warehouses[1]?.id || '');
  const [trQty, setTrQty] = useState('1');
  const [trNotes, setTrNotes] = useState('');

  // Stock Opname state
  const [opProdId, setOpProdId] = useState(stockProducts[0]?.id || '');
  const [opWhId, setOpWhId] = useState(state.warehouses[0]?.id || '');
  const [opCounted, setOpCounted] = useState('0');
  const [opNotes, setOpNotes] = useState('');

  // Tahap 3: Valuation / Kartu Stok & HPP state
  const canLandedCost =
    canInventory || canReceive || hasPermission(currentUser?.role, 'accounting:write');
  const defaultValuationProdId =
    stockProducts.find((p) => p.id === 'prd_15')?.id || stockProducts[0]?.id || '';
  const [valuationProdId, setValuationProdId] = useState(defaultValuationProdId);
  const [valuationWhId, setValuationWhId] = useState('ALL');
  const [editValMethod, setEditValMethod] = useState<InventoryValuationMethod>('MOVING_AVERAGE');
  const [editUnitWeightKg, setEditUnitWeightKg] = useState('1');
  const [isSavingValConfig, setIsSavingValConfig] = useState(false);

  // Tahap 3: Landed Cost state
  const lcGrpoOptions = useMemo<GoodsReceipt[]>(() => {
    const existing = [...(state.goodsReceipts || [])].filter((g) => g.status !== 'Cancelled');
    const coveredPoIds = new Set(existing.map((g) => g.purchaseOrderId));
    const fallbackFromPos: GoodsReceipt[] = state.purchaseOrders
      .filter(
        (po) =>
          !coveredPoIds.has(po.id) &&
          po.items.some((it) => !it.isService && it.fulfilledQty > 0)
      )
      .map((po) => ({
        id: po.id,
        grpoNumber: `GR-${po.poNumber}`,
        purchaseOrderId: po.id,
        purchaseOrderNumber: po.poNumber,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        warehouseId: po.warehouseId,
        warehouseName: po.warehouseName,
        currency: po.currency,
        exchangeRate: po.exchangeRate,
        receiptDate: po.updatedAt.slice(0, 10),
        status: 'Open',
        isPosted: true,
        items: po.items
          .filter((it) => !it.isService && it.fulfilledQty > 0)
          .map((it, idx) => {
            const prod = state.products.find((p) => p.id === it.productId);
            return {
              id: `${po.id}_gri_${idx}`,
              goodsReceiptId: po.id,
              purchaseOrderId: po.id,
              poItemIndex: idx,
              productId: it.productId,
              sku: it.sku,
              productName: it.productName,
              uomCode: it.uomCode,
              isService: false,
              orderedQty: it.qty,
              receivedQty: it.fulfilledQty,
              invoicedQty: it.fulfilledQty,
              returnedQty: 0,
              unitPrice: it.unitPrice,
              lineTotal: Math.round(it.fulfilledQty * it.unitPrice * 100) / 100,
              landedCostIdr: 0,
              unitWeightKg: prod?.unitWeightKg ?? 1,
            };
          }),
        subtotal: po.subtotal,
        taxAmount: po.taxAmount,
        totalAmount: po.totalAmount,
        createdBy: po.createdBy,
        createdAt: po.createdAt,
        updatedAt: po.updatedAt,
      }));
    return [...existing, ...fallbackFromPos].sort((a, b) =>
      (b.receiptDate || b.createdAt).localeCompare(a.receiptDate || a.createdAt)
    );
  }, [state.goodsReceipts, state.products, state.purchaseOrders]);

  const [lcGrpoId, setLcGrpoId] = useState<string>(
    lcGrpoOptions.find((g) => g.id === 'grpo_02')?.id || lcGrpoOptions[0]?.id || ''
  );
  const [lcPostingDate, setLcPostingDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [lcMethod, setLcMethod] = useState<LandedCostAllocationMethod>('VALUE');
  const [lcCreditType, setLcCreditType] = useState<LandedCostCreditAccountType>('AP');
  const [lcVendorName, setLcVendorName] = useState('PT Samudra Cargo & Customs Indonesia');
  const [lcRefNo, setLcRefNo] = useState('PIB-2026-08912');
  const [lcCustomsDuty, setLcCustomsDuty] = useState('0');
  const [lcFreight, setLcFreight] = useState('0');
  const [lcInsurance, setLcInsurance] = useState('0');
  const [lcOtherCharges, setLcOtherCharges] = useState('0');
  const [lcNotes, setLcNotes] = useState('');
  const [isPostingLc, setIsPostingLc] = useState(false);

  const activeGrPo = state.purchaseOrders.find((p) => p.id === (grPoId || receivablePos[0]?.id));
  const opProduct = stockProducts.find((p) => p.id === opProdId);
  const opSystemQty = opProduct?.warehouseStocks[opWhId] ?? 0;

  const visibleWarehouses = state.warehouses.filter(
    (w) => selectedWh === 'ALL' || w.id === selectedWh
  );

  const debouncedSkuSearch = useDebouncedValue(skuSearch, 300);

  const { categories: categoryOptions, brands: brandOptions } = useMemo(
    () => extractInventoryFilterOptions(stockProducts),
    [stockProducts]
  );

  const quickCounts = useMemo(
    () =>
      computeStockQuickCounts({
        products: stockProducts,
        selectedWh,
        reservedMap,
        warehouseReservedMap,
        usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
      }),
    [
      reservedMap,
      selectedWh,
      state.settings.defaultExchangeRateUsdIdr,
      stockProducts,
      warehouseReservedMap,
    ]
  );

  const filteredStockProducts = useMemo(
    () =>
      filterAndSortStockProducts({
        products: stockProducts,
        search: debouncedSkuSearch,
        selectedWh,
        onlyInSelectedWh,
        availability: availabilityFilter,
        category: selectedCategory,
        brand: selectedBrand,
        sortBy,
        reservedMap,
        warehouseReservedMap,
        usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
      }),
    [
      availabilityFilter,
      debouncedSkuSearch,
      onlyInSelectedWh,
      reservedMap,
      selectedBrand,
      selectedCategory,
      selectedWh,
      sortBy,
      state.settings.defaultExchangeRateUsdIdr,
      stockProducts,
      warehouseReservedMap,
    ]
  );

  const hasActiveStockFilters =
    Boolean(skuSearch.trim()) ||
    selectedWh !== 'ALL' ||
    onlyInSelectedWh ||
    availabilityFilter !== 'ALL' ||
    selectedCategory !== 'ALL' ||
    selectedBrand !== 'ALL' ||
    sortBy !== 'DEFAULT';

  const resetStockFilters = () => {
    setSkuSearch('');
    setSelectedWh('ALL');
    setOnlyInSelectedWh(false);
    setAvailabilityFilter('ALL');
    setSelectedCategory('ALL');
    setSelectedBrand('ALL');
    setSortBy('DEFAULT');
  };

  const pagedStock = useMemo(
    () => paginateItems(filteredStockProducts, stockPage, stockPageSize),
    [filteredStockProducts, stockPage, stockPageSize]
  );

  const filteredMovements = useMemo(
    () => state.stockMovements.filter((m) => filterByPeriodPreset(m.createdAt, movPeriod)),
    [movPeriod, state.stockMovements]
  );
  const pagedMovements = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'stockMovements',
    localItems: filteredMovements,
    page: movPage,
    pageSize: movPageSize,
    periodPreset: movPeriod,
  });

  const pagedBatches = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'inventoryBatches',
    localItems: state.inventoryBatches,
    page: batchPage,
    pageSize: batchPageSize,
  });

  useEffect(() => {
    setStockPage(1);
  }, [
    availabilityFilter,
    onlyInSelectedWh,
    selectedBrand,
    selectedCategory,
    selectedWh,
    skuSearch,
    sortBy,
  ]);

  useEffect(() => {
    if (selectedWh === 'ALL' && onlyInSelectedWh) {
      setOnlyInSelectedWh(false);
    }
  }, [onlyInSelectedWh, selectedWh]);

  useEffect(() => {
    setMovPage(1);
  }, [movPeriod]);

  useEffect(() => {
    if (stockProducts.length > 0) {
      if (!giProdId) setGiProdId(stockProducts[0].id);
      if (!trProdId) setTrProdId(stockProducts[0].id);
      if (!opProdId) setOpProdId(stockProducts[0].id);
    }
  }, [giProdId, opProdId, stockProducts, trProdId]);

  useEffect(() => {
    if (state.warehouses.length > 0) {
      if (!giWhId) setGiWhId(state.warehouses[0].id);
      if (!trFromWh) setTrFromWh(state.warehouses[0].id);
      if (!trToWh) setTrToWh(state.warehouses[1]?.id || state.warehouses[0].id);
      if (!opWhId) setOpWhId(state.warehouses[0].id);
    }
  }, [giWhId, opWhId, state.warehouses, trFromWh, trToWh]);

  useEffect(() => {
    if (receivablePos.length === 0) {
      if (grPoId) {
        setGrPoId('');
        setGrQtys({});
      }
      return;
    }
    if (!grPoId || !receivablePos.some((p) => p.id === grPoId)) {
      setGrPoId(receivablePos[0].id);
      setGrQtys({});
    }
  }, [grPoId, receivablePos]);

  useEffect(() => {
    if (!valuationProdId && stockProducts.length > 0) {
      setValuationProdId(
        stockProducts.find((p) => p.id === 'prd_15')?.id || stockProducts[0].id
      );
      return;
    }
    const prod = stockProducts.find((p) => p.id === valuationProdId);
    if (prod) {
      setEditValMethod(prod.valuationMethod || 'MOVING_AVERAGE');
      setEditUnitWeightKg(String(prod.unitWeightKg ?? 1));
    }
  }, [stockProducts, valuationProdId]);

  useEffect(() => {
    if (lcGrpoOptions.length === 0) {
      if (lcGrpoId) setLcGrpoId('');
      return;
    }
    if (!lcGrpoId || !lcGrpoOptions.some((g) => g.id === lcGrpoId)) {
      setLcGrpoId(lcGrpoOptions.find((g) => g.id === 'grpo_02')?.id || lcGrpoOptions[0].id);
    }
  }, [lcGrpoId, lcGrpoOptions]);

  const valuationSummaries = useMemo(
    () =>
      computeProductValuationSummary({
        products: state.products,
        costLayers: state.inventoryCostLayers || [],
        usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
        warehouseId: valuationWhId,
      }),
    [
      state.inventoryCostLayers,
      state.products,
      state.settings.defaultExchangeRateUsdIdr,
      valuationWhId,
    ]
  );

  const selectedValProduct = useMemo(
    () => stockProducts.find((p) => p.id === valuationProdId) || stockProducts[0],
    [stockProducts, valuationProdId]
  );

  const selectedValSummary = useMemo(
    () => valuationSummaries.find((v) => v.productId === selectedValProduct?.id),
    [selectedValProduct, valuationSummaries]
  );

  const selectedProductLayers = useMemo(() => {
    if (!selectedValProduct) return [];
    return (state.inventoryCostLayers || [])
      .filter(
        (l) =>
          l.productId === selectedValProduct.id &&
          (valuationWhId === 'ALL' || l.warehouseId === valuationWhId)
      )
      .sort((a, b) => (a.layerDate || '').localeCompare(b.layerDate || ''));
  }, [selectedValProduct, state.inventoryCostLayers, valuationWhId]);

  const selectedStockCard = useMemo(() => {
    if (!selectedValProduct) return null;
    return buildProductStockCard({
      product: selectedValProduct,
      warehouseId: valuationWhId,
      movements: state.stockMovements,
      costLayers: state.inventoryCostLayers || [],
      landedCosts: state.landedCosts || [],
      warehouses: state.warehouses,
      usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
    });
  }, [
    selectedValProduct,
    state.inventoryCostLayers,
    state.landedCosts,
    state.settings.defaultExchangeRateUsdIdr,
    state.stockMovements,
    state.warehouses,
    valuationWhId,
  ]);

  const totalWarehouseValuationIdr = useMemo(
    () => valuationSummaries.reduce((s, v) => s + v.totalInventoryValueIdr, 0),
    [valuationSummaries]
  );
  const totalCapitalizedLandedCostIdr = useMemo(
    () => valuationSummaries.reduce((s, v) => s + v.totalLandedCostIdr, 0),
    [valuationSummaries]
  );
  const totalActiveCostLayers = useMemo(
    () => valuationSummaries.reduce((s, v) => s + v.activeLayersCount, 0),
    [valuationSummaries]
  );

  const selectedLcGrpo = useMemo(
    () => lcGrpoOptions.find((g) => g.id === lcGrpoId) || lcGrpoOptions[0],
    [lcGrpoId, lcGrpoOptions]
  );

  const lcTotalChargeIdr = useMemo(() => {
    const customs = Math.max(0, Number(lcCustomsDuty) || 0);
    const freight = Math.max(0, Number(lcFreight) || 0);
    const insurance = Math.max(0, Number(lcInsurance) || 0);
    const other = Math.max(0, Number(lcOtherCharges) || 0);
    return Math.round((customs + freight + insurance + other) * 100) / 100;
  }, [lcCustomsDuty, lcFreight, lcInsurance, lcOtherCharges]);

  const lcPreviewAllocation = useMemo(() => {
    if (!selectedLcGrpo) {
      return { allocations: [], totalAllocatedIdr: 0 };
    }
    const fx =
      selectedLcGrpo.currency === 'IDR'
        ? 1
        : Math.max(
            1,
            Number(selectedLcGrpo.exchangeRate) || state.settings.defaultExchangeRateUsdIdr
          );
    return allocateLandedCostProportionally({
      landedCostId: 'lc_preview',
      method: lcMethod,
      totalLandedCostIdr: lcTotalChargeIdr,
      items: selectedLcGrpo.items
        .filter((it) => !it.isService && it.receivedQty > 0)
        .map((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          return {
            goodsReceiptItemId: it.id,
            productId: it.productId,
            sku: it.sku,
            productName: it.productName,
            warehouseId: selectedLcGrpo.warehouseId,
            qty: it.receivedQty,
            baseUnitCostIdr: convertToIdr(it.unitPrice, selectedLcGrpo.currency, fx),
            unitWeightKg: it.unitWeightKg ?? prod?.unitWeightKg ?? 1,
            existingLandedCostIdr: it.landedCostIdr ?? 0,
            isService: it.isService,
          };
        }),
    });
  }, [
    lcMethod,
    lcTotalChargeIdr,
    selectedLcGrpo,
    state.products,
    state.settings.defaultExchangeRateUsdIdr,
  ]);

  const lcJournalPreview = useMemo(() => {
    if (!selectedLcGrpo || lcTotalChargeIdr <= 0) return [];
    return buildAutoJournalPreviewForLandedCost({
      landedCost: {
        id: 'lc_preview',
        landedCostNumber: 'LC-PREVIEW',
        goodsReceiptId: selectedLcGrpo.id,
        goodsReceiptNumber: selectedLcGrpo.grpoNumber,
        vendorName: lcVendorName || 'Forwarder / EMKL',
        referenceBillNo: lcRefNo || '-',
        postingDate: lcPostingDate,
        allocationMethod: lcMethod,
        creditAccountType: lcCreditType,
        currency: 'IDR',
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        customsDutyIdr: Number(lcCustomsDuty) || 0,
        oceanFreightIdr: Number(lcFreight) || 0,
        insuranceIdr: Number(lcInsurance) || 0,
        otherChargesIdr: Number(lcOtherCharges) || 0,
        totalLandedCostIdr: lcTotalChargeIdr,
        charges: [],
        allocations: lcPreviewAllocation.allocations,
        status: 'Draft',
        isPosted: false,
        createdBy: currentUser?.uid || 'usr_preview',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      chartOfAccounts: state.chartOfAccounts,
      determination: state.glAccountDeterminations,
    });
  }, [
    currentUser?.uid,
    lcCreditType,
    lcCustomsDuty,
    lcFreight,
    lcInsurance,
    lcMethod,
    lcOtherCharges,
    lcPostingDate,
    lcPreviewAllocation.allocations,
    lcRefNo,
    lcTotalChargeIdr,
    lcVendorName,
    selectedLcGrpo,
    state.chartOfAccounts,
    state.glAccountDeterminations,
    state.settings.defaultExchangeRateUsdIdr,
  ]);

  const handleBarcodeDetected = (rawCode: string) => {
    const cleaned = rawCode.trim().toLowerCase();
    const matchedBatch = state.inventoryBatches.find(
      (b) =>
        (b.serialNumber && b.serialNumber.toLowerCase() === cleaned) ||
        b.batchNumber.toLowerCase() === cleaned
    );
    const matchedProduct =
      stockProducts.find((p) => p.sku.toLowerCase() === cleaned) ||
      (matchedBatch ? stockProducts.find((p) => p.id === matchedBatch.productId) : undefined) ||
      stockProducts.find(
        (p) => p.sku.toLowerCase().includes(cleaned) || p.name.toLowerCase().includes(cleaned)
      );

    if (!matchedProduct) {
      toast.error(`SKU / Batch "${rawCode}" tidak ditemukan di master produk.`);
      return;
    }

    if (scannerMode === 'lookup') {
      setSkuSearch(matchedProduct.sku);
      toast.success(`Produk ditemukan: ${matchedProduct.sku} — ${matchedProduct.name}`);
      return;
    }

    if (scannerMode === 'gr') {
      const matchedIdx = activeGrPo
        ? activeGrPo.items.findIndex((it) => it.productId === matchedProduct.id)
        : -1;
      if (activeGrPo && matchedIdx >= 0) {
        const poItem = activeGrPo.items[matchedIdx];
        const lineKey = `line_${matchedIdx}`;
        const maxRem = Math.max(0, poItem.qty - poItem.fulfilledQty);
        setGrQtys((prev) => {
          const curr = Number(prev[lineKey] ?? prev[matchedProduct.id] ?? 0) || 0;
          return { ...prev, [lineKey]: String(Math.min(maxRem, curr + 1)) };
        });
        toast.success(
          `Qty terima ${matchedProduct.sku} ditambah (+1) pada ${activeGrPo.poNumber}.`
        );
      } else {
        toast.info(`${matchedProduct.sku} tidak tercantum pada PO aktif saat ini.`);
      }
      return;
    }

    if (scannerMode === 'gi') {
      setGiProdId(matchedProduct.id);
      toast.success(`Produk Goods Issue dipilih: ${matchedProduct.sku} — ${matchedProduct.name}`);
      return;
    }

    if (scannerMode === 'opname') {
      setOpProdId(matchedProduct.id);
      toast.success(
        `Produk Stock Opname dipilih: ${matchedProduct.sku} — ${matchedProduct.name}`
      );
    }
  };

  const stockIds = useMemo(() => filteredStockProducts.map((p) => p.id), [filteredStockProducts]);
  const stockSelection = useBulkSelection(stockIds);
  const movementIds = useMemo(() => filteredMovements.map((m) => m.id), [filteredMovements]);
  const movementSelection = useBulkSelection(movementIds);
  const batchIds = useMemo(() => state.inventoryBatches.map((b) => b.id), [state.inventoryBatches]);
  const batchSelection = useBulkSelection(batchIds);

  const exportSelectedStock = (format: 'csv' | 'excel') => {
    const picked = stockSelection.pickSelected(stockProducts);
    if (picked.length === 0) return;
    const headers = [
      'SKU',
      'Produk',
      'Satuan',
      ...visibleWarehouses.map((w) => w.code),
      'Total',
      'Kebijakan Stok',
      'Lead Time (Hari)',
      'Min',
      'Maks',
      'Status',
    ];
    const rows = picked.map((p) => {
      const total = getTotalProductStock(p);
      const low = isLowStockProduct(p);
      const isIndent = isIndentNonStockProduct(p);
      const leadDays = getProductLeadTimeDays(p);
      return [
        p.sku,
        p.name,
        p.uomCode,
        ...visibleWarehouses.map((w) => p.warehouseStocks[w.id] ?? 0),
        total,
        isIndent ? 'Tidak Wajib Stok (Indent)' : 'Wajib Stok',
        leadDays,
        p.minStock,
        p.maxStock,
        isIndent ? `Indent · LT ${leadDays} hr` : low ? 'Low Stock' : 'Normal',
      ];
    });
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      exportTableToCsv(`Stok_Gudang_Terpilih_${stamp}`, headers, rows);
    } else {
      exportTableToExcel(
        `Stok_Gudang_Terpilih_${stamp}`,
        'Stok',
        rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]])))
      );
    }
    toast.success(`${picked.length} SKU stok diekspor ke ${format.toUpperCase()}.`);
  };

  const exportSelectedMovements = () => {
    const picked = movementSelection.pickSelected(state.stockMovements);
    if (picked.length === 0) return;
    exportTableToCsv(
      `Mutasi_Stok_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. Pergerakan', 'Tipe', 'SKU', 'Produk', 'Gudang', 'Perubahan', 'Stok Akhir', 'Catatan'],
      picked.map((m) => [
        m.movementNumber || '-',
        m.type || '-',
        m.productSku || '-',
        m.productName || '-',
        (m.targetWarehouseName
          ? `${m.warehouseName || '-'} -> ${m.targetWarehouseName}`
          : m.warehouseName) || '-',
        m.quantityDelta ?? 0,
        m.afterQty ?? 0,
        m.notes || '-',
      ])
    );
    toast.success(`${picked.length} riwayat mutasi stok diekspor ke CSV.`);
  };

  const exportSelectedBatches = () => {
    const picked = batchSelection.pickSelected(state.inventoryBatches);
    if (picked.length === 0) return;
    exportTableToCsv(
      `Batch_Serial_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      [
        'Batch',
        'Serial Number',
        'SKU',
        'Produk',
        'Gudang',
        'Qty',
        'Tgl Expired',
        'Garansi',
        'Status',
      ],
      picked.map((b) => [
        b.batchNumber,
        b.serialNumber || '-',
        b.productSku || '-',
        b.productName || b.productId,
        b.warehouseName || b.warehouseId,
        b.qty,
        b.expiryDate || '-',
        b.warrantyUntil || '-',
        b.status,
      ])
    );
    toast.success(`${picked.length} data batch/serial diekspor ke CSV.`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
          {tr('Inventory & Gudang', 'Inventory & Warehouse')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          {tr(
            'Pemantauan stok multi-gudang real-time, penerimaan PO, pengeluaran, mutasi antar gudang, dan stock opname.',
            'Real-time multi-warehouse stock monitoring, PO receiving, goods issue, inter-warehouse transfer, and stock opname.'
          )}
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {(() => {
          const primaryTab = resolvePrimarySubTab('inventory', activeTab) || 'stock';
          const lowStockCount = state.products.filter(
            (p) => p.active !== false && isLowStockProduct(p)
          ).length;
          const outOfStockCount = state.products.filter(
            (p) => p.active !== false && isLowStockProduct(p) && getTotalProductStock(p) <= 0
          ).length;
          const batchAlertTotal = batchAlerts.expired.length + batchAlerts.expiringSoon.length;
          const totalStockAlerts = lowStockCount + batchAlertTotal;

          return (
            <>
              <ModuleTabBar
                lang={lang}
                activeValue={primaryTab}
                onSelect={(val) => {
                  if (val === 'io') setActiveTab('gr');
                  else if (val === 'ops') setActiveTab('transfer');
                  else setActiveTab(val);
                }}
                items={[
                  {
                    value: 'stock',
                    label: tr('Stok', 'Stock'),
                    icon: Boxes,
                    badge:
                      totalStockAlerts > 0
                        ? {
                            count: totalStockAlerts,
                            tone:
                              outOfStockCount > 0 || batchAlerts.expired.length > 0
                                ? 'danger'
                                : 'warning',
                            tooltipId: `${lowStockCount} stok kritis/habis · ${batchAlertTotal} alert batch`,
                            tooltipEn: `${lowStockCount} low/out-of-stock · ${batchAlertTotal} batch alerts`,
                          }
                        : null,
                  },
                  {
                    value: 'io',
                    label: tr('Masuk / Keluar', 'In / Out'),
                    icon: ArrowDownUp,
                  },
                  {
                    value: 'ops',
                    label: tr('Transfer & Opname', 'Transfer & Opname'),
                    icon: ArrowLeftRight,
                  },
                  {
                    value: 'valuation',
                    label: tr('Kartu Stok & HPP', 'Stock Card & COGS'),
                    icon: ScrollText,
                  },
                  {
                    value: 'movements',
                    label: tr('Riwayat', 'History'),
                    icon: History,
                  },
                ]}
              />

              {primaryTab === 'stock' && (
                <SegmentedSubToggle
                  lang={lang}
                  value={activeTab === 'batches' ? 'batches' : 'stock'}
                  onChange={setActiveTab}
                  options={[
                    {
                      value: 'stock',
                      label: tr('Stok Real-Time', 'Real-Time Stock'),
                      badge:
                        lowStockCount > 0
                          ? {
                              count: lowStockCount,
                              tone: outOfStockCount > 0 ? 'danger' : 'warning',
                              tooltipId: `${lowStockCount} SKU stok kritis/habis`,
                              tooltipEn: `${lowStockCount} low/out-of-stock SKUs`,
                            }
                          : null,
                    },
                    {
                      value: 'batches',
                      label: tr('Batch & Expired', 'Batch & Expiry'),
                      badge:
                        batchAlertTotal > 0
                          ? {
                              count: batchAlertTotal,
                              tone: batchAlerts.expired.length > 0 ? 'danger' : 'warning',
                              tooltipId: `${batchAlerts.expired.length} kadaluarsa · ${batchAlerts.expiringSoon.length} segera expired`,
                              tooltipEn: `${batchAlerts.expired.length} expired · ${batchAlerts.expiringSoon.length} expiring soon`,
                            }
                          : null,
                    },
                  ]}
                />
              )}

              {primaryTab === 'io' && (
                <SegmentedSubToggle
                  lang={lang}
                  value={activeTab === 'gi' ? 'gi' : activeTab === 'wms-do' ? 'wms-do' : 'gr'}
                  onChange={setActiveTab}
                  options={[
                    { value: 'gr', label: tr('Goods Receipt (PO)', 'Goods Receipt (PO)') },
                    { value: 'gi', label: tr('Goods Issue', 'Goods Issue') },
                    { value: 'wms-do', label: tr('Surat Jalan Parsial', 'Partial Delivery') },
                  ]}
                />
              )}

              {primaryTab === 'ops' && (
                <SegmentedSubToggle
                  lang={lang}
                  value={
                    activeTab === 'opname'
                      ? 'opname'
                      : activeTab === 'wms-bins'
                      ? 'wms-bins'
                      : 'transfer'
                  }
                  onChange={setActiveTab}
                  options={[
                    { value: 'transfer', label: tr('Transfer Gudang', 'Warehouse Transfer') },
                    { value: 'opname', label: tr('Stock Opname', 'Stock Opname') },
                    { value: 'wms-bins', label: tr('Rak / Bin & Picking', 'Bins & Picking') },
                  ]}
                />
              )}

              {primaryTab === 'valuation' && (
                <SegmentedSubToggle
                  lang={lang}
                  value={activeTab === 'landed-cost' ? 'landed-cost' : 'valuation'}
                  onChange={setActiveTab}
                  options={[
                    { value: 'valuation', label: tr('Kartu Stok & HPP', 'Stock Card & COGS') },
                    { value: 'landed-cost', label: tr('Landed Cost', 'Landed Cost') },
                  ]}
                />
              )}
            </>
          );
        })()}

        <TabsContent value="stock">
          <RealTimeStockTable
            filteredStockProducts={filteredStockProducts}
            pagedStock={pagedStock}
            stockSelection={stockSelection}
            warehouses={state.warehouses}
            visibleWarehouses={visibleWarehouses}
            selectedWh={selectedWh}
            setSelectedWh={setSelectedWh}
            onlyInSelectedWh={onlyInSelectedWh}
            setOnlyInSelectedWh={setOnlyInSelectedWh}
            skuSearch={skuSearch}
            setSkuSearch={setSkuSearch}
            availabilityFilter={availabilityFilter}
            setAvailabilityFilter={setAvailabilityFilter}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            selectedBrand={selectedBrand}
            setSelectedBrand={setSelectedBrand}
            sortBy={sortBy}
            setSortBy={setSortBy}
            categoryOptions={categoryOptions}
            brandOptions={brandOptions}
            quickCounts={quickCounts}
            hasActiveFilters={hasActiveStockFilters}
            onResetFilters={resetStockFilters}
            reservedMap={reservedMap}
            warehouseReservedMap={warehouseReservedMap}
            settings={state.settings}
            onStockPageChange={setStockPage}
            onStockPageSizeChange={setStockPageSize}
            onOpenScannerLookup={() => {
              setScannerMode('lookup');
              setScannerOpen(true);
            }}
            onExportSelectedStock={exportSelectedStock}
            onOpenStockCard={(productId) => {
              setValuationProdId(productId);
              setActiveTab('valuation');
            }}
            onOpenDetailDrawer={openDetailDrawer}
          />
        </TabsContent>

        <TabsContent value="gr">
          <GoodsReceiptForm
            canReceive={canReceive}
            receivablePos={receivablePos}
            activeGrPo={activeGrPo}
            products={state.products}
            grQtys={grQtys}
            setGrQtys={setGrQtys}
            grNotes={grNotes}
            setGrNotes={setGrNotes}
            onSelectGrPo={(poId) => setGrPoId(poId)}
            onOpenScannerGr={() => {
              setScannerMode('gr');
              setScannerOpen(true);
            }}
            onReceiveGoodsFromPo={erp.receiveGoodsFromPo}
          />
        </TabsContent>

        <TabsContent value="gi">
          <GoodsIssueForm
            canInventory={canInventory}
            stockProducts={stockProducts}
            warehouses={state.warehouses}
            giProdId={giProdId}
            setGiProdId={setGiProdId}
            giWhId={giWhId}
            setGiWhId={setGiWhId}
            giQty={giQty}
            setGiQty={setGiQty}
            giNotes={giNotes}
            setGiNotes={setGiNotes}
            onOpenScannerGi={() => {
              setScannerMode('gi');
              setScannerOpen(true);
            }}
            onIssueGoods={erp.issueGoods}
          />
        </TabsContent>

        <TabsContent value="transfer">
          <WarehouseTransferForm
            canInventory={canInventory}
            stockProducts={stockProducts}
            warehouses={state.warehouses}
            trProdId={trProdId}
            setTrProdId={setTrProdId}
            trFromWh={trFromWh}
            setTrFromWh={setTrFromWh}
            trToWh={trToWh}
            setTrToWh={setTrToWh}
            trQty={trQty}
            setTrQty={setTrQty}
            trNotes={trNotes}
            setTrNotes={setTrNotes}
            onTransferStock={erp.transferStock}
          />
        </TabsContent>

        <TabsContent value="opname">
          <StockOpnameForm
            canInventory={canInventory}
            stockProducts={stockProducts}
            warehouses={state.warehouses}
            opProdId={opProdId}
            setOpProdId={setOpProdId}
            opWhId={opWhId}
            setOpWhId={setOpWhId}
            opCounted={opCounted}
            setOpCounted={setOpCounted}
            opNotes={opNotes}
            setOpNotes={setOpNotes}
            opProduct={opProduct}
            opSystemQty={opSystemQty}
            onOpenScannerOpname={() => {
              setScannerMode('opname');
              setScannerOpen(true);
            }}
            onRecordStockOpname={erp.recordStockOpname}
          />
        </TabsContent>

        <TabsContent value="movements">
          <StockMovementTable
            movPeriod={movPeriod}
            onMovPeriodChange={setMovPeriod}
            filteredMovements={filteredMovements}
            pagedMovements={pagedMovements}
            movementSelection={movementSelection}
            salesOrders={state.salesOrders}
            customers={state.customers}
            warehouses={state.warehouses}
            products={state.products}
            batches={state.inventoryBatches}
            settings={state.settings}
            canDeleteBatch={canDeleteBatch}
            onMovPageChange={setMovPage}
            onMovPageSizeChange={setMovPageSize}
            onExportSelectedMovements={exportSelectedMovements}
            onBulkDeleteStockMovements={erp.bulkDeleteStockMovements}
            onDeleteStockMovement={erp.deleteStockMovement}
            onOpenPrintPreview={openPrintPreview}
            onRequestDelete={setConfirmDelete}
          />
        </TabsContent>

        <TabsContent value="batches">
          <InventoryBatchTable
            inventoryBatches={state.inventoryBatches}
            batchAlerts={batchAlerts}
            pagedBatches={pagedBatches}
            batchSelection={batchSelection}
            stockProducts={stockProducts}
            warehouses={state.warehouses}
            canInventory={canInventory}
            canDeleteBatch={canDeleteBatch}
            batchModal={batchModal}
            setBatchModal={setBatchModal}
            onOpenBatchModal={openBatchModal}
            onBatchPageChange={setBatchPage}
            onBatchPageSizeChange={setBatchPageSize}
            onExportSelectedBatches={exportSelectedBatches}
            onBulkDeleteInventoryBatches={erp.bulkDeleteInventoryBatches}
            onDeleteInventoryBatch={erp.deleteInventoryBatch}
            onSaveInventoryBatch={erp.saveInventoryBatch}
            onRequestDelete={setConfirmDelete}
          />
        </TabsContent>

        <TabsContent value="valuation">
          <InventoryValuationTab
            stockProducts={stockProducts}
            warehouses={state.warehouses}
            canInventory={canInventory}
            valuationWhId={valuationWhId}
            setValuationWhId={setValuationWhId}
            setValuationProdId={setValuationProdId}
            selectedValProduct={selectedValProduct}
            selectedValSummary={selectedValSummary}
            selectedProductLayers={selectedProductLayers}
            selectedStockCard={selectedStockCard}
            totalWarehouseValuationIdr={totalWarehouseValuationIdr}
            totalCapitalizedLandedCostIdr={totalCapitalizedLandedCostIdr}
            totalActiveCostLayers={totalActiveCostLayers}
            editValMethod={editValMethod}
            setEditValMethod={setEditValMethod}
            editUnitWeightKg={editUnitWeightKg}
            setEditUnitWeightKg={setEditUnitWeightKg}
            isSavingValConfig={isSavingValConfig}
            setIsSavingValConfig={setIsSavingValConfig}
            onUpdateProductValuationMethod={erp.updateProductValuationMethod}
          />
        </TabsContent>

        <TabsContent value="landed-cost">
          <LandedCostTab
            canLandedCost={canLandedCost}
            landedCosts={state.landedCosts || []}
            lcGrpoOptions={lcGrpoOptions}
            selectedLcGrpo={selectedLcGrpo}
            setLcGrpoId={setLcGrpoId}
            lcPostingDate={lcPostingDate}
            setLcPostingDate={setLcPostingDate}
            lcMethod={lcMethod}
            setLcMethod={setLcMethod}
            lcCreditType={lcCreditType}
            setLcCreditType={setLcCreditType}
            lcVendorName={lcVendorName}
            setLcVendorName={setLcVendorName}
            lcRefNo={lcRefNo}
            setLcRefNo={setLcRefNo}
            lcCustomsDuty={lcCustomsDuty}
            setLcCustomsDuty={setLcCustomsDuty}
            lcFreight={lcFreight}
            setLcFreight={setLcFreight}
            lcInsurance={lcInsurance}
            setLcInsurance={setLcInsurance}
            lcOtherCharges={lcOtherCharges}
            setLcOtherCharges={setLcOtherCharges}
            lcNotes={lcNotes}
            setLcNotes={setLcNotes}
            isPostingLc={isPostingLc}
            setIsPostingLc={setIsPostingLc}
            lcTotalChargeIdr={lcTotalChargeIdr}
            lcPreviewAllocation={lcPreviewAllocation}
            lcJournalPreview={lcJournalPreview}
            onCreateAndPostLandedCost={erp.createAndPostLandedCost}
          />
        </TabsContent>

        <TabsContent value="wms-do">
          <WmsProPanel
            mode="delivery"
            state={state}
            canInventory={canInventory}
            onOpenScanner={() => {
              setScannerMode('lookup');
              setScannerOpen(true);
            }}
          />
        </TabsContent>

        <TabsContent value="wms-bins">
          <WmsProPanel
            mode="bins"
            state={state}
            canInventory={canInventory}
            onOpenScanner={() => {
              setScannerMode('lookup');
              setScannerOpen(true);
            }}
          />
        </TabsContent>
      </Tabs>

      {/* CONFIRM DELETE INVENTORY RECORD DIALOG */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmDelete?.title}</DialogTitle>
            <DialogDescription>{confirmDelete?.description}</DialogDescription>
          </DialogHeader>
          {confirmDelete && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs font-medium text-slate-800 dark:text-slate-200">
              {confirmDelete.detail}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDelete(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmDelete) return;
                setIsDeleting(true);
                try {
                  await confirmDelete.onConfirm();
                  setConfirmDelete(null);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />
    </div>
  );
}
