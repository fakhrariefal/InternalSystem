import {
  AlertTriangle,
  Anchor,
  ArrowLeftRight,
  Calculator,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Layers,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  Ship,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { usePrintDocument } from '../components/PrintableDocumentModal';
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
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  computeStockReservationMap,
  computeWarehouseStockReservationMap,
  filterByPeriodPreset,
  paginateItems,
  type TablePeriodPreset,
} from '../models/erpUpgrades';
import {
  allocateLandedCostProportionally,
  buildAutoJournalPreviewForLandedCost,
  buildProductStockCard,
  computeBatchAlerts,
  computeProductValuationSummary,
  convertToIdr,
  formatCurrency,
  getTotalProductStock,
  isLowStockProduct,
  isServiceOrderItem,
  validateBalancedJournalLines,
} from '../models/erpLogic';
import { buildSuratJalanPrintDoc } from '../models/printDocumentModel';
import { hasPermission } from '../models/rbac';
import type {
  GoodsReceipt,
  InventoryBatch,
  InventoryBatchStatus,
  InventoryValuationMethod,
  LandedCostAllocationMethod,
  LandedCostCreditAccountType,
} from '../models/types';
import {
  exportSuratJalanPdf,
  exportTableToCsv,
  exportTableToExcel,
} from '../services/exportService';

function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function InventoryView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const canInventory = hasPermission(currentUser?.role, 'inventory:write');
  const canReceive = hasPermission(currentUser?.role, 'po:receive');
  const canDeleteBatch = hasPermission(currentUser?.role, 'master:users');

  const { openDetailDrawer } = useUiPreferences();
  const [activeTab, setActiveTab] = useState('stock');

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
  const [skuSearch, setSkuSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<'lookup' | 'gr' | 'gi' | 'opname'>('lookup');
  const [movPeriod, setMovPeriod] = useState<TablePeriodPreset>('all');
  const [stockPage, setStockPage] = useState(1);
  const [stockPageSize, setStockPageSize] = useState(25);
  const [movPage, setMovPage] = useState(1);
  const [movPageSize, setMovPageSize] = useState(25);
  const [batchPage, setBatchPage] = useState(1);
  const [batchPageSize, setBatchPageSize] = useState(25);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Batch / Serial modal state
  const [batchModal, setBatchModal] = useState<{
    open: boolean;
    isNew: boolean;
    id?: string;
    productId: string;
    warehouseId: string;
    batchNumber: string;
    serialNumber: string;
    qty: string;
    warrantyUntil: string;
    expiryDate: string;
    status: InventoryBatchStatus;
    notes: string;
  }>({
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

  const filteredStockProducts = useMemo(() => {
    const q = debouncedSkuSearch.trim().toLowerCase();
    if (!q) return stockProducts;
    return stockProducts.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
    );
  }, [debouncedSkuSearch, stockProducts]);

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
    syncTrigger: state.stockMovements.length,
  });

  const pagedBatches = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'inventoryBatches',
    localItems: state.inventoryBatches,
    page: batchPage,
    pageSize: batchPageSize,
    syncTrigger: state.inventoryBatches.length,
  });

  useEffect(() => {
    setStockPage(1);
  }, [skuSearch, selectedWh]);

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
        toast.success(`Qty terima ${matchedProduct.sku} ditambah (+1) pada ${activeGrPo.poNumber}.`);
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
      toast.success(`Produk Stock Opname dipilih: ${matchedProduct.sku} — ${matchedProduct.name}`);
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
    const headers = ['SKU', 'Produk', 'Satuan', ...visibleWarehouses.map((w) => w.code), 'Total', 'Min', 'Maks', 'Status'];
    const rows = picked.map((p) => {
      const total = getTotalProductStock(p);
      const low = isLowStockProduct(p);
      return [
        p.sku,
        p.name,
        p.uomCode,
        ...visibleWarehouses.map((w) => p.warehouseStocks[w.id] ?? 0),
        total,
        p.minStock,
        p.maxStock,
        low ? 'Low Stock' : 'Normal',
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
        (m.targetWarehouseName ? `${m.warehouseName || '-'} -> ${m.targetWarehouseName}` : m.warehouseName) || '-',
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
      ['Batch', 'Serial Number', 'SKU', 'Produk', 'Gudang', 'Qty', 'Tgl Expired', 'Garansi', 'Status'],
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
        <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A]">
          {tr('Inventory & Gudang', 'Inventory & Warehouse')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600">
          {tr(
            'Pemantauan stok multi-gudang real-time, penerimaan PO, pengeluaran, mutasi antar gudang, dan stock opname.',
            'Real-time multi-warehouse stock monitoring, PO receiving, goods issue, inter-warehouse transfer, and stock opname.'
          )}
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="stock">{tr('Stok Real-Time', 'Real-Time Stock')}</TabsTrigger>
          <TabsTrigger value="valuation">{tr('Kartu Stok & HPP', 'Stock Card & COGS')}</TabsTrigger>
          <TabsTrigger value="landed-cost">
            Landed Cost ({(state.landedCosts || []).length})
          </TabsTrigger>
          <TabsTrigger value="gr">Goods Receipt (PO)</TabsTrigger>
          <TabsTrigger value="gi">Goods Issue</TabsTrigger>
          <TabsTrigger value="transfer">{tr('Transfer Gudang', 'Warehouse Transfer')}</TabsTrigger>
          <TabsTrigger value="opname">Stock Opname</TabsTrigger>
          <TabsTrigger value="batches">
            {tr('Serial, Batch & Expired', 'Serial, Batch & Expiry')} ({state.inventoryBatches.length})
          </TabsTrigger>
          <TabsTrigger value="movements">{tr('Riwayat', 'Movements')} ({state.stockMovements.length})</TabsTrigger>
        </TabsList>

        {/* REAL-TIME STOCK */}
        <TabsContent value="stock" className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl p-3.5">
            <div className="space-y-0.5">
              <span className="text-sm font-semibold text-[#0B1B3A] block">
                Posisi Stok Multi-Gudang &amp; ATP ({filteredStockProducts.length} SKU Fisik)
              </span>
              <span className="text-[11px] text-slate-500 block">
                Memisahkan stok fisik (On Hand), unit yang sudah dipesan SO aktif (Reserved), dan stok siap jual (ATP).
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-none sm:w-52">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  aria-label="Cari SKU atau nama produk"
                  placeholder="Cari SKU / Produk..."
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  className="pl-8 h-9 text-xs"
                />
              </div>
              <NativeSelect
                aria-label="Filter gudang"
                value={selectedWh}
                onChange={(e) => setSelectedWh(e.target.value)}
                className="w-full sm:w-52"
              >
                <option value="ALL">Semua Gudang ({state.warehouses.length})</option>
                {state.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setScannerMode('lookup');
                  setScannerOpen(true);
                }}
              >
                <QrCode className="h-3.5 w-3.5 text-[#1B5E99]" />
                Scan Barcode / QR
              </Button>
              <DensityToggleButton />
            </div>
          </div>

          {filteredStockProducts.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={stockSelection.allVisibleSelected}
                  indeterminate={stockSelection.someVisibleSelected}
                  onChange={stockSelection.toggleAllVisible}
                  ariaLabel="Pilih semua SKU stok"
                />
                <span>Pilih Semua ({filteredStockProducts.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={stockSelection.selectedCount}
            itemLabel="SKU stok"
            onClear={stockSelection.clearSelection}
            actions={[
              {
                id: 'export-stock-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: () => exportSelectedStock('csv'),
              },
              {
                id: 'export-stock-xlsx',
                label: 'Export Terpilih Excel',
                icon: <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />,
                variant: 'outline',
                onClick: () => exportSelectedStock('excel'),
              },
            ]}
          />

          {/* Mobile Stock Cards */}
          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {pagedStock.items.map((p) => {
              const total =
                selectedWh === 'ALL'
                  ? getTotalProductStock(p)
                  : p.warehouseStocks[selectedWh] ?? 0;
              const reserved =
                selectedWh === 'ALL'
                  ? reservedMap[p.id] ?? 0
                  : warehouseReservedMap[`${selectedWh}::${p.id}`] ?? 0;
              const atp = Math.max(0, total - reserved);
              const low = isLowStockProduct(p);
              return (
                <Card key={`m_stk_${p.id}`} className={stockSelection.isSelected(p.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
                  <CardContent className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <SelectCheckbox
                          checked={stockSelection.isSelected(p.id)}
                          onChange={() => stockSelection.toggleOne(p.id)}
                          ariaLabel={`Pilih stok ${p.name}`}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A]">{p.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {p.sku} · {p.uomCode}
                          </div>
                        </div>
                      </div>
                      <StatusLabel
                        status={low ? 'Low Stock' : 'Normal'}
                        tone={low ? 'danger' : 'success'}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] p-2.5">
                      {visibleWarehouses.map((w) => (
                        <div key={w.id}>
                          <span className="text-[10px] text-slate-500 block">{w.code}</span>
                          <span className="font-mono font-semibold text-[#0B1B3A] tabular-nums">
                            {p.warehouseStocks[w.id] ?? 0}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">On Hand</span>
                        <span className="font-mono font-semibold tabular-nums">{total}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Direservasi SO</span>
                        <span className="font-mono font-semibold text-amber-700 tabular-nums">{reserved}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 block">Tersedia (ATP)</span>
                        <span className="font-mono font-bold text-emerald-700 tabular-nums">
                          {atp} {p.uomCode}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100">
                      <div className="space-y-0.5">
                        <span className="text-slate-500 block">
                          HPP/Unit: <span className="font-mono font-semibold text-[#0B1B3A]">{formatCurrency(p.movingAvgCostIdr ?? convertToIdr(p.buyPrice, p.currency, state.settings.defaultExchangeRateUsdIdr), 'IDR')}</span>
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'Moving Avg'} · Min/Maks: <span className="font-mono">{p.minStock}/{p.maxStock}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setValuationProdId(p.id);
                            setActiveTab('valuation');
                          }}
                        >
                          Kartu Stok
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail stok ${p.sku}`}
                          onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                        >
                          Detail
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="md:hidden">
            <TablePaginationBar
              totalItems={pagedStock.totalItems}
              currentPage={pagedStock.currentPage}
              totalPages={pagedStock.totalPages}
              pageSize={pagedStock.pageSize}
              startIndex={pagedStock.startIndex}
              endIndex={pagedStock.endIndex}
              onPageChange={setStockPage}
              onPageSizeChange={setStockPageSize}
            />
          </div>

          {/* Desktop Stock Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto erp-table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={stockSelection.allVisibleSelected}
                        indeterminate={stockSelection.someVisibleSelected}
                        onChange={stockSelection.toggleAllVisible}
                        ariaLabel="Pilih semua SKU stok"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">SKU &amp; Produk</th>
                    {visibleWarehouses.map((w) => (
                      <th key={w.id} className="py-3 px-3 font-semibold text-right">
                        {w.code}
                      </th>
                    ))}
                    <th className="py-3 px-3 font-semibold text-right">On Hand</th>
                    <th className="py-3 px-3 font-semibold text-right">Direservasi</th>
                    <th className="py-3 px-3 font-semibold text-right">ATP Tersedia</th>
                    <th className="py-3 px-3 font-semibold text-right">HPP / Unit (IDR)</th>
                    <th className="py-3 px-3 font-semibold text-right">Min / Maks</th>
                    <th className="py-3 px-3 font-semibold">Alert</th>
                    <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedStock.items.map((p) => {
                    const total =
                      selectedWh === 'ALL'
                        ? getTotalProductStock(p)
                        : p.warehouseStocks[selectedWh] ?? 0;
                    const reserved =
                      selectedWh === 'ALL'
                        ? reservedMap[p.id] ?? 0
                        : warehouseReservedMap[`${selectedWh}::${p.id}`] ?? 0;
                    const atp = Math.max(0, total - reserved);
                    const low = isLowStockProduct(p);
                    const hppUnitIdr =
                      p.movingAvgCostIdr ??
                      convertToIdr(
                        p.buyPrice,
                        p.currency,
                        state.settings.defaultExchangeRateUsdIdr
                      );
                    return (
                      <tr key={p.id} className={stockSelection.isSelected(p.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={stockSelection.isSelected(p.id)}
                            onChange={() => stockSelection.toggleOne(p.id)}
                            ariaLabel={`Pilih stok ${p.name}`}
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{p.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {p.sku} · {p.uomCode} ·{' '}
                            <span className="text-[#154C7E] font-semibold">
                              {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'AVG'}
                            </span>
                          </div>
                        </td>
                        {visibleWarehouses.map((w) => (
                          <td key={w.id} className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {p.warehouseStocks[w.id] ?? 0}
                          </td>
                        ))}
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {total}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                          {reserved}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                          {atp}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0B1B3A]">
                          {formatCurrency(hppUnitIdr, 'IDR')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {p.minStock} / {p.maxStock}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusLabel
                            status={low ? 'Low Stock' : 'Normal'}
                            tone={low ? 'danger' : 'success'}
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setValuationProdId(p.id);
                              setActiveTab('valuation');
                            }}
                          >
                            Kartu Stok
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Detail stok ${p.sku}`}
                            onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                          >
                            Detail
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <TablePaginationBar
                totalItems={pagedStock.totalItems}
                currentPage={pagedStock.currentPage}
                totalPages={pagedStock.totalPages}
                pageSize={pagedStock.pageSize}
                startIndex={pagedStock.startIndex}
                endIndex={pagedStock.endIndex}
                onPageChange={setStockPage}
                onPageSizeChange={setStockPageSize}
              />
            </div>
          </Card>
        </TabsContent>

        {/* GOODS RECEIPT */}
        <TabsContent value="gr">
          <Card>
            <CardHeader>
              <CardTitle>Goods Receipt dari Purchase Order (Partial Receiving Didukung)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!canReceive ? (
                <p className="text-sm text-amber-700">
                  Hanya role Warehouse atau Direktur yang dapat memproses Goods Receipt.
                </p>
              ) : receivablePos.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Tidak ada Purchase Order berstatus Approved/Ordered/Partially Received saat ini.
                </p>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                    <div className="space-y-1 flex-1 max-w-md">
                      <Label htmlFor="inv-gr-po">Pilih Purchase Order</Label>
                      <NativeSelect
                        id="inv-gr-po"
                        value={activeGrPo?.id || ''}
                        onChange={(e) => {
                          setGrPoId(e.target.value);
                          setGrQtys({});
                        }}
                      >
                        {receivablePos.map((po) => (
                          <option key={po.id} value={po.id}>
                            {po.poNumber} — {po.supplierName} ({po.status})
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setScannerMode('gr');
                        setScannerOpen(true);
                      }}
                    >
                      <QrCode className="h-3.5 w-3.5 text-[#1B5E99]" />
                      Scan SKU Penerimaan
                    </Button>
                  </div>

                  {activeGrPo && (
                    <div className="space-y-4">
                      {/* Mobile GR Cards */}
                      <div className="space-y-2.5 md:hidden">
                        {activeGrPo.items.map((it, idx) => {
                          const lineKey = `line_${idx}`;
                          const rem = Math.max(0, it.qty - it.fulfilledQty);
                          const isSvc = isServiceOrderItem(it, state.products);
                          return (
                            <div
                              key={`m_gr_${lineKey}_${it.productId}`}
                              className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                            >
                              <div className="font-semibold text-[#0B1B3A] flex flex-wrap items-center gap-1.5">
                                <span>{it.sku} — {it.productName}</span>
                                {isSvc && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E]">
                                    Service / Non-Stok
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                                <div>
                                  <span className="text-slate-500 block">Dipesan</span>
                                  <span className="font-mono font-semibold">{it.qty}</span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">Diterima</span>
                                  <span className="font-mono font-semibold text-[#1B5E99]">
                                    {it.fulfilledQty}
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="text-slate-500 block">Sisa</span>
                                  <span className="font-mono font-semibold">{rem}</span>
                                </div>
                              </div>
                              <div className="space-y-1">
                                <Label className="text-[11px] text-slate-600">Qty Terima</Label>
                                <Input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={grQtys[lineKey] ?? grQtys[it.productId] ?? String(rem)}
                                  onChange={(e) => {
                                    const clean = sanitizeDigits(e.target.value);
                                    const clamped = clean ? String(Math.min(rem, Number(clean))) : '0';
                                    setGrQtys((prev) => ({
                                      ...prev,
                                      [lineKey]: clamped,
                                    }));
                                  }}
                                  className="text-right font-mono tabular-nums"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop GR Table */}
                      <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-3">Item</th>
                              <th className="py-2.5 px-3 text-right">Dipesan</th>
                              <th className="py-2.5 px-3 text-right">Sudah Diterima</th>
                              <th className="py-2.5 px-3 text-right">Sisa</th>
                              <th className="py-2.5 px-3 text-right">Qty Terima</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeGrPo.items.map((it, idx) => {
                              const lineKey = `line_${idx}`;
                              const rem = Math.max(0, it.qty - it.fulfilledQty);
                              const isSvc = isServiceOrderItem(it, state.products);
                              return (
                                <tr key={`${lineKey}_${it.productId}`}>
                                  <td className="py-2.5 px-3 font-medium">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{it.sku} — {it.productName}</span>
                                      {isSvc && (
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E]">
                                          Non-Stok
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{it.qty}</td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{it.fulfilledQty}</td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{rem}</td>
                                  <td className="py-2.5 px-3 text-right">
                                    <Input
                                      type="text"
                                      inputMode="numeric"
                                      pattern="[0-9]*"
                                      aria-label={`Qty terima ${it.sku} baris ${idx + 1}`}
                                      value={grQtys[lineKey] ?? grQtys[it.productId] ?? String(rem)}
                                      onChange={(e) => {
                                        const clean = sanitizeDigits(e.target.value);
                                        const clamped = clean ? String(Math.min(rem, Number(clean))) : '0';
                                        setGrQtys((prev) => ({
                                          ...prev,
                                          [lineKey]: clamped,
                                        }));
                                      }}
                                      className="h-9 w-24 ml-auto text-right font-mono tabular-nums"
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                        <div className="flex-1 space-y-1 w-full">
                          <Label htmlFor="gr-notes">Catatan Surat Jalan / Penerimaan</Label>
                          <Input
                            id="gr-notes"
                            placeholder="No. SJ / kondisi barang..."
                            value={grNotes}
                            onChange={(e) => setGrNotes(e.target.value)}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="accent"
                          className="w-full sm:w-auto"
                          onClick={async () => {
                            const map: Record<string, number> = {};
                            activeGrPo.items.forEach((it, idx) => {
                              const lineKey = `line_${idx}`;
                              const rem = Math.max(0, it.qty - it.fulfilledQty);
                              map[lineKey] = Number(grQtys[lineKey] ?? grQtys[it.productId] ?? rem) || 0;
                            });
                            await erp.receiveGoodsFromPo(activeGrPo.id, map, grNotes);
                            setGrQtys({});
                            setGrNotes('');
                          }}
                        >
                          <PackagePlus className="h-4 w-4" />
                          Catat Goods Receipt &amp; Buat AP
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* GOODS ISSUE */}
        <TabsContent value="gi">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle>Goods Issue (Pengeluaran Barang Manual)</CardTitle>
              {canInventory && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScannerMode('gi');
                    setScannerOpen(true);
                  }}
                >
                  <QrCode className="h-3.5 w-3.5 text-[#1B5E99]" />
                  Scan SKU Barang
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {!canInventory ? (
                <p className="text-sm text-amber-700">
                  Hanya role Warehouse atau Direktur yang dapat melakukan Goods Issue.
                </p>
              ) : (
                <form
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await erp.issueGoods({
                      productId: giProdId,
                      warehouseId: giWhId,
                      qty: Number(giQty),
                      notes: giNotes,
                    });
                    if (ok) setGiNotes('');
                  }}
                >
                  <div className="space-y-1">
                    <Label htmlFor="gi-prod">Produk</Label>
                    <NativeSelect id="gi-prod" value={giProdId} onChange={(e) => setGiProdId(e.target.value)}>
                      {stockProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="gi-wh">Gudang Sumber</Label>
                    <NativeSelect id="gi-wh" value={giWhId} onChange={(e) => setGiWhId(e.target.value)}>
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="gi-qty">Kuantitas Keluar</Label>
                    <Input
                      id="gi-qty"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={giQty}
                      onChange={(e) => setGiQty(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="gi-notes">Alasan / Referensi</Label>
                    <Input
                      id="gi-notes"
                      placeholder="Pemakaian proyek / sample..."
                      value={giNotes}
                      onChange={(e) => setGiNotes(e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Button type="submit" variant="default" className="w-full sm:w-auto">
                      <PackageMinus className="h-4 w-4" />
                      Proses Goods Issue
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TRANSFER ANTAR GUDANG */}
        <TabsContent value="transfer">
          <Card>
            <CardHeader>
              <CardTitle>Mutasi / Transfer Antar Gudang</CardTitle>
            </CardHeader>
            <CardContent>
              {!canInventory ? (
                <p className="text-sm text-amber-700">
                  Hanya role Warehouse atau Direktur yang dapat melakukan mutasi gudang.
                </p>
              ) : (
                <form
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await erp.transferStock({
                      productId: trProdId,
                      fromWarehouseId: trFromWh,
                      toWarehouseId: trToWh,
                      qty: Number(trQty),
                      notes: trNotes,
                    });
                    if (ok) setTrNotes('');
                  }}
                >
                  <div className="md:col-span-2 space-y-1">
                    <Label htmlFor="tr-prod">Produk</Label>
                    <NativeSelect id="tr-prod" value={trProdId} onChange={(e) => setTrProdId(e.target.value)}>
                      {stockProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tr-from">Dari Gudang</Label>
                    <NativeSelect id="tr-from" value={trFromWh} onChange={(e) => setTrFromWh(e.target.value)}>
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tr-to">Ke Gudang Tujuan</Label>
                    <NativeSelect id="tr-to" value={trToWh} onChange={(e) => setTrToWh(e.target.value)}>
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tr-qty">Kuantitas Transfer</Label>
                    <Input
                      id="tr-qty"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={trQty}
                      onChange={(e) => setTrQty(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tr-notes">Catatan Mutasi</Label>
                    <Input
                      id="tr-notes"
                      placeholder="Permintaan cabang..."
                      value={trNotes}
                      onChange={(e) => setTrNotes(e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Button type="submit" variant="accent" className="w-full sm:w-auto">
                      <ArrowLeftRight className="h-4 w-4" />
                      Proses Transfer Stok
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* STOCK OPNAME */}
        <TabsContent value="opname">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle>Stock Opname &amp; Penyesuaian (Adjustment)</CardTitle>
              {canInventory && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setScannerMode('opname');
                    setScannerOpen(true);
                  }}
                >
                  <QrCode className="h-3.5 w-3.5 text-[#1B5E99]" />
                  Scan SKU Opname
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {!canInventory ? (
                <p className="text-sm text-amber-700">
                  Hanya role Warehouse atau Direktur yang dapat mencatat Stock Opname.
                </p>
              ) : (
                <form
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await erp.recordStockOpname({
                      productId: opProdId,
                      warehouseId: opWhId,
                      countedQty: Number(opCounted),
                      notes: opNotes,
                    });
                    if (ok) setOpNotes('');
                  }}
                >
                  <div className="space-y-1">
                    <Label htmlFor="op-prod">Produk</Label>
                    <NativeSelect id="op-prod" value={opProdId} onChange={(e) => setOpProdId(e.target.value)}>
                      {stockProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="op-wh">Gudang</Label>
                    <NativeSelect id="op-wh" value={opWhId} onChange={(e) => setOpWhId(e.target.value)}>
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label>Stok Tercatat di Sistem</Label>
                    <div className="min-h-[44px] md:min-h-[40px] px-3 flex items-center rounded-lg border border-slate-200 bg-slate-50 font-mono text-sm tabular-nums">
                      {opSystemQty} {opProduct?.uomCode}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="op-counted">Hasil Hitung Fisik (Actual Qty)</Label>
                    <Input
                      id="op-counted"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={opCounted}
                      onChange={(e) => setOpCounted(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <Label htmlFor="op-notes">Keterangan Selisih Opname</Label>
                    <Input
                      id="op-notes"
                      placeholder="Barang rusak / hasil audit berkala..."
                      value={opNotes}
                      onChange={(e) => setOpNotes(e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Button type="submit" variant="default" className="w-full sm:w-auto">
                      <ClipboardCheck className="h-4 w-4" />
                      Simpan Adjustment Opname
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* STOCK MOVEMENTS HISTORY */}
        <TabsContent value="movements" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PeriodFilterChips value={movPeriod} onChange={setMovPeriod} />
            <DensityToggleButton />
          </div>

          {filteredMovements.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={movementSelection.allVisibleSelected}
                  indeterminate={movementSelection.someVisibleSelected}
                  onChange={movementSelection.toggleAllVisible}
                  ariaLabel="Pilih semua riwayat mutasi stok"
                />
                <span>Pilih Semua ({filteredMovements.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={movementSelection.selectedCount}
            itemLabel="mutasi stok"
            onClear={movementSelection.clearSelection}
            actions={[
              {
                id: 'export-mov-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedMovements,
              },
              ...(canDeleteBatch
                ? [
                    {
                      id: 'delete-mov-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${movementSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteStockMovements(Array.from(movementSelection.selectedIds));
                        movementSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Movements Cards */}
          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {pagedMovements.items.map((m) => {
              const linkedSo =
                m.type === 'GOODS_ISSUE'
                  ? state.salesOrders.find(
                      (s) => s.id === m.referenceId || s.soNumber === m.referenceNumber
                    )
                  : undefined;
              return (
                <Card key={`m_mov_${m.id}`} className={movementSelection.isSelected(m.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
                  <CardContent className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <SelectCheckbox
                          checked={movementSelection.isSelected(m.id)}
                          onChange={() => movementSelection.toggleOne(m.id)}
                          ariaLabel={`Pilih mutasi ${m.movementNumber}`}
                        />
                        <div className="font-mono font-bold text-[#0B1B3A] truncate">{m.movementNumber}</div>
                      </div>
                      <StatusLabel
                        status={m.type}
                        tone={
                          m.type === 'GOODS_RECEIPT'
                            ? 'success'
                            : m.type === 'GOODS_ISSUE'
                            ? 'warning'
                            : 'info'
                        }
                      />
                    </div>
                    <div>
                      <div className="font-semibold text-[#0B1B3A]">{m.productName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{m.productSku}</div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] p-2.5">
                      <div className="col-span-1">
                        <span className="text-[10px] text-slate-500 block">Perubahan</span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">Stok Akhir</span>
                        <span className="font-mono font-semibold tabular-nums text-[#0B1B3A]">
                          {m.afterQty}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 block">Gudang</span>
                        <span className="font-medium text-slate-700 truncate block">
                          {m.warehouseName}
                        </span>
                      </div>
                    </div>
                    {m.notes && <p className="text-[11px] text-slate-500">{m.notes}</p>}
                    {(linkedSo || canDeleteBatch) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {linkedSo && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Cetak Preview Surat Jalan ${m.movementNumber}`}
                            onClick={() => {
                              const cust = state.customers.find((c) => c.id === linkedSo.customerId);
                              const wh = state.warehouses.find((w) => w.id === m.warehouseId);
                              openPrintPreview(
                                buildSuratJalanPrintDoc(linkedSo, state.settings, cust, wh, m),
                                () => exportSuratJalanPdf(linkedSo, state.settings, cust, wh, m)
                              );
                            }}
                          >
                            <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                            Cetak Preview
                          </Button>
                        )}
                        {canDeleteBatch && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus riwayat stok ${m.movementNumber}`}
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Hapus Riwayat Pergerakan Stok?',
                                description: 'Catatan riwayat mutasi stok akan dihapus permanen.',
                                detail: `${m.movementNumber} · ${m.productName} (${m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta})`,
                                onConfirm: async () => {
                                  await erp.deleteStockMovement(m.id);
                                },
                              })
                            }
                            className="text-red-600 hover:bg-red-50 ml-auto"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="md:hidden">
            <TablePaginationBar
              totalItems={pagedMovements.totalItems}
              currentPage={pagedMovements.currentPage}
              totalPages={pagedMovements.totalPages}
              pageSize={pagedMovements.pageSize}
              startIndex={pagedMovements.startIndex}
              endIndex={pagedMovements.endIndex}
              onPageChange={setMovPage}
              onPageSizeChange={setMovPageSize}
            />
          </div>

          {/* Desktop Movements Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto erp-table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={movementSelection.allVisibleSelected}
                        indeterminate={movementSelection.someVisibleSelected}
                        onChange={movementSelection.toggleAllVisible}
                        ariaLabel="Pilih semua riwayat mutasi stok"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">No. Pergerakan</th>
                    <th className="py-3 px-3 font-semibold">Tipe</th>
                    <th className="py-3 px-3 font-semibold">Produk</th>
                    <th className="py-3 px-3 font-semibold">Gudang</th>
                    <th className="py-3 px-3 font-semibold text-right">Perubahan</th>
                    <th className="py-3 px-3 font-semibold text-right">Stok Akhir</th>
                    <th className="py-3 px-3 font-semibold">Catatan</th>
                    <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi &amp; Dokumen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedMovements.items.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Belum ada riwayat pergerakan stok gudang.
                      </td>
                    </tr>
                  )}
                  {pagedMovements.items.map((m) => {
                    const linkedSo =
                      m.type === 'GOODS_ISSUE'
                        ? state.salesOrders.find(
                            (s) => s.id === m.referenceId || s.soNumber === m.referenceNumber
                          )
                        : undefined;
                    return (
                      <tr key={m.id} className={movementSelection.isSelected(m.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={movementSelection.isSelected(m.id)}
                            onChange={() => movementSelection.toggleOne(m.id)}
                            ariaLabel={`Pilih mutasi ${m.movementNumber}`}
                          />
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {m.movementNumber}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusLabel
                            status={m.type}
                            tone={
                              m.type === 'GOODS_RECEIPT'
                                ? 'success'
                                : m.type === 'GOODS_ISSUE'
                                ? 'warning'
                                : 'info'
                            }
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{m.productName}</div>
                          <div className="text-[11px] font-mono text-slate-500">{m.productSku}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {m.warehouseName}
                          {m.targetWarehouseName ? ` → ${m.targetWarehouseName}` : ''}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                            m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.afterQty}</td>
                        <td className="py-2.5 px-3 text-slate-500">{m.notes || '-'}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                          {linkedSo && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Cetak Preview Surat Jalan ${m.movementNumber}`}
                              onClick={() => {
                                const cust = state.customers.find((c) => c.id === linkedSo.customerId);
                                const wh = state.warehouses.find((w) => w.id === m.warehouseId);
                                openPrintPreview(
                                  buildSuratJalanPrintDoc(linkedSo, state.settings, cust, wh, m),
                                  () => exportSuratJalanPdf(linkedSo, state.settings, cust, wh, m)
                                );
                              }}
                            >
                              <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                              Cetak Preview
                            </Button>
                          )}
                          {canDeleteBatch && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus riwayat stok ${m.movementNumber}`}
                              onClick={() =>
                                setConfirmDelete({
                                  title: 'Hapus Riwayat Pergerakan Stok?',
                                  description: 'Catatan riwayat mutasi stok akan dihapus permanen.',
                                  detail: `${m.movementNumber} · ${m.productName} (${m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta})`,
                                  onConfirm: async () => {
                                    await erp.deleteStockMovement(m.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {!linkedSo && !canDeleteBatch && <span className="text-slate-300">-</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <TablePaginationBar
                totalItems={pagedMovements.totalItems}
                currentPage={pagedMovements.currentPage}
                totalPages={pagedMovements.totalPages}
                pageSize={pagedMovements.pageSize}
                startIndex={pagedMovements.startIndex}
                endIndex={pagedMovements.endIndex}
                onPageChange={setMovPage}
                onPageSizeChange={setMovPageSize}
              />
            </div>
          </Card>
        </TabsContent>

        {/* SERIAL, BATCH & EXPIRY TRACKING */}
        <TabsContent value="batches" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card className="border-red-200 bg-red-50/40">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-red-700">Batch Kedaluwarsa</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-red-800">
                    {batchAlerts.expired.length}
                  </div>
                </div>
                <ShieldAlert className="h-5 w-5 text-red-600 shrink-0" />
              </CardContent>
            </Card>
            <Card className="border-amber-200 bg-amber-50/40">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-amber-800">Expired ≤ 60 Hari</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-amber-900">
                    {batchAlerts.expiringSoon.length}
                  </div>
                </div>
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              </CardContent>
            </Card>
            <Card className="border-[#BFD9EF] bg-[#EBF3FA]/50">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-[#154C7E]">Garansi Berakhir ≤ 60 Hari</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#0B1B3A]">
                    {batchAlerts.warrantyExpiringSoon.length}
                  </div>
                </div>
                <ClipboardCheck className="h-5 w-5 text-[#1B5E99] shrink-0" />
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3.5">
            <div>
              <div className="text-sm font-semibold text-[#0B1B3A]">
                Pelacakan Batch, Nomor Seri &amp; Masa Garansi / Kedaluwarsa (FEFO)
              </div>
              <div className="text-xs text-slate-500">
                Pantau masa garansi produk IT dan tanggal kedaluwarsa material Packaging / Safety / MRO.
              </div>
            </div>
            {canInventory && (
              <Button
                type="button"
                variant="accent"
                size="sm"
                onClick={() => openBatchModal()}
                className="w-full sm:w-auto shrink-0"
              >
                <Plus className="h-4 w-4" />
                Catat Batch / Serial
              </Button>
            )}
          </div>

          {state.inventoryBatches.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={batchSelection.allVisibleSelected}
                  indeterminate={batchSelection.someVisibleSelected}
                  onChange={batchSelection.toggleAllVisible}
                  ariaLabel="Pilih semua batch dan serial"
                />
                <span>Pilih Semua ({state.inventoryBatches.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={batchSelection.selectedCount}
            itemLabel="batch / serial"
            onClear={batchSelection.clearSelection}
            actions={[
              {
                id: 'export-batch-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedBatches,
              },
              ...(canDeleteBatch
                ? [
                    {
                      id: 'delete-batch-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${batchSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteInventoryBatches(Array.from(batchSelection.selectedIds));
                        batchSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Batch Cards */}
          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {pagedBatches.items.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  Belum ada catatan batch atau nomor seri.
                </CardContent>
              </Card>
            ) : (
              pagedBatches.items.map((bat) => {
                const isExpired = batchAlerts.expired.some((x) => x.id === bat.id);
                const isSoon = batchAlerts.expiringSoon.some((x) => x.id === bat.id);
                return (
                  <Card key={`m_bat_${bat.id}`} className={batchSelection.isSelected(bat.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
                    <CardContent className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <SelectCheckbox
                            checked={batchSelection.isSelected(bat.id)}
                            onChange={() => batchSelection.toggleOne(bat.id)}
                            ariaLabel={`Pilih batch ${bat.batchNumber}`}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-[#0B1B3A]">
                              Batch: {bat.batchNumber}
                            </div>
                            {bat.serialNumber && (
                              <div className="font-mono text-[11px] text-[#1B5E99]">
                                SN: {bat.serialNumber}
                              </div>
                            )}
                          </div>
                        </div>
                        <StatusLabel
                          status={isExpired ? 'Expired' : isSoon ? 'Segera Expired' : bat.status}
                          tone={
                            isExpired || bat.status === 'Expired' || bat.status === 'Quarantine'
                              ? 'danger'
                              : isSoon
                              ? 'warning'
                              : bat.status === 'Active'
                              ? 'success'
                              : 'neutral'
                          }
                        />
                      </div>
                      <div>
                        <div className="font-semibold text-[#0B1B3A]">{bat.productName || bat.productId}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {bat.productSku || '-'} · {bat.warehouseName || bat.warehouseId}
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] p-2.5 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Qty</span>
                          <span className="font-mono font-bold text-[#0B1B3A]">{bat.qty}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Expired</span>
                          <span className="font-mono">{bat.expiryDate || '-'}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">Garansi</span>
                          <span className="font-mono">{bat.warrantyUntil || '-'}</span>
                        </div>
                      </div>
                      {(canInventory || canDeleteBatch) && (
                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                          {canInventory && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openBatchModal(bat)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          )}
                          {canDeleteBatch && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setConfirmDelete({
                                  title: 'Hapus Catatan Batch / Serial?',
                                  description: 'Catatan batch & serial produk akan dihapus permanen.',
                                  detail: `${bat.batchNumber} · ${bat.productName || bat.productId}`,
                                  onConfirm: async () => {
                                    await erp.deleteInventoryBatch(bat.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          <div className="md:hidden">
            <TablePaginationBar
              totalItems={pagedBatches.totalItems}
              currentPage={pagedBatches.currentPage}
              totalPages={pagedBatches.totalPages}
              pageSize={pagedBatches.pageSize}
              startIndex={pagedBatches.startIndex}
              endIndex={pagedBatches.endIndex}
              onPageChange={setBatchPage}
              onPageSizeChange={setBatchPageSize}
            />
          </div>

          {/* Desktop Batch Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto erp-table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={batchSelection.allVisibleSelected}
                        indeterminate={batchSelection.someVisibleSelected}
                        onChange={batchSelection.toggleAllVisible}
                        ariaLabel="Pilih semua batch dan serial"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">Batch &amp; Serial</th>
                    <th className="py-3 px-3 font-semibold">SKU &amp; Produk</th>
                    <th className="py-3 px-3 font-semibold">Gudang</th>
                    <th className="py-3 px-3 font-semibold text-right">Qty</th>
                    <th className="py-3 px-3 font-semibold">Tgl Expired</th>
                    <th className="py-3 px-3 font-semibold">Garansi s/d</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedBatches.items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Belum ada data batch atau nomor seri.
                      </td>
                    </tr>
                  ) : (
                    pagedBatches.items.map((bat) => {
                      const isExpired = batchAlerts.expired.some((x) => x.id === bat.id);
                      const isSoon = batchAlerts.expiringSoon.some((x) => x.id === bat.id);
                      return (
                        <tr key={bat.id} className={batchSelection.isSelected(bat.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                          <td className="py-2.5 pl-4 pr-2">
                            <SelectCheckbox
                              checked={batchSelection.isSelected(bat.id)}
                              onChange={() => batchSelection.toggleOne(bat.id)}
                              ariaLabel={`Pilih batch ${bat.batchNumber}`}
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold text-[#0B1B3A]">{bat.batchNumber}</div>
                            {bat.serialNumber && (
                              <div className="font-mono text-[11px] text-[#1B5E99]">SN: {bat.serialNumber}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{bat.productName || bat.productId}</div>
                            <div className="font-mono text-[11px] text-slate-500">{bat.productSku || '-'}</div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{bat.warehouseName || bat.warehouseId}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {bat.qty}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {bat.expiryDate || '-'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {bat.warrantyUntil || '-'}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusLabel
                              status={isExpired ? 'Expired' : isSoon ? 'Segera Expired' : bat.status}
                              tone={
                                isExpired || bat.status === 'Expired' || bat.status === 'Quarantine'
                                  ? 'danger'
                                  : isSoon
                                  ? 'warning'
                                  : bat.status === 'Active'
                                  ? 'success'
                                  : 'neutral'
                              }
                            />
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                            {canInventory && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openBatchModal(bat)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                            )}
                            {canDeleteBatch && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus batch ${bat.batchNumber}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Catatan Batch / Serial?',
                                    description: 'Catatan batch & serial produk akan dihapus permanen.',
                                    detail: `${bat.batchNumber} · ${bat.productName || bat.productId}`,
                                    onConfirm: async () => {
                                      await erp.deleteInventoryBatch(bat.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:bg-red-50"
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
                totalItems={pagedBatches.totalItems}
                currentPage={pagedBatches.currentPage}
                totalPages={pagedBatches.totalPages}
                pageSize={pagedBatches.pageSize}
                startIndex={pagedBatches.startIndex}
                endIndex={pagedBatches.endIndex}
                onPageChange={setBatchPage}
                onPageSizeChange={setBatchPageSize}
              />
            </div>
          </Card>
        </TabsContent>

        {/* KARTU STOK & HPP VALUATION (FIFO / MOVING AVERAGE) */}
        <TabsContent value="valuation" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="border-slate-200 bg-white">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Total Nilai Persediaan ({valuationWhId === 'ALL' ? 'Semua Gudang' : 'Gudang Terpilih'})
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(totalWarehouseValuationIdr, 'IDR')}
                  </div>
                </div>
                <Calculator className="h-5 w-5 text-[#1B5E99] shrink-0" />
              </CardContent>
            </Card>
            <Card className="border-[#BFD9EF] bg-[#EBF3FA]/50">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-[#154C7E]">
                    Kapitalisasi Landed Cost Aktif
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(totalCapitalizedLandedCostIdr, 'IDR')}
                  </div>
                </div>
                <Ship className="h-5 w-5 text-[#1B5E99] shrink-0" />
              </CardContent>
            </Card>
            <Card className="border-slate-200 bg-white">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Cost Layer Aktif (Sisa Qty &gt; 0)
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                    {totalActiveCostLayers} Layer
                  </div>
                </div>
                <Layers className="h-5 w-5 text-emerald-700 shrink-0" />
              </CardContent>
            </Card>
            <Card className="border-amber-200 bg-[#FDF7E3]/60">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-[#8F670D]">
                    HPP Efektif ({selectedValProduct?.sku || '-'})
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(
                      selectedValSummary
                        ? selectedValSummary.valuationMethod === 'FIFO'
                          ? selectedValSummary.fifoNextUnitCostIdr
                          : selectedValSummary.movingAvgUnitCostIdr
                        : 0,
                      'IDR'
                    )}
                  </div>
                </div>
                <Anchor className="h-5 w-5 text-[#8F670D] shrink-0" />
              </CardContent>
            </Card>
          </div>

          {/* Filter & Valuation Method Editor */}
          <Card>
            <CardHeader>
              <CardTitle>Kartu Stok Lengkap, Lapisan HPP (Cost Layers) &amp; Konfigurasi Valuasi</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor="val-prod-select">Produk Fisik</Label>
                  <NativeSelect
                    id="val-prod-select"
                    value={selectedValProduct?.id || ''}
                    onChange={(e) => setValuationProdId(e.target.value)}
                  >
                    {stockProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor="val-wh-select">Filter Gudang</Label>
                  <NativeSelect
                    id="val-wh-select"
                    value={valuationWhId}
                    onChange={(e) => setValuationWhId(e.target.value)}
                  >
                    <option value="ALL">Semua Gudang ({state.warehouses.length})</option>
                    {state.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor="val-method-select">Metode Valuasi HPP</Label>
                  <NativeSelect
                    id="val-method-select"
                    disabled={!canInventory}
                    value={editValMethod}
                    onChange={(e) => setEditValMethod(e.target.value as InventoryValuationMethod)}
                  >
                    <option value="FIFO">FIFO (First-In First-Out)</option>
                    <option value="MOVING_AVERAGE">Moving Average (Rata-Rata)</option>
                  </NativeSelect>
                </div>
                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor="val-weight-input">Berat/Unit (Kg)</Label>
                  <Input
                    id="val-weight-input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    disabled={!canInventory}
                    value={editUnitWeightKg}
                    onChange={(e) => setEditUnitWeightKg(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="md:col-span-2 flex flex-wrap gap-2">
                  {canInventory && selectedValProduct && (
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      disabled={isSavingValConfig}
                      className="w-full"
                      onClick={async () => {
                        setIsSavingValConfig(true);
                        try {
                          await erp.updateProductValuationMethod(
                            selectedValProduct.id,
                            editValMethod,
                            Number(editUnitWeightKg) || 1
                          );
                        } finally {
                          setIsSavingValConfig(false);
                        }
                      }}
                    >
                      {isSavingValConfig ? 'Menyimpan...' : 'Simpan Valuasi'}
                    </Button>
                  )}
                </div>
              </div>

              {selectedValProduct && selectedStockCard && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl border border-slate-200 bg-[#F4F7FB] p-3 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 block">Metode Aktif</span>
                    <span className="font-semibold text-[#0B1B3A]">
                      {(selectedValProduct.valuationMethod || 'MOVING_AVERAGE') === 'FIFO'
                        ? 'FIFO (Layer Tertua)'
                        : 'Moving Average'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Qty Tersedia</span>
                    <span className="font-mono font-bold text-[#0B1B3A] tabular-nums">
                      {selectedValSummary?.onHandQty ?? 0} {selectedValProduct.uomCode}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">HPP Moving Avg</span>
                    <span className="font-mono font-semibold text-[#154C7E] tabular-nums">
                      {formatCurrency(selectedValSummary?.movingAvgUnitCostIdr ?? 0, 'IDR')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">HPP FIFO Layer Berikutnya</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatCurrency(selectedValSummary?.fifoNextUnitCostIdr ?? 0, 'IDR')}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1 sm:text-right">
                    <span className="text-[11px] text-slate-500 block">Nilai Persediaan SKU</span>
                    <span className="font-mono font-bold text-[#0B1B3A] tabular-nums">
                      {formatCurrency(selectedValSummary?.totalInventoryValueIdr ?? 0, 'IDR')}
                    </span>
                  </div>
                </div>
              )}

              {/* Active & Historical Cost Layers */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Lapisan Persediaan (Inventory Cost Layers &amp; Batch/Serial)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    {selectedProductLayers.length} layer tercatat untuk {selectedValProduct?.sku}
                  </span>
                </div>

                {/* Mobile Cost Layer Cards */}
                <div className="space-y-2.5 md:hidden">
                  {selectedProductLayers.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      Belum ada cost layer masuk untuk produk/gudang ini. Posting GRPO untuk membentuk layer biaya.
                    </div>
                  ) : (
                    selectedProductLayers.map((layer) => (
                      <div
                        key={`m_lay_${layer.id}`}
                        className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono font-bold text-[#0B1B3A]">
                              {layer.sourceDocumentNumber}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {layer.layerDate} · {layer.warehouseName || layer.warehouseId}
                            </div>
                          </div>
                          <StatusLabel
                            status={layer.remainingQty > 0 ? 'Aktif' : 'Habis'}
                            tone={layer.remainingQty > 0 ? 'success' : 'neutral'}
                          />
                        </div>
                        {(layer.batchNumber || layer.serialNumber || layer.expiryDate) && (
                          <div className="text-[11px] font-mono text-[#154C7E] bg-[#EBF3FA] rounded px-2 py-1">
                            {layer.batchNumber ? `Batch: ${layer.batchNumber}` : ''}
                            {layer.serialNumber ? ` · SN: ${layer.serialNumber}` : ''}
                            {layer.expiryDate ? ` · Exp: ${layer.expiryDate}` : ''}
                          </div>
                        )}
                        <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                          <div>
                            <span className="text-slate-500 block">Qty Sisa / Awal</span>
                            <span className="font-mono font-semibold">
                              {layer.remainingQty} / {layer.initialQty}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">HPP / Unit</span>
                            <span className="font-mono font-semibold text-[#0B1B3A]">
                              {formatCurrency(layer.unitCostIdr, 'IDR')}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-slate-500 block">Landed / Unit</span>
                            <span className="font-mono text-emerald-700">
                              +{formatCurrency(layer.landedUnitCostIdr, 'IDR')}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Cost Layer Table */}
                <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                        <th className="py-2.5 px-3 font-semibold">Sumber / GRPO</th>
                        <th className="py-2.5 px-3 font-semibold">Gudang</th>
                        <th className="py-2.5 px-3 font-semibold">Batch / Serial / Expired</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Qty Awal</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Qty Sisa</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Harga Beli (IDR)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Landed Cost / Unit</th>
                        <th className="py-2.5 px-3 font-semibold text-right">HPP Efektif / Unit</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Nilai Sisa (IDR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedProductLayers.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-6 text-center text-slate-500">
                            Belum ada inventory cost layer untuk produk/gudang yang dipilih.
                          </td>
                        </tr>
                      ) : (
                        selectedProductLayers.map((layer) => (
                          <tr key={layer.id} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3 font-mono text-slate-600">{layer.layerDate}</td>
                            <td className="py-2 px-3">
                              <div className="font-mono font-semibold text-[#0B1B3A]">
                                {layer.sourceDocumentNumber}
                              </div>
                              <div className="text-[10px] text-slate-500">{layer.sourceType}</div>
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {layer.warehouseName || layer.warehouseId}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                              {layer.batchNumber || layer.serialNumber || layer.expiryDate ? (
                                <div className="space-y-0.5">
                                  {layer.batchNumber && <div>Batch: {layer.batchNumber}</div>}
                                  {layer.serialNumber && (
                                    <div className="text-[#1B5E99]">SN: {layer.serialNumber}</div>
                                  )}
                                  {layer.expiryDate && (
                                    <div className="text-amber-700">Exp: {layer.expiryDate}</div>
                                  )}
                                </div>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {layer.initialQty}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">
                              {layer.remainingQty}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {formatCurrency(layer.baseUnitCostIdr, 'IDR')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                              +{formatCurrency(layer.landedUnitCostIdr, 'IDR')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A]">
                              {formatCurrency(layer.unitCostIdr, 'IDR')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#154C7E]">
                              {formatCurrency(layer.totalCostIdr, 'IDR')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Chronological Stock Card (Kartu Stok + Nilai HPP) */}
              {selectedValProduct && selectedStockCard && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Kartu Stok Kronologis &amp; Riwayat Valuasi HPP ({selectedValProduct.sku})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Saldo Awal: <span className="font-mono font-semibold">{selectedStockCard.openingQty}</span> unit (
                        {formatCurrency(selectedStockCard.openingValueIdr, 'IDR')}) → Saldo Akhir:{' '}
                        <span className="font-mono font-semibold">{selectedStockCard.closingQty}</span> unit (
                        {formatCurrency(selectedStockCard.closingValueIdr, 'IDR')})
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const headers = [
                            'Tanggal',
                            'No. Dokumen',
                            'Tipe Event',
                            'Gudang',
                            'Batch / SN',
                            'Masuk',
                            'Keluar',
                            'Saldo Qty',
                            'HPP/Unit (IDR)',
                            'Delta Nilai (IDR)',
                            'Saldo Nilai (IDR)',
                            'Catatan',
                          ];
                          const rows = selectedStockCard.rows.map((r) => [
                            r.date,
                            r.documentNumber,
                            r.eventType,
                            r.warehouseName,
                            [r.batchNumber, r.serialNumber, r.expiryDate].filter(Boolean).join(' / ') || '-',
                            r.qtyIn,
                            r.qtyOut,
                            r.runningQty,
                            r.unitCostIdr,
                            r.valueDeltaIdr,
                            r.runningValueIdr,
                            r.notes || '-',
                          ]);
                          exportTableToCsv(
                            `Kartu_Stok_${selectedValProduct.sku}_${new Date().toISOString().slice(0, 10)}`,
                            headers,
                            rows
                          );
                          toast.success(`Kartu Stok ${selectedValProduct.sku} diekspor ke CSV.`);
                        }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export CSV
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const sheetRows = selectedStockCard.rows.map((r) => ({
                            Tanggal: r.date,
                            'No. Dokumen': r.documentNumber,
                            'Tipe Event': r.eventType,
                            Gudang: r.warehouseName,
                            'Batch / SN':
                              [r.batchNumber, r.serialNumber, r.expiryDate]
                                .filter(Boolean)
                                .join(' / ') || '-',
                            Masuk: r.qtyIn,
                            Keluar: r.qtyOut,
                            'Saldo Qty': r.runningQty,
                            'HPP/Unit (IDR)': r.unitCostIdr,
                            'Delta Nilai (IDR)': r.valueDeltaIdr,
                            'Saldo Nilai (IDR)': r.runningValueIdr,
                            Catatan: r.notes || '-',
                          }));
                          exportTableToExcel(
                            `Kartu_Stok_${selectedValProduct.sku}_${new Date().toISOString().slice(0, 10)}`,
                            'Kartu Stok',
                            sheetRows
                          );
                          toast.success(`Kartu Stok ${selectedValProduct.sku} diekspor ke Excel.`);
                        }}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                        Export Excel
                      </Button>
                    </div>
                  </div>

                  {/* Mobile Stock Card Rows */}
                  <div className="space-y-2 md:hidden">
                    {selectedStockCard.rows.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                        Belum ada mutasi stok atau landed cost tercatat untuk SKU ini.
                      </div>
                    ) : (
                      selectedStockCard.rows.map((row) => (
                        <div
                          key={`m_sc_${row.id}`}
                          className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono font-bold text-[#0B1B3A]">
                                {row.documentNumber}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.date} · {row.warehouseName}
                              </div>
                            </div>
                            <StatusLabel
                              status={row.eventType}
                              tone={
                                row.eventType === 'GOODS_RECEIPT'
                                  ? 'success'
                                  : row.eventType === 'GOODS_ISSUE'
                                    ? 'warning'
                                    : row.eventType === 'LANDED_COST'
                                      ? 'info'
                                      : 'neutral'
                              }
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                            <div>
                              <span className="text-slate-500 block">In / Out</span>
                              <span className="font-mono font-semibold">
                                +{row.qtyIn} / -{row.qtyOut}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Saldo Qty</span>
                              <span className="font-mono font-bold text-[#0B1B3A]">
                                {row.runningQty}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-slate-500 block">HPP/Unit</span>
                              <span className="font-mono font-semibold">
                                {formatCurrency(row.unitCostIdr, 'IDR')}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-500">
                              Delta Nilai:{' '}
                              <span
                                className={`font-mono font-semibold ${
                                  row.valueDeltaIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {row.valueDeltaIdr >= 0 ? '+' : ''}
                                {formatCurrency(row.valueDeltaIdr, 'IDR')}
                              </span>
                            </span>
                            <span className="font-mono font-bold text-[#154C7E]">
                              Saldo: {formatCurrency(row.runningValueIdr, 'IDR')}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop Stock Card Table */}
                  <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto max-h-[420px]">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                          <th className="py-2.5 px-3 font-semibold">Dokumen</th>
                          <th className="py-2.5 px-3 font-semibold">Tipe</th>
                          <th className="py-2.5 px-3 font-semibold">Gudang &amp; Batch/SN</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Masuk</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Keluar</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Saldo Qty</th>
                          <th className="py-2.5 px-3 font-semibold text-right">HPP / Unit</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Delta Nilai</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Saldo Nilai (IDR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr className="bg-slate-50/70 font-medium text-slate-600">
                          <td colSpan={6} className="py-2 px-3">
                            Saldo Awal Sebelum Pergerakan Tercatat
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                            {selectedStockCard.openingQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">-</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">-</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                            {formatCurrency(selectedStockCard.openingValueIdr, 'IDR')}
                          </td>
                        </tr>
                        {selectedStockCard.rows.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="py-6 text-center text-slate-500">
                              Belum ada transaksi mutasi atau alokasi Landed Cost untuk produk ini.
                            </td>
                          </tr>
                        ) : (
                          selectedStockCard.rows.map((row) => (
                            <tr key={row.id} className="hover:bg-slate-50/70">
                              <td className="py-2 px-3 font-mono text-slate-600">{row.date}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-[#0B1B3A]">
                                {row.documentNumber}
                              </td>
                              <td className="py-2 px-3">
                                <StatusLabel
                                  status={row.eventType}
                                  tone={
                                    row.eventType === 'GOODS_RECEIPT'
                                      ? 'success'
                                      : row.eventType === 'GOODS_ISSUE'
                                        ? 'warning'
                                        : row.eventType === 'LANDED_COST'
                                          ? 'info'
                                          : 'neutral'
                                  }
                                />
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                <div>{row.warehouseName}</div>
                                {(row.batchNumber || row.serialNumber || row.expiryDate) && (
                                  <div className="font-mono text-[10px] text-[#154C7E]">
                                    {row.batchNumber ? `Batch: ${row.batchNumber}` : ''}
                                    {row.serialNumber ? ` · SN: ${row.serialNumber}` : ''}
                                    {row.expiryDate ? ` · Exp: ${row.expiryDate}` : ''}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                {row.qtyIn > 0 ? `+${row.qtyIn}` : '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 font-semibold">
                                {row.qtyOut > 0 ? `-${row.qtyOut}` : '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0B1B3A]">
                                {row.runningQty}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {formatCurrency(row.unitCostIdr, 'IDR')}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                                  row.valueDeltaIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {row.valueDeltaIdr >= 0 ? '+' : ''}
                                {formatCurrency(row.valueDeltaIdr, 'IDR')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#154C7E]">
                                {formatCurrency(row.runningValueIdr, 'IDR')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* LANDED COST (BEA MASUK, ONGKIR KAPAL/KONTAINER & ASURANSI) */}
        <TabsContent value="landed-cost" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle>Dokumen Landed Cost (Impor &amp; Antar-Pulau — SAP Business One)</CardTitle>
                <p className="text-xs text-slate-500 mt-1">
                  Bebankan Bea Masuk, Ongkos Kapal/Kontainer, Asuransi Kargo, dan Biaya Pelabuhan ke dokumen GRPO secara proporsional untuk memperbarui HPP aktual.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setLcCustomsDuty('3500000');
                  setLcFreight('2200000');
                  setLcInsurance('450000');
                  setLcOtherCharges('350000');
                  setLcNotes('Bea masuk PIB, freight kontainer LCL Singapura, dan asuransi kargo.');
                }}
              >
                <Ship className="h-3.5 w-3.5 text-[#1B5E99]" />
                Simulasi Biaya Impor
              </Button>
            </CardHeader>
            <CardContent>
              {!canLandedCost ? (
                <p className="text-sm text-amber-700">
                  Hanya role Warehouse, Finance, atau Direktur yang dapat memposting dokumen Landed Cost.
                </p>
              ) : lcGrpoOptions.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Belum ada dokumen GRPO / Goods Receipt fisik yang tersedia untuk dibebankan Landed Cost.
                </p>
              ) : (
                <form
                  className="space-y-5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!selectedLcGrpo) return;
                    setIsPostingLc(true);
                    try {
                      const ok = await erp.createAndPostLandedCost({
                        goodsReceiptId: selectedLcGrpo.id,
                        postingDate: lcPostingDate,
                        allocationMethod: lcMethod,
                        creditAccountType: lcCreditType,
                        vendorName: lcVendorName,
                        referenceNumber: lcRefNo,
                        customsDutyIdr: Number(lcCustomsDuty) || 0,
                        freightIdr: Number(lcFreight) || 0,
                        insuranceIdr: Number(lcInsurance) || 0,
                        otherChargesIdr: Number(lcOtherCharges) || 0,
                        notes: lcNotes,
                      });
                      if (ok) {
                        setLcCustomsDuty('0');
                        setLcFreight('0');
                        setLcInsurance('0');
                        setLcOtherCharges('0');
                        setLcNotes('');
                      }
                    } finally {
                      setIsPostingLc(false);
                    }
                  }}
                >
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    <div className="space-y-1">
                      <Label htmlFor="lc-grpo">Dokumen GRPO Referensi *</Label>
                      <NativeSelect
                        id="lc-grpo"
                        value={selectedLcGrpo?.id || ''}
                        onChange={(e) => setLcGrpoId(e.target.value)}
                      >
                        {lcGrpoOptions.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.grpoNumber} — {g.supplierName} ({g.currency})
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-posting-date">Tanggal Posting (Periode Akuntansi) *</Label>
                      <Input
                        id="lc-posting-date"
                        type="date"
                        required
                        value={lcPostingDate}
                        onChange={(e) => setLcPostingDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-method">Metode Alokasi Proporsional *</Label>
                      <NativeSelect
                        id="lc-method"
                        value={lcMethod}
                        onChange={(e) => setLcMethod(e.target.value as LandedCostAllocationMethod)}
                      >
                        <option value="VALUE">Nilai Barang (FOB / Nilai Beli IDR)</option>
                        <option value="WEIGHT">Berat Total Barang (Kg)</option>
                        <option value="QTY">Kuantitas Unit (Qty)</option>
                      </NativeSelect>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-credit-type">Akun Lawan Kredit (GL)</Label>
                      <NativeSelect
                        id="lc-credit-type"
                        value={lcCreditType}
                        onChange={(e) =>
                          setLcCreditType(e.target.value as LandedCostCreditAccountType)
                        }
                      >
                        <option value="AP">Hutang Forwarder / Bea Cukai (A/P 2101)</option>
                        <option value="CASH_BANK">Pembayaran Tunai / Transfer (Bank 1102)</option>
                        <option value="GRNI">Akrual Biaya Impor (GRNI 2102)</option>
                      </NativeSelect>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-vendor">Vendor Forwarder / EMKL / Bea Cukai</Label>
                      <Input
                        id="lc-vendor"
                        required
                        placeholder="PT Samudra Cargo / DJBC"
                        value={lcVendorName}
                        onChange={(e) => setLcVendorName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-ref">No. Referensi (PIB / B/L / Invoice EMKL)</Label>
                      <Input
                        id="lc-ref"
                        required
                        placeholder="PIB-2026-... / BL-..."
                        value={lcRefNo}
                        onChange={(e) => setLcRefNo(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Cost Components */}
                  <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                        Komponen Biaya Tambahan (IDR)
                      </span>
                      <span className="text-sm font-mono font-bold text-[#154C7E]">
                        Total Landed Cost: {formatCurrency(lcTotalChargeIdr, 'IDR')}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="lc-customs">Bea Masuk &amp; Pungutan Impor</Label>
                        <Input
                          id="lc-customs"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={lcCustomsDuty}
                          onChange={(e) => setLcCustomsDuty(sanitizeDigits(e.target.value) || '0')}
                          className="font-mono tabular-nums text-right bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="lc-freight">Ongkir Kapal / Kontainer / Trucking</Label>
                        <Input
                          id="lc-freight"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={lcFreight}
                          onChange={(e) => setLcFreight(sanitizeDigits(e.target.value) || '0')}
                          className="font-mono tabular-nums text-right bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="lc-insurance">Asuransi Kargo</Label>
                        <Input
                          id="lc-insurance"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={lcInsurance}
                          onChange={(e) => setLcInsurance(sanitizeDigits(e.target.value) || '0')}
                          className="font-mono tabular-nums text-right bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="lc-other">THC / Pelabuhan / Handling Lainnya</Label>
                        <Input
                          id="lc-other"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={lcOtherCharges}
                          onChange={(e) => setLcOtherCharges(sanitizeDigits(e.target.value) || '0')}
                          className="font-mono tabular-nums text-right bg-white"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="lc-notes">Catatan Pembebanan Biaya</Label>
                      <Input
                        id="lc-notes"
                        placeholder="Catatan B/L, nomor kontainer, atau rincian dokumen impor..."
                        value={lcNotes}
                        onChange={(e) => setLcNotes(e.target.value)}
                        className="bg-white"
                      />
                    </div>
                  </div>

                  {/* Live Proportional Allocation Preview */}
                  {selectedLcGrpo && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                          Pratinjau Alokasi Proporsional per Item ({selectedLcGrpo.grpoNumber})
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          Metode: {lcMethod === 'VALUE' ? 'Nilai Barang (IDR)' : lcMethod === 'WEIGHT' ? 'Berat (Kg)' : 'Kuantitas (Unit)'}
                        </span>
                      </div>

                      <div className="border border-slate-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-3 font-semibold">SKU &amp; Produk</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Total Berat</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Nilai Dasar (IDR)</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Rasio</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Alokasi Biaya</th>
                              <th className="py-2.5 px-3 font-semibold text-right">+HPP / Unit</th>
                              <th className="py-2.5 px-3 font-semibold text-right">HPP Baru / Unit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {lcPreviewAllocation.allocations.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-5 text-center text-slate-500">
                                  Masukkan nominal biaya (Bea Masuk / Ongkir / Asuransi / Lainnya) untuk melihat simulasi alokasi HPP.
                                </td>
                              </tr>
                            ) : (
                              lcPreviewAllocation.allocations.map((alloc) => (
                                <tr key={alloc.id}>
                                  <td className="py-2 px-3">
                                    <div className="font-medium text-slate-900">{alloc.productName}</div>
                                    <div className="font-mono text-[11px] text-slate-500">{alloc.sku}</div>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {alloc.qty}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {alloc.weightKg.toFixed(2)} Kg
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {formatCurrency(alloc.baseValueIdr, 'IDR')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-[#154C7E]">
                                    {(alloc.allocationRatio * 100).toFixed(2)}%
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                    +{formatCurrency(alloc.allocatedCostIdr, 'IDR')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                                    +{formatCurrency(alloc.allocatedUnitCostIdr, 'IDR')}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0B1B3A]">
                                    {formatCurrency(alloc.newUnitCostIdr, 'IDR')}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>

                      {lcJournalPreview.length > 0 && (
                        <div className="rounded-lg border border-[#BFD9EF] bg-[#EBF3FA]/60 p-3 text-xs space-y-1.5">
                          <div className="flex items-center justify-between font-semibold text-[#0B1B3A]">
                            <span>Pratinjau Jurnal Otomatis (GL Balanced Check)</span>
                            <StatusLabel
                              status={
                                validateBalancedJournalLines(lcJournalPreview).valid
                                  ? 'Balanced (Dr = Cr)'
                                  : 'Unbalanced'
                              }
                              tone={
                                validateBalancedJournalLines(lcJournalPreview).valid
                                  ? 'success'
                                  : 'danger'
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            {lcJournalPreview.map((jl, idx) => (
                              <div
                                key={`${jl.accountId}_${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                              >
                                <span className="text-slate-700">
                                  {jl.accountCode} — {jl.accountName}
                                </span>
                                <span>
                                  {jl.debitIdr > 0
                                    ? `Dr ${formatCurrency(jl.debitIdr, 'IDR')}`
                                    : `Cr ${formatCurrency(jl.creditIdr, 'IDR')}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      variant="accent"
                      disabled={isPostingLc || lcTotalChargeIdr <= 0}
                      className="w-full sm:w-auto"
                    >
                      <Ship className="h-4 w-4" />
                      {isPostingLc
                        ? 'Memposting & Menghitung HPP...'
                        : 'Posting Landed Cost & Recalculate HPP'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          {/* Posted Landed Costs History */}
          <Card>
            <CardHeader>
              <CardTitle>Riwayat Dokumen Landed Cost ({(state.landedCosts || []).length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {(state.landedCosts || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Belum ada dokumen Landed Cost yang diposting.
                </p>
              ) : (
                <div className="space-y-3">
                  {(state.landedCosts || []).map((lc) => (
                    <div
                      key={lc.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-[#0B1B3A]">
                              {lc.landedCostNumber}
                            </span>
                            <StatusLabel status={lc.status} tone="success" />
                            <StatusLabel
                              status={`Alokasi: ${lc.allocationMethod}`}
                              tone="info"
                            />
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            GRPO: <span className="font-mono font-semibold text-slate-700">{lc.goodsReceiptNumber}</span> ·{' '}
                            {lc.vendorName || '-'} · Ref: <span className="font-mono">{lc.referenceBillNo || '-'}</span> · Tgl: {lc.postingDate}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">Total Biaya Landed Cost</span>
                          <span className="font-mono text-sm font-bold text-[#154C7E]">
                            {formatCurrency(lc.totalLandedCostIdr, 'IDR')}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-[#F4F7FB] p-2.5 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Bea Masuk</span>
                          <span className="font-mono font-semibold">{formatCurrency(lc.customsDutyIdr, 'IDR')}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Freight / Kapal</span>
                          <span className="font-mono font-semibold">{formatCurrency(lc.oceanFreightIdr, 'IDR')}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Asuransi</span>
                          <span className="font-mono font-semibold">{formatCurrency(lc.insuranceIdr, 'IDR')}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Lainnya</span>
                          <span className="font-mono font-semibold">{formatCurrency(lc.otherChargesIdr, 'IDR')}</span>
                        </div>
                      </div>

                      {lc.allocations.length > 0 && (
                        <div className="border border-slate-200 rounded-lg overflow-x-auto">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="py-2 px-3 font-semibold">SKU &amp; Item</th>
                                <th className="py-2 px-3 font-semibold text-right">Qty</th>
                                <th className="py-2 px-3 font-semibold text-right">Rasio</th>
                                <th className="py-2 px-3 font-semibold text-right">Alokasi (IDR)</th>
                                <th className="py-2 px-3 font-semibold text-right">+HPP / Unit</th>
                                <th className="py-2 px-3 font-semibold text-right">HPP Baru / Unit</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {lc.allocations.map((al) => (
                                <tr key={al.id}>
                                  <td className="py-1.5 px-3">
                                    <span className="font-mono font-semibold text-[#0B1B3A]">{al.sku}</span> — {al.productName}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono">{al.qty}</td>
                                  <td className="py-1.5 px-3 text-right font-mono">
                                    {(al.allocationRatio * 100).toFixed(2)}%
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono text-emerald-700 font-semibold">
                                    +{formatCurrency(al.allocatedCostIdr, 'IDR')}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono text-emerald-700">
                                    +{formatCurrency(al.allocatedUnitCostIdr, 'IDR')}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-mono font-bold text-[#0B1B3A]">
                                    {formatCurrency(al.newUnitCostIdr, 'IDR')}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* BATCH / SERIAL MODAL */}
      <Dialog
        open={batchModal.open}
        onOpenChange={(open) => !open && setBatchModal((p) => ({ ...p, open: false }))}
      >
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>
              {batchModal.isNew ? 'Catat Batch / Nomor Seri Baru' : `Edit Batch ${batchModal.batchNumber}`}
            </DialogTitle>
            <DialogDescription>
              Kelola nomor batch, serial number perangkat, tanggal expired, dan masa garansi produk.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await erp.saveInventoryBatch({
                id: batchModal.id,
                isNew: batchModal.isNew,
                productId: batchModal.productId,
                warehouseId: batchModal.warehouseId,
                batchNumber: batchModal.batchNumber,
                serialNumber: batchModal.serialNumber || undefined,
                qty: Number(batchModal.qty) || 0,
                warrantyUntil: batchModal.warrantyUntil || undefined,
                expiryDate: batchModal.expiryDate || undefined,
                status: batchModal.status,
                notes: batchModal.notes || undefined,
              });
              if (ok) setBatchModal((p) => ({ ...p, open: false }));
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="bat-prod">Produk</Label>
                  <NativeSelect
                    id="bat-prod"
                    value={batchModal.productId}
                    onChange={(e) => setBatchModal((p) => ({ ...p, productId: e.target.value }))}
                  >
                    {stockProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-wh">Gudang</Label>
                  <NativeSelect
                    id="bat-wh"
                    value={batchModal.warehouseId}
                    onChange={(e) => setBatchModal((p) => ({ ...p, warehouseId: e.target.value }))}
                  >
                    {state.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-no">Nomor Batch *</Label>
                  <Input
                    id="bat-no"
                    required
                    placeholder="Contoh: BATCH-2026-11A"
                    value={batchModal.batchNumber}
                    onChange={(e) => setBatchModal((p) => ({ ...p, batchNumber: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-sn">Nomor Seri (Opsional)</Label>
                  <Input
                    id="bat-sn"
                    placeholder="SN-IT-..."
                    value={batchModal.serialNumber}
                    onChange={(e) => setBatchModal((p) => ({ ...p, serialNumber: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-qty">Kuantitas Batch</Label>
                  <Input
                    id="bat-qty"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={batchModal.qty}
                    onChange={(e) => setBatchModal((p) => ({ ...p, qty: sanitizeDigits(e.target.value) }))}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-status">Status Batch</Label>
                  <NativeSelect
                    id="bat-status"
                    value={batchModal.status}
                    onChange={(e) =>
                      setBatchModal((p) => ({ ...p, status: e.target.value as InventoryBatchStatus }))
                    }
                  >
                    <option value="Active">Active</option>
                    <option value="Quarantine">Quarantine</option>
                    <option value="Expired">Expired</option>
                    <option value="Depleted">Depleted</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-exp">Tanggal Expired (Opsional)</Label>
                  <Input
                    id="bat-exp"
                    type="date"
                    value={batchModal.expiryDate}
                    onChange={(e) => setBatchModal((p) => ({ ...p, expiryDate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-war">Garansi Berlaku s/d (Opsional)</Label>
                  <Input
                    id="bat-war"
                    type="date"
                    value={batchModal.warrantyUntil}
                    onChange={(e) => setBatchModal((p) => ({ ...p, warrantyUntil: e.target.value }))}
                  />
                </div>
              </div>
              <div className="border-t border-slate-100 pt-4 space-y-1.5">
                <Label htmlFor="bat-notes">Catatan Kondisi / Lokasi Rak</Label>
                <Textarea
                  id="bat-notes"
                  rows={3}
                  value={batchModal.notes}
                  onChange={(e) => setBatchModal((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
            </DialogBody>
            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBatchModal((p) => ({ ...p, open: false }))}
                >
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Batch
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* CONFIRM DELETE INVENTORY RECORD DIALOG */}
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
