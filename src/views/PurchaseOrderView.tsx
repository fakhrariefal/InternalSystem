import {
  Award,
  ClipboardList,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar } from '../components/SubMenuNav';
import { Button, Tabs, TabsContent } from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { ProcurementGovernancePanel } from '../features/purchasing/components/ProcurementGovernancePanel';
import { PurchaseConfirmDialogs } from '../features/purchasing/components/PurchaseConfirmDialogs';
import { PurchaseOrderDetailDrawer } from '../features/purchasing/components/PurchaseOrderDetailDrawer';
import { PurchaseOrderForm } from '../features/purchasing/components/PurchaseOrderForm';
import { PurchaseOrderTable } from '../features/purchasing/components/PurchaseOrderTable';
import { PurchaseReturnTab } from '../features/purchasing/components/PurchaseReturnTab';
import { PurchaseRfqTab } from '../features/purchasing/components/PurchaseRfqTab';
import type {
  DraftPoRow,
  PurchaseConfirmItemDeletePayload,
} from '../features/purchasing/components/purchasingShared';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { pickFresherRecordById } from '../lib/erpMutationBus';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { filterByPeriodPreset, type TablePeriodPreset } from '../models/erpUpgrades';
import {
  calculateOrderTotals,
  computeThreeWayMatchStatus,
  convertToIdr,
  DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
  findSeededDummyOrderTargets,
  getEffectiveTaxRatePercent,
  isCompanyPkp,
  requiresDirectorApproval,
  validateSupplierForPurchaseOrder,
} from '../models/erpLogic';
import {
  getDefaultPoDeliveryLocation,
  getDefaultPoIncoterm,
  getDefaultPurchaseOrderTerms,
  getDefaultRfqOpeningText,
  mapSupplierToPaymentTerm,
} from '../models/orderTerms';
import { hasPermission } from '../models/rbac';
import { createInitialSeedState } from '../models/seedData';
import type {
  CurrencyCode,
  PaymentTermOption,
  PurchaseOrder,
  VendorRfq,
} from '../models/types';
import { exportTableToCsv } from '../services/exportService';

export function PurchaseOrderView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const canCreate = hasPermission(currentUser?.role, 'po:create');
  const canApprove = hasPermission(currentUser?.role, 'po:approve');
  const canApproveDirector = hasPermission(currentUser?.role, 'director:approve');
  const canReceive = hasPermission(currentUser?.role, 'po:receive');
  const canClose = hasPermission(currentUser?.role, 'po:close');
  const canRfq = hasPermission(currentUser?.role, 'rfq:write');
  const canReturn = hasPermission(currentUser?.role, 'return:write');
  const canCompleteReturn = hasPermission(currentUser?.role, 'accounting:write');
  const canDelete = hasPermission(currentUser?.role, 'master:users');

  const rate = state.settings.defaultExchangeRateUsdIdr || 16250;
  const managerLimitIdr =
    state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR;

  const {
    openDetailDrawer,
    cloneTarget,
    clearCloneDraft,
    triggerCloneDraft,
    getModuleTab,
    setModuleTab,
    quickCreateIntent,
    clearQuickCreate,
  } = useUiPreferences();
  const activeTab = getModuleTab('purchasing', 'orders');
  const setActiveTab = (tab: string) => setModuleTab('purchasing', tab);
  const [poSearch, setPoSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [periodPreset, setPeriodPreset] = useState<TablePeriodPreset>('all');
  const [poPage, setPoPage] = useState(1);
  const [poPageSize, setPoPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [isSubmittingPo, setIsSubmittingPo] = useState(false);
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [confirmDeletePo, setConfirmDeletePo] = useState<PurchaseOrder | null>(null);
  const [confirmItemDelete, setConfirmItemDelete] =
    useState<PurchaseConfirmItemDeletePayload | null>(null);
  const [confirmDummyOpen, setConfirmDummyOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [receiveMode, setReceiveMode] = useState(false);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, string>>({});
  const [receiveNotes, setReceiveNotes] = useState('');

  // Create PO form
  const initialSupplier = state.suppliers[0];
  const initialWarehouse = state.warehouses[0];
  const initialSupTerm = mapSupplierToPaymentTerm(initialSupplier);
  const initialPoIncoterm = getDefaultPoIncoterm(initialSupplier);

  const [supplierId, setSupplierId] = useState(initialSupplier?.id || '');
  const [warehouseId, setWarehouseId] = useState(initialWarehouse?.id || '');
  const [currency, setCurrency] = useState<CurrencyCode>(initialSupplier?.defaultCurrency || 'IDR');
  const [expectedDate, setExpectedDate] = useState('2026-12-15');
  const [notes, setNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [poPaymentTerm, setPoPaymentTerm] = useState<PaymentTermOption>(initialSupTerm.paymentTerm);
  const [poPaymentTermCustom, setPoPaymentTermCustom] = useState(
    initialSupTerm.paymentTermCustom
  );
  const [poIncoterm, setPoIncoterm] = useState<string>(initialPoIncoterm);
  const [poDeliveryLocation, setPoDeliveryLocation] = useState<string>(
    getDefaultPoDeliveryLocation(initialPoIncoterm, initialSupplier, initialWarehouse, state.settings)
  );
  const [poTerms, setPoTerms] = useState<string>(getDefaultPurchaseOrderTerms());
  const [draftItems, setDraftItems] = useState<DraftPoRow[]>([
    {
      productId: state.products[0]?.id || '',
      qty: 10,
      unitPrice: state.products[0]?.buyPrice || 100000,
    },
  ]);

  const buildPoManualServiceRow = (): DraftPoRow => ({
    productId: `svc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    qty: 1,
    unitPrice: 0,
    isService: true,
    isManualService: true,
    productName: '',
    sku: 'SRV-MANUAL',
    uomCode: 'JASA',
  });

  // RFQ Create & Quote Dialogs
  const [rfqCreateOpen, setRfqCreateOpen] = useState(false);
  const [rfqTitle, setRfqTitle] = useState('');
  const [rfqWarehouseId, setRfqWarehouseId] = useState(state.warehouses[0]?.id || '');
  const [rfqDeadline, setRfqDeadline] = useState('2026-12-20');
  const [rfqOpeningText, setRfqOpeningText] = useState<string>(() =>
    getDefaultRfqOpeningText(state.settings.companyName)
  );
  const [rfqNotes, setRfqNotes] = useState('');
  const [rfqSupplierIds, setRfqSupplierIds] = useState<string[]>(
    state.suppliers.slice(0, 2).map((s) => s.id)
  );
  const [rfqItems, setRfqItems] = useState<
    Array<{ productId: string; qty: number; unitPrice: number }>
  >([
    {
      productId: state.products[0]?.id || '',
      qty: 10,
      unitPrice: state.products[0]?.buyPrice || 100000,
    },
  ]);

  const [quoteModalRfq, setQuoteModalRfq] = useState<VendorRfq | null>(null);
  const [quoteSupplierId, setQuoteSupplierId] = useState(state.suppliers[0]?.id || '');
  const [quoteCurrency, setQuoteCurrency] = useState<CurrencyCode>('IDR');
  const [quoteLeadDays, setQuoteLeadDays] = useState('5');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [quotePrices, setQuotePrices] = useState<Record<string, string>>({});

  // Purchase Return Dialog
  const [returnOpen, setReturnOpen] = useState(false);
  const [retPoId, setRetPoId] = useState('');
  const [retDate, setRetDate] = useState(new Date().toISOString().slice(0, 10));
  const [retReason, setRetReason] = useState('');
  const [retQtys, setRetQtys] = useState<Record<string, string>>({});

  const filteredPos = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    return state.purchaseOrders.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (!filterByPeriodPreset(p.createdAt, periodPreset)) return false;
      if (!q) return true;
      return (
        p.poNumber.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        p.warehouseName.toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [periodPreset, poSearch, state.purchaseOrders, statusFilter]);

  const pagedPos = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'purchaseOrders',
    localItems: filteredPos,
    page: poPage,
    pageSize: poPageSize,
    search: poSearch,
    status: statusFilter,
    periodPreset,
  });

  const selectedPo: PurchaseOrder | undefined = pickFresherRecordById(
    selectedPoId,
    state.purchaseOrders,
    pagedPos.items
  );

  useEffect(() => {
    setPoPage(1);
  }, [statusFilter, periodPreset, poSearch]);

  useEffect(() => {
    const firstSup = state.suppliers[0];
    const firstWh = state.warehouses[0];
    const firstProd = state.products[0];
    const activeSup = state.suppliers.find((s) => s.id === supplierId) || firstSup;
    const activeWh = state.warehouses.find((w) => w.id === warehouseId) || firstWh;

    if (!supplierId && firstSup) {
      setSupplierId(firstSup.id);
      setCurrency(firstSup.defaultCurrency);
      const mapped = mapSupplierToPaymentTerm(firstSup);
      setPoPaymentTerm(mapped.paymentTerm);
      setPoPaymentTermCustom(mapped.paymentTermCustom);
      const inc = getDefaultPoIncoterm(firstSup);
      setPoIncoterm(inc);
      setPoDeliveryLocation(
        getDefaultPoDeliveryLocation(inc, firstSup, activeWh, state.settings)
      );
    }
    if (!warehouseId && firstWh) {
      setWarehouseId(firstWh.id);
      if (!poDeliveryLocation.trim()) {
        setPoDeliveryLocation(
          getDefaultPoDeliveryLocation(poIncoterm, activeSup, firstWh, state.settings)
        );
      }
    }
    if (!poDeliveryLocation.trim() && (activeSup || activeWh)) {
      setPoDeliveryLocation(
        getDefaultPoDeliveryLocation(poIncoterm, activeSup, activeWh, state.settings)
      );
    }
    if (firstProd) {
      setDraftItems((prev) =>
        prev.map((row, idx) =>
          idx === 0 && !row.isManualService && !row.productId
            ? {
                ...row,
                productId: firstProd.id,
                unitPrice: firstProd.buyPrice || row.unitPrice,
                isService: Boolean(firstProd.isService),
                productName: firstProd.name,
                sku: firstProd.sku,
                uomCode: firstProd.uomCode,
              }
            : row
        )
      );
    }
    if (!rfqWarehouseId && firstWh) {
      setRfqWarehouseId(firstWh.id);
    }
  }, [
    poDeliveryLocation,
    poIncoterm,
    rfqWarehouseId,
    state.products,
    state.settings,
    state.suppliers,
    state.warehouses,
    supplierId,
    warehouseId,
  ]);

  useEffect(() => {
    if (!cloneTarget || cloneTarget.kind !== 'po') return;
    const src = state.purchaseOrders.find((p) => p.id === cloneTarget.sourceId);
    clearCloneDraft();
    if (!src) return;
    setActiveTab('orders');
    setSupplierId(src.supplierId);
    setWarehouseId(src.warehouseId);
    setCurrency(src.currency);
    setExpectedDate(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
    setNotes(src.notes || '');
    setDocFile(null);
    if (src.paymentTerm) setPoPaymentTerm(src.paymentTerm as PaymentTermOption);
    setPoPaymentTermCustom(src.paymentTermCustom || '');
    if (src.incoterm) setPoIncoterm(src.incoterm);
    if (src.deliveryLocation) setPoDeliveryLocation(src.deliveryLocation);
    if (src.termsAndConditions) setPoTerms(src.termsAndConditions);
    setDraftItems(
      src.items.map((it) => ({
        productId: it.productId,
        qty: it.qty,
        unitPrice: it.unitPrice,
        isService: it.isService,
        isManualService:
          it.productId === '__MANUAL_SERVICE__' || (!it.productId && Boolean(it.isService)),
        productName: it.productName,
        sku: it.sku,
        uomCode: it.uomCode,
      }))
    );
    setCreateOpen(true);
    toast.info(`Draft PO baru disalin dari ${src.poNumber}`);
  }, [clearCloneDraft, cloneTarget, state.purchaseOrders]);

  const purchaseReturns = useMemo(
    () => state.goodsReturns.filter((r) => r.returnType === 'PURCHASE_RETURN'),
    [state.goodsReturns]
  );

  const returnablePos = useMemo(
    () =>
      state.purchaseOrders.filter((p) =>
        ['Partially Received', 'Fully Received', 'Closed'].includes(p.status)
      ),
    [state.purchaseOrders]
  );

  const poIds = useMemo(() => filteredPos.map((p) => p.id), [filteredPos]);
  const poSelection = useBulkSelection(poIds);
  const rfqIds = useMemo(() => state.vendorRfqs.map((r) => r.id), [state.vendorRfqs]);
  const rfqSelection = useBulkSelection(rfqIds);
  const returnIds = useMemo(() => purchaseReturns.map((r) => r.id), [purchaseReturns]);
  const returnSelection = useBulkSelection(returnIds);

  const selectedPos = useMemo(
    () => poSelection.pickSelected(filteredPos),
    [filteredPos, poSelection]
  );
  const selectedSubmittedPoIds = useMemo(
    () => selectedPos.filter((p) => p.status === 'Submitted').map((p) => p.id),
    [selectedPos]
  );
  const selectedReturns = useMemo(
    () => returnSelection.pickSelected(purchaseReturns),
    [purchaseReturns, returnSelection]
  );
  const selectedPendingReturnIds = useMemo(
    () => selectedReturns.filter((r) => r.status === 'Pending').map((r) => r.id),
    [selectedReturns]
  );

  const exportSelectedPos = () => {
    if (selectedPos.length === 0) return;
    exportTableToCsv(
      `Purchase_Orders_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. PO', 'Supplier', 'Gudang', 'Target Kirim', 'Mata Uang', 'Total', 'Status'],
      selectedPos.map((p) => [
        p.poNumber || '-',
        p.supplierName || '-',
        p.warehouseName || '-',
        p.expectedDate || '-',
        p.currency || 'IDR',
        p.totalAmount ?? 0,
        p.status || '-',
      ])
    );
    toast.success(`${selectedPos.length} Purchase Order diekspor ke CSV.`);
  };

  const exportSelectedRfqs = () => {
    const picked = rfqSelection.pickSelected(state.vendorRfqs);
    if (picked.length === 0) return;
    exportTableToCsv(
      `Vendor_RFQ_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. RFQ', 'Judul', 'Gudang', 'Deadline', 'Penawaran Masuk', 'Status', 'PO Terbit'],
      picked.map((r) => [
        r.rfqNumber,
        r.title,
        r.warehouseName || r.warehouseId,
        r.deadlineDate,
        r.quotes.length,
        r.status,
        r.awardedPoNumber || '-',
      ])
    );
    toast.success(`${picked.length} Vendor RFQ diekspor ke CSV.`);
  };

  const exportSelectedReturns = () => {
    if (selectedReturns.length === 0) return;
    exportTableToCsv(
      `Retur_Pembelian_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. Retur', 'Ref PO', 'Supplier', 'Tanggal', 'Alasan', 'Mata Uang', 'Total', 'Status'],
      selectedReturns.map((r) => [
        r.returnNumber,
        r.referenceOrderNumber,
        r.counterpartyName,
        r.returnDate,
        r.reason,
        r.currency,
        r.totalAmount,
        r.status,
      ])
    );
    toast.success(`${selectedReturns.length} Retur Pembelian diekspor ke CSV.`);
  };

  const companyIsPkp = isCompanyPkp(state.settings);
  const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
  const previewTotals = calculateOrderTotals(draftItems, effectiveTaxRate);
  const selectedSupplier = state.suppliers.find((s) => s.id === supplierId);
  const previewTotalIdr = convertToIdr(previewTotals.totalAmount, currency, rate);
  const previewNeedsDirector = requiresDirectorApproval(previewTotalIdr, managerLimitIdr);
  const supplierEligibility = selectedSupplier
    ? validateSupplierForPurchaseOrder({
        supplier: selectedSupplier,
        totalAmountIdr: previewTotalIdr,
      })
    : { allowed: true };

  const openPoDetail = (po: PurchaseOrder, openGr: boolean = false) => {
    setSelectedPoId(po.id);
    setReceiveMode(openGr);
    const defaults: Record<string, string> = {};
    po.items.forEach((it, idx) => {
      defaults[`line_${idx}`] = String(Math.max(0, it.qty - it.fulfilledQty));
    });
    setReceiveQtys(defaults);
    setReceiveNotes('');
  };

  const dummyTargets = useMemo(
    () => findSeededDummyOrderTargets(state, createInitialSeedState()),
    [state]
  );

  const applyVendorDefaultsToPo = (
    supId: string,
    whId: string,
    overrideIncoterm?: string,
    resetTermsText: boolean = false
  ) => {
    const sup = state.suppliers.find((s) => s.id === supId);
    const wh = state.warehouses.find((w) => w.id === whId);
    if (sup) setCurrency(sup.defaultCurrency);
    const mappedTerm = mapSupplierToPaymentTerm(sup);
    setPoPaymentTerm(mappedTerm.paymentTerm);
    setPoPaymentTermCustom(mappedTerm.paymentTermCustom);
    const nextIncoterm = overrideIncoterm || getDefaultPoIncoterm(sup);
    setPoIncoterm(nextIncoterm);
    setPoDeliveryLocation(getDefaultPoDeliveryLocation(nextIncoterm, sup, wh, state.settings));
    if (resetTermsText) {
      setPoTerms(getDefaultPurchaseOrderTerms());
    }
  };

  const openCreateModal = () => {
    const initSupId = supplierId || state.suppliers[0]?.id || '';
    const initWhId = warehouseId || state.warehouses[0]?.id || '';
    if (!supplierId && initSupId) setSupplierId(initSupId);
    if (!warehouseId && initWhId) setWarehouseId(initWhId);
    setNotes('');
    setDocFile(null);
    setExpectedDate(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
    applyVendorDefaultsToPo(initSupId, initWhId, undefined, true);
    if ((!draftItems[0]?.productId || draftItems.length === 0) && state.products[0]) {
      setDraftItems([
        {
          productId: state.products[0].id,
          qty: 10,
          unitPrice: state.products[0].buyPrice || 100000,
        },
      ]);
    }
    setCreateOpen(true);
  };

  const openCreateModalRef = useRef(openCreateModal);
  openCreateModalRef.current = openCreateModal;

  useEffect(() => {
    if (!quickCreateIntent || quickCreateIntent.kind !== 'create_po') return;
    clearQuickCreate();
    setModuleTab('purchasing', 'orders');
    openCreateModalRef.current();
  }, [clearQuickCreate, quickCreateIntent, setModuleTab]);

  const openQuoteModal = (rfq: VendorRfq) => {
    setQuoteModalRfq(rfq);
    const defaultSup = rfq.invitedSupplierIds[0] || state.suppliers[0]?.id || '';
    setQuoteSupplierId(defaultSup);
    const sup = state.suppliers.find((s) => s.id === defaultSup);
    setQuoteCurrency(sup?.defaultCurrency || 'IDR');
    setQuoteLeadDays('5');
    setQuoteNotes('');
    const priceDefaults: Record<string, string> = {};
    rfq.items.forEach((it) => {
      priceDefaults[it.productId] = String(it.unitPrice || 0);
    });
    setQuotePrices(priceDefaults);
  };

  const openReturnCreateModal = () => {
    const firstPo = returnablePos[0] || state.purchaseOrders[0];
    setRetPoId(firstPo?.id || '');
    setRetDate(new Date().toISOString().slice(0, 10));
    setRetReason('');
    const initQtys: Record<string, string> = {};
    firstPo?.items.forEach((it) => {
      initQtys[it.productId] = '0';
    });
    setRetQtys(initQtys);
    setReturnOpen(true);
  };

  const activeRetPo = state.purchaseOrders.find((p) => p.id === retPoId);
  const selectedPoMatch = selectedPo
    ? computeThreeWayMatchStatus(selectedPo, state.invoices, rate)
    : null;
  const selectedPoTotalIdr = selectedPo
    ? convertToIdr(selectedPo.totalAmount, selectedPo.currency, selectedPo.exchangeRate || rate)
    : 0;
  const selectedPoNeedsDirector = selectedPo
    ? selectedPo.approvalTierRequired === 'Direktur' ||
      requiresDirectorApproval(selectedPoTotalIdr, managerLimitIdr)
    : false;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
            {tr('Pengadaan, RFQ & Retur Pembelian', 'Procurement, Vendor RFQ & Purchase Returns')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {tr(
              'Komparasi harga vendor (RFQ), approval bertingkat Manager/Direktur, 3-Way Matching, hingga retur ke supplier.',
              'Vendor RFQ price comparison, tiered Manager/Director approval, 3-Way Matching, and supplier returns.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDelete && dummyTargets.poIds.length > 0 && activeTab === 'orders' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDummyOpen(true)}
              className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-800 dark:hover:text-rose-200 whitespace-nowrap flex-1 sm:flex-none"
            >
              <Trash2 className="h-4 w-4" />
              {tr('Hapus Dummy', 'Remove Sample')} ({dummyTargets.poIds.length})
            </Button>
          )}
          {canRfq && activeTab === 'rfq' && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => {
                if (!rfqWarehouseId && state.warehouses[0]) setRfqWarehouseId(state.warehouses[0].id);
                setRfqOpeningText(getDefaultRfqOpeningText(state.settings.companyName));
                if ((!rfqItems[0]?.productId || rfqItems.length === 0) && state.products[0]) {
                  setRfqItems([
                    {
                      productId: state.products[0].id,
                      qty: 10,
                      unitPrice: state.products[0].buyPrice || 100000,
                    },
                  ]);
                }
                setRfqCreateOpen(true);
              }}
              className="flex-1 sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              {tr('Buat Vendor RFQ', 'Create Vendor RFQ')}
            </Button>
          )}
          {canReturn && activeTab === 'returns' && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={openReturnCreateModal}
              className="flex-1 sm:flex-none"
            >
              <RotateCcw className="h-4 w-4" />
              {tr('Buat Retur Pembelian', 'Create Purchase Return')}
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {(() => {
          const pendingPoCount = state.purchaseOrders.filter(
            (po) => po.status === 'Submitted'
          ).length;
          return (
            <ModuleTabBar
              lang={lang}
              activeValue={activeTab}
              onSelect={setActiveTab}
              items={[
                {
                  value: 'orders',
                  label: tr('Purchase Order', 'Purchase Orders'),
                  icon: ShoppingCart,
                  badge:
                    pendingPoCount > 0
                      ? {
                          count: pendingPoCount,
                          tone: 'warning',
                          tooltipId: `${pendingPoCount} PO menunggu approval`,
                          tooltipEn: `${pendingPoCount} PO awaiting approval`,
                        }
                      : null,
                },
                {
                  value: 'rfq',
                  label: tr('Vendor RFQ', 'Vendor RFQ'),
                  icon: FileSpreadsheet,
                },
                {
                  value: 'returns',
                  label: tr('Retur', 'Returns'),
                  icon: RotateCcw,
                },
                {
                  value: 'requisitions',
                  label: tr('PR Internal', 'Requisitions'),
                  icon: ClipboardList,
                },
                {
                  value: 'vendor-score',
                  label: tr('Skor Supplier', 'Vendor Score'),
                  icon: Award,
                },
              ]}
            />
          );
        })()}

        <TabsContent value="orders" className="space-y-4">
          <PurchaseOrderTable
            purchaseOrders={state.purchaseOrders}
            invoices={state.invoices}
            journalEntries={state.journalEntries}
            suppliers={state.suppliers}
            warehouses={state.warehouses}
            settings={state.settings}
            rate={rate}
            managerLimitIdr={managerLimitIdr}
            poSearch={poSearch}
            onPoSearchChange={setPoSearch}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            periodPreset={periodPreset}
            onPeriodPresetChange={setPeriodPreset}
            filteredPos={filteredPos}
            pagedPos={pagedPos}
            poSelection={poSelection}
            selectedSubmittedPoIds={selectedSubmittedPoIds}
            canCreate={canCreate}
            canApprove={canApprove}
            canReceive={canReceive}
            canDelete={canDelete}
            onPoPageChange={setPoPage}
            onPoPageSizeChange={setPoPageSize}
            onSyncMissingPoApInvoices={erp.syncMissingPoApInvoices}
            onExportSelectedPos={exportSelectedPos}
            onBulkApprovePurchaseOrders={erp.bulkApprovePurchaseOrders}
            onBulkDeletePurchaseOrders={erp.bulkDeletePurchaseOrders}
            onOpenPoDetail={openPoDetail}
            onOpenDetailDrawer={openDetailDrawer}
            onCloneDraft={triggerCloneDraft}
            onOpenPrintPreview={openPrintPreview}
            onRequestDeletePo={setConfirmDeletePo}
            hasActiveFilter={
              statusFilter !== 'ALL' || periodPreset !== 'all' || Boolean(poSearch.trim())
            }
            onCreatePo={openCreateModal}
            onResetFilter={() => {
              setPoSearch('');
              setStatusFilter('ALL');
              setPeriodPreset('all');
              setPoPage(1);
            }}
          />
        </TabsContent>

        <TabsContent value="rfq" className="space-y-4">
          <PurchaseRfqTab
            vendorRfqs={state.vendorRfqs}
            suppliers={state.suppliers}
            warehouses={state.warehouses}
            products={state.products}
            settings={state.settings}
            rate={rate}
            canCreate={canCreate}
            canRfq={canRfq}
            canDelete={canDelete}
            rfqSelection={rfqSelection}
            onExportSelectedRfqs={exportSelectedRfqs}
            onBulkDeleteVendorRfqs={erp.bulkDeleteVendorRfqs}
            onDeleteVendorRfq={erp.deleteVendorRfq}
            onAwardRfqToPo={erp.awardRfqToPo}
            onOpenPrintPreview={openPrintPreview}
            onOpenQuoteModal={openQuoteModal}
            onRequestItemDelete={setConfirmItemDelete}
            rfqCreateOpen={rfqCreateOpen}
            setRfqCreateOpen={setRfqCreateOpen}
            rfqTitle={rfqTitle}
            setRfqTitle={setRfqTitle}
            rfqWarehouseId={rfqWarehouseId}
            setRfqWarehouseId={setRfqWarehouseId}
            rfqDeadline={rfqDeadline}
            setRfqDeadline={setRfqDeadline}
            rfqOpeningText={rfqOpeningText}
            setRfqOpeningText={setRfqOpeningText}
            rfqNotes={rfqNotes}
            setRfqNotes={setRfqNotes}
            rfqSupplierIds={rfqSupplierIds}
            setRfqSupplierIds={setRfqSupplierIds}
            rfqItems={rfqItems}
            setRfqItems={setRfqItems}
            onSaveVendorRfq={erp.saveVendorRfq}
            quoteModalRfq={quoteModalRfq}
            setQuoteModalRfq={setQuoteModalRfq}
            quoteSupplierId={quoteSupplierId}
            setQuoteSupplierId={setQuoteSupplierId}
            quoteCurrency={quoteCurrency}
            setQuoteCurrency={setQuoteCurrency}
            quoteLeadDays={quoteLeadDays}
            setQuoteLeadDays={setQuoteLeadDays}
            quoteNotes={quoteNotes}
            setQuoteNotes={setQuoteNotes}
            quotePrices={quotePrices}
            setQuotePrices={setQuotePrices}
            onSubmitVendorRfqQuote={erp.submitVendorRfqQuote}
          />
        </TabsContent>

        <TabsContent value="returns" className="space-y-4">
          <PurchaseReturnTab
            purchaseReturns={purchaseReturns}
            returnablePos={returnablePos}
            allPurchaseOrders={state.purchaseOrders}
            canCompleteReturn={canCompleteReturn}
            canReturn={canReturn}
            canDelete={canDelete}
            returnSelection={returnSelection}
            selectedPendingReturnIds={selectedPendingReturnIds}
            onExportSelectedReturns={exportSelectedReturns}
            onCompleteGoodsReturn={erp.completeGoodsReturn}
            onCancelGoodsReturn={erp.cancelGoodsReturn}
            onBulkCompleteGoodsReturns={erp.bulkCompleteGoodsReturns}
            onBulkCancelGoodsReturns={erp.bulkCancelGoodsReturns}
            onDeleteGoodsReturn={erp.deleteGoodsReturn}
            onBulkDeleteGoodsReturns={erp.bulkDeleteGoodsReturns}
            onRequestItemDelete={setConfirmItemDelete}
            returnOpen={returnOpen}
            setReturnOpen={setReturnOpen}
            retPoId={retPoId}
            setRetPoId={setRetPoId}
            retDate={retDate}
            setRetDate={setRetDate}
            retReason={retReason}
            setRetReason={setRetReason}
            retQtys={retQtys}
            setRetQtys={setRetQtys}
            activeRetPo={activeRetPo}
            onSaveGoodsReturn={erp.saveGoodsReturn}
          />
        </TabsContent>

        <TabsContent value="requisitions" className="space-y-4">
          <ProcurementGovernancePanel
            activeSection="requisitions"
            state={state}
            currentUserName={currentUser?.displayName}
            canCreatePo={canCreate}
            canApprovePo={canApprove}
            onCreateDraftPo={erp.createPurchaseOrder}
          />
        </TabsContent>

        <TabsContent value="vendor-score" className="space-y-4">
          <ProcurementGovernancePanel
            activeSection="vendor-score"
            state={state}
            currentUserName={currentUser?.displayName}
            canCreatePo={canCreate}
            canApprovePo={canApprove}
            onCreateDraftPo={erp.createPurchaseOrder}
          />
        </TabsContent>
      </Tabs>

      <PurchaseOrderForm
        open={createOpen}
        onOpenChange={setCreateOpen}
        suppliers={state.suppliers}
        warehouses={state.warehouses}
        products={state.products}
        settings={state.settings}
        supplierId={supplierId}
        setSupplierId={setSupplierId}
        warehouseId={warehouseId}
        setWarehouseId={setWarehouseId}
        currency={currency}
        setCurrency={setCurrency}
        expectedDate={expectedDate}
        setExpectedDate={setExpectedDate}
        notes={notes}
        setNotes={setNotes}
        docFile={docFile}
        setDocFile={setDocFile}
        poPaymentTerm={poPaymentTerm}
        setPoPaymentTerm={setPoPaymentTerm}
        poPaymentTermCustom={poPaymentTermCustom}
        setPoPaymentTermCustom={setPoPaymentTermCustom}
        poIncoterm={poIncoterm}
        setPoIncoterm={setPoIncoterm}
        poDeliveryLocation={poDeliveryLocation}
        setPoDeliveryLocation={setPoDeliveryLocation}
        poTerms={poTerms}
        setPoTerms={setPoTerms}
        draftItems={draftItems}
        setDraftItems={setDraftItems}
        isSubmittingPo={isSubmittingPo}
        setIsSubmittingPo={setIsSubmittingPo}
        selectedSupplier={selectedSupplier}
        managerLimitIdr={managerLimitIdr}
        previewTotals={previewTotals}
        previewTotalIdr={previewTotalIdr}
        previewNeedsDirector={previewNeedsDirector}
        supplierEligibility={supplierEligibility}
        companyIsPkp={companyIsPkp}
        effectiveTaxRate={effectiveTaxRate}
        applyVendorDefaultsToPo={applyVendorDefaultsToPo}
        buildPoManualServiceRow={buildPoManualServiceRow}
        onCreatePurchaseOrder={erp.createPurchaseOrder}
      />

      <PurchaseOrderDetailDrawer
        selectedPo={selectedPo}
        selectedPoMatch={selectedPoMatch}
        selectedPoTotalIdr={selectedPoTotalIdr}
        selectedPoNeedsDirector={selectedPoNeedsDirector}
        managerLimitIdr={managerLimitIdr}
        products={state.products}
        suppliers={state.suppliers}
        warehouses={state.warehouses}
        settings={state.settings}
        canCreate={canCreate}
        canApprove={canApprove}
        canApproveDirector={canApproveDirector}
        canReceive={canReceive}
        canClose={canClose}
        canDelete={canDelete}
        receiveMode={receiveMode}
        setReceiveMode={setReceiveMode}
        receiveQtys={receiveQtys}
        setReceiveQtys={setReceiveQtys}
        receiveNotes={receiveNotes}
        setReceiveNotes={setReceiveNotes}
        onClose={() => setSelectedPoId(null)}
        onReceiveGoodsFromPo={erp.receiveGoodsFromPo}
        onTransitionPurchaseOrder={erp.transitionPurchaseOrder}
        onRequestDeletePo={setConfirmDeletePo}
        onOpenPrintPreview={openPrintPreview}
      />

      <PurchaseConfirmDialogs
        confirmDeletePo={confirmDeletePo}
        setConfirmDeletePo={setConfirmDeletePo}
        confirmDummyOpen={confirmDummyOpen}
        setConfirmDummyOpen={setConfirmDummyOpen}
        dummyPoCount={dummyTargets.poIds.length}
        confirmItemDelete={confirmItemDelete}
        setConfirmItemDelete={setConfirmItemDelete}
        isDeleting={isDeleting}
        setIsDeleting={setIsDeleting}
        selectedPoId={selectedPoId}
        setSelectedPoId={setSelectedPoId}
        onDeletePurchaseOrder={erp.deletePurchaseOrder}
        onClearDummyPurchaseOrders={erp.clearDummyPurchaseOrders}
      />
    </div>
  );
}
