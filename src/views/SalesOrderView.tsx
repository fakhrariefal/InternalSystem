import { ClipboardList, FileCheck2, FileText, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar } from '../components/SubMenuNav';
import { Button, Tabs, TabsContent } from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { SalesConfirmDialogs } from '../features/sales/components/SalesConfirmDialogs';
import { SalesContractTab } from '../features/sales/components/SalesContractTab';
import { SalesGovernancePanel } from '../features/sales/components/SalesGovernancePanel';
import { SalesOrderDetailDrawer } from '../features/sales/components/SalesOrderDetailDrawer';
import { SalesOrderForm } from '../features/sales/components/SalesOrderForm';
import { SalesOrderTable } from '../features/sales/components/SalesOrderTable';
import { SalesQuotationTab } from '../features/sales/components/SalesQuotationTab';
import { SalesReturnTab } from '../features/sales/components/SalesReturnTab';
import type {
  DraftOrderRow,
  SalesConfirmItemDeletePayload,
} from '../features/sales/components/salesShared';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { pickFresherRecordById } from '../lib/erpMutationBus';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { filterByPeriodPreset, type TablePeriodPreset } from '../models/erpUpgrades';
import {
  calculateOrderTotals,
  checkSoStockAvailability,
  computeCustomerOverdueArIdr,
  computeOpenArForCustomerIdr,
  computeWarehouseReservedByProduct,
  convertToIdr,
  evaluateSalesOrderApprovalNeeds,
  findSeededDummyOrderTargets,
  getEffectiveTaxRatePercent,
  isCompanyPkp,
  resolveEffectiveUnitPrice,
  validateBuyerForSalesOrder,
} from '../models/erpLogic';
import {
  computeDueDateFromPaymentTerm,
  computeValidityPeriodLabel,
  getDefaultQuotationOpeningText,
  getDefaultQuotationTerms,
  getDefaultSalesDeliveryLocation,
  getDefaultSalesIncoterm,
  getDefaultSalesOrderTerms,
  inheritTermsFromQuotation,
  mapCustomerToPaymentTerm,
} from '../models/orderTerms';
import { getRoleMaxDiscountPercent, hasPermission } from '../models/rbac';
import { createInitialSeedState } from '../models/seedData';
import type {
  ApprovalTriggerReason,
  CurrencyCode,
  CustomerPriceTier,
  GoodsReturn,
  PaymentTermOption,
  SalesOrder,
} from '../models/types';
import { exportTableToCsv } from '../services/exportService';

export function SalesOrderView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const canCreate = hasPermission(currentUser?.role, 'so:create');
  const canDeliver = hasPermission(currentUser?.role, 'so:deliver') || canCreate;
  const canInvoice = hasPermission(currentUser?.role, 'accounting:write') || canCreate;
  const canDelete = hasPermission(currentUser?.role, 'master:users');
  const canQuotation = hasPermission(currentUser?.role, 'quotation:write');
  const canReturn = hasPermission(currentUser?.role, 'return:write');
  const canContract =
    hasPermission(currentUser?.role, 'buyer:write') ||
    hasPermission(currentUser?.role, 'partner:approve');
  const rate = state.settings.defaultExchangeRateUsdIdr;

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
  const activeTab = getModuleTab('sales', 'orders');
  const setActiveTab = (tab: string) => setModuleTab('sales', tab);
  const [soSearch, setSoSearch] = useState('');
  const [soStatusFilter, setSoStatusFilter] = useState<string>('ALL');
  const [soPeriod, setSoPeriod] = useState<TablePeriodPreset>('all');
  const [soPage, setSoPage] = useState(1);
  const [soPageSize, setSoPageSize] = useState(25);
  const [qtPeriod, setQtPeriod] = useState<TablePeriodPreset>('all');
  const [qtPage, setQtPage] = useState(1);
  const [qtPageSize, setQtPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedSoId, setSelectedSoId] = useState<string | null>(null);
  const [confirmDeleteSo, setConfirmDeleteSo] = useState<SalesOrder | null>(null);
  const [confirmItemDelete, setConfirmItemDelete] =
    useState<SalesConfirmItemDeletePayload | null>(null);
  const [confirmDummyOpen, setConfirmDummyOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deliverMode, setDeliverMode] = useState(false);
  const [deliverQtys, setDeliverQtys] = useState<Record<string, string>>({});
  const [deliverNotes, setDeliverNotes] = useState('');
  const [podReceiverName, setPodReceiverName] = useState('');
  const [podFile, setPodFile] = useState<File | null>(null);
  const [isSubmittingSo, setIsSubmittingSo] = useState(false);
  const [isSubmittingQt, setIsSubmittingQt] = useState(false);

  // Create SO form
  const initialBuyer = state.customers[0];
  const initialWh = state.warehouses[0];
  const initialBuyerTerm = mapCustomerToPaymentTerm(initialBuyer);
  const initialSalesIncoterm = getDefaultSalesIncoterm();

  const [customerId, setCustomerId] = useState(initialBuyer?.id || '');
  const [warehouseId, setWarehouseId] = useState(initialWh?.id || '');
  const [currency, setCurrency] = useState<CurrencyCode>('IDR');
  const [dueDate, setDueDate] = useState(
    computeDueDateFromPaymentTerm(initialBuyerTerm.paymentTerm, initialBuyerTerm.paymentTermCustom)
  );
  const [notes, setNotes] = useState('');
  const [soSourceQuotationId, setSoSourceQuotationId] = useState('');
  const [soSourceQuotationNumber, setSoSourceQuotationNumber] = useState('');
  const [soPaymentTerm, setSoPaymentTerm] = useState<PaymentTermOption>(
    initialBuyerTerm.paymentTerm
  );
  const [soPaymentTermCustom, setSoPaymentTermCustom] = useState(
    initialBuyerTerm.paymentTermCustom
  );
  const [soIncoterm, setSoIncoterm] = useState<string>(initialSalesIncoterm);
  const [soDeliveryLocation, setSoDeliveryLocation] = useState<string>(
    getDefaultSalesDeliveryLocation(initialSalesIncoterm, initialBuyer, initialWh)
  );
  const [soTerms, setSoTerms] = useState<string>(getDefaultSalesOrderTerms());
  const [draftItems, setDraftItems] = useState<DraftOrderRow[]>([
    {
      productId: state.products[0]?.id || '',
      qty: 5,
      unitPrice: state.products[0]?.sellPrice || 135000,
    },
  ]);

  // Quotation modal state
  const [qtOpen, setQtOpen] = useState(false);
  const [qtCustomerId, setQtCustomerId] = useState(initialBuyer?.id || '');
  const [qtWarehouseId, setQtWarehouseId] = useState(initialWh?.id || '');
  const [qtCurrency, setQtCurrency] = useState<CurrencyCode>('IDR');
  const [qtValidUntil, setQtValidUntil] = useState('2026-12-15');
  const [qtNotes, setQtNotes] = useState('');
  const [qtPaymentTerm, setQtPaymentTerm] = useState<PaymentTermOption>(
    initialBuyerTerm.paymentTerm
  );
  const [qtPaymentTermCustom, setQtPaymentTermCustom] = useState(
    initialBuyerTerm.paymentTermCustom
  );
  const [qtIncoterm, setQtIncoterm] = useState<string>(initialSalesIncoterm);
  const [qtDeliveryLocation, setQtDeliveryLocation] = useState<string>(
    getDefaultSalesDeliveryLocation(initialSalesIncoterm, initialBuyer, initialWh)
  );
  const [qtValidityPeriod, setQtValidityPeriod] = useState('14 Hari Kalender');
  const [qtLeadTime, setQtLeadTime] = useState('3-5 Hari Kerja setelah PO diterima');
  const [qtTerms, setQtTerms] = useState<string>(getDefaultQuotationTerms());
  const [qtOpeningText, setQtOpeningText] = useState<string>(() =>
    getDefaultQuotationOpeningText(state.settings.companyName)
  );
  const [qtItems, setQtItems] = useState<DraftOrderRow[]>([
    {
      productId: state.products[0]?.id || '',
      qty: 10,
      unitPrice: state.products[0]?.sellPrice || 135000,
    },
  ]);

  // Buyer contract price editor state
  const [contractCustomerId, setContractCustomerId] = useState(state.customers[0]?.id || '');
  const [contractDraftTiers, setContractDraftTiers] = useState<CustomerPriceTier[]>(
    state.customers[0]?.contractPrices || []
  );

  // Sales Return modal state
  const returnableSos = useMemo(
    () =>
      state.salesOrders.filter((s) =>
        ['Partially Delivered', 'Fully Delivered', 'Invoiced', 'Closed'].includes(s.status)
      ),
    [state.salesOrders]
  );
  const salesReturns: GoodsReturn[] = useMemo(
    () => state.goodsReturns.filter((r) => r.returnType === 'SALES_RETURN'),
    [state.goodsReturns]
  );
  const [retOpen, setRetOpen] = useState(false);
  const [retSoId, setRetSoId] = useState('');
  const [retDate, setRetDate] = useState(new Date().toISOString().slice(0, 10));
  const [retReason, setRetReason] = useState('');
  const [retQtys, setRetQtys] = useState<Record<string, string>>({});

  const filteredSos = useMemo(() => {
    const q = soSearch.trim().toLowerCase();
    return state.salesOrders.filter((s) => {
      if (!filterByPeriodPreset(s.createdAt, soPeriod)) return false;
      if (soStatusFilter !== 'ALL' && s.status !== soStatusFilter) return false;
      if (!q) return true;
      return (
        s.soNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.invoiceNumber || '').toLowerCase().includes(q) ||
        s.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [soPeriod, soSearch, soStatusFilter, state.salesOrders]);
  const pagedSos = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'salesOrders',
    localItems: filteredSos,
    page: soPage,
    pageSize: soPageSize,
    search: soSearch,
    status: soStatusFilter,
    periodPreset: soPeriod,
  });

  const filteredQts = useMemo(
    () => state.salesQuotations.filter((q) => filterByPeriodPreset(q.createdAt, qtPeriod)),
    [qtPeriod, state.salesQuotations]
  );
  const pagedQts = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'salesQuotations',
    localItems: filteredQts,
    page: qtPage,
    pageSize: qtPageSize,
    periodPreset: qtPeriod,
  });

  useEffect(() => {
    setSoPage(1);
  }, [soPeriod, soSearch, soStatusFilter]);

  useEffect(() => {
    setQtPage(1);
  }, [qtPeriod]);

  useEffect(() => {
    if (!customerId && state.customers.length > 0) {
      const firstCus = state.customers[0];
      const firstWh = state.warehouses.find((w) => w.id === warehouseId) || state.warehouses[0];
      const mapped = mapCustomerToPaymentTerm(firstCus);
      setCustomerId(firstCus.id);
      setSoPaymentTerm(mapped.paymentTerm);
      setSoPaymentTermCustom(mapped.paymentTermCustom);
      setDueDate(computeDueDateFromPaymentTerm(mapped.paymentTerm, mapped.paymentTermCustom));
      setSoDeliveryLocation(
        (prev) => prev || getDefaultSalesDeliveryLocation(soIncoterm, firstCus, firstWh)
      );
    }
  }, [customerId, soIncoterm, state.customers, state.warehouses, warehouseId]);

  useEffect(() => {
    if (!warehouseId && state.warehouses.length > 0) {
      setWarehouseId(state.warehouses[0].id);
    }
  }, [state.warehouses, warehouseId]);

  useEffect(() => {
    if (
      state.products.length > 0 &&
      draftItems.length === 1 &&
      !draftItems[0].productId &&
      !draftItems[0].isManualService
    ) {
      const firstProd = state.products[0];
      const cus = state.customers.find((c) => c.id === customerId) || state.customers[0];
      const resolved = resolveEffectiveUnitPrice(cus, firstProd, 5, currency, rate);
      setDraftItems([
        {
          productId: firstProd.id,
          qty: 5,
          unitPrice: resolved.unitPrice,
          isService: Boolean(firstProd.isService),
          isManualService: false,
          productName: firstProd.name,
          sku: firstProd.sku,
          uomCode: firstProd.uomCode,
        },
      ]);
    }
  }, [currency, customerId, draftItems, rate, state.customers, state.products]);

  useEffect(() => {
    if (!qtCustomerId && state.customers.length > 0) {
      const firstCus = state.customers[0];
      const firstWh = state.warehouses.find((w) => w.id === qtWarehouseId) || state.warehouses[0];
      const mapped = mapCustomerToPaymentTerm(firstCus);
      setQtCustomerId(firstCus.id);
      setQtPaymentTerm(mapped.paymentTerm);
      setQtPaymentTermCustom(mapped.paymentTermCustom);
      setQtDeliveryLocation(
        (prev) => prev || getDefaultSalesDeliveryLocation(qtIncoterm, firstCus, firstWh)
      );
    }
  }, [qtCustomerId, qtIncoterm, qtWarehouseId, state.customers, state.warehouses]);

  useEffect(() => {
    if (!qtWarehouseId && state.warehouses.length > 0) {
      setQtWarehouseId(state.warehouses[0].id);
    }
  }, [qtWarehouseId, state.warehouses]);

  useEffect(() => {
    if (
      state.products.length > 0 &&
      qtItems.length === 1 &&
      !qtItems[0].productId &&
      !qtItems[0].isManualService
    ) {
      const firstProd = state.products[0];
      const cus = state.customers.find((c) => c.id === qtCustomerId) || state.customers[0];
      const resolved = resolveEffectiveUnitPrice(cus, firstProd, 10, qtCurrency, rate);
      setQtItems([
        {
          productId: firstProd.id,
          qty: 10,
          unitPrice: resolved.unitPrice,
          isService: Boolean(firstProd.isService),
          isManualService: false,
          productName: firstProd.name,
          sku: firstProd.sku,
          uomCode: firstProd.uomCode,
        },
      ]);
    }
  }, [qtCurrency, qtCustomerId, qtItems, rate, state.customers, state.products]);

  useEffect(() => {
    if (!cloneTarget || (cloneTarget.kind !== 'so' && cloneTarget.kind !== 'quotation')) return;
    if (cloneTarget.kind === 'so') {
      const src = state.salesOrders.find((s) => s.id === cloneTarget.sourceId);
      clearCloneDraft();
      if (!src) return;
      setActiveTab('orders');
      setCustomerId(src.customerId);
      setWarehouseId(src.warehouseId);
      setCurrency(src.currency);
      const term = (src.paymentTerm || 'NET 14') as PaymentTermOption;
      setSoPaymentTerm(term);
      setSoPaymentTermCustom(src.paymentTermCustom || '');
      setDueDate(computeDueDateFromPaymentTerm(term, src.paymentTermCustom));
      setNotes(src.notes || '');
      setSoSourceQuotationId('');
      setSoSourceQuotationNumber('');
      if (src.incoterm) setSoIncoterm(src.incoterm);
      if (src.deliveryLocation) setSoDeliveryLocation(src.deliveryLocation);
      if (src.termsAndConditions) setSoTerms(src.termsAndConditions);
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
      toast.info(`Draft SO baru disalin dari ${src.soNumber}`);
    } else {
      const src = state.salesQuotations.find((q) => q.id === cloneTarget.sourceId);
      clearCloneDraft();
      if (!src) return;
      setActiveTab('quotations');
      setQtCustomerId(src.customerId);
      setQtWarehouseId(src.warehouseId);
      setQtCurrency(src.currency);
      setQtValidUntil(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
      setQtNotes(src.notes || '');
      if (src.paymentTerm) setQtPaymentTerm(src.paymentTerm as PaymentTermOption);
      setQtPaymentTermCustom(src.paymentTermCustom || '');
      if (src.incoterm) setQtIncoterm(src.incoterm);
      if (src.deliveryLocation) setQtDeliveryLocation(src.deliveryLocation);
      if (src.validityPeriod) setQtValidityPeriod(src.validityPeriod);
      if (src.leadTime) setQtLeadTime(src.leadTime);
      if (src.termsAndConditions) setQtTerms(src.termsAndConditions);
      if (src.openingText) setQtOpeningText(src.openingText);
      setQtItems(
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
      setQtOpen(true);
      toast.info(`Draft Quotation baru disalin dari ${src.quotationNumber}`);
    }
  }, [clearCloneDraft, cloneTarget, state.salesOrders, state.salesQuotations]);

  const soIds = useMemo(() => filteredSos.map((s) => s.id), [filteredSos]);
  const soSelection = useBulkSelection(soIds);
  const qtIds = useMemo(() => filteredQts.map((q) => q.id), [filteredQts]);
  const qtSelection = useBulkSelection(qtIds);
  const retIds = useMemo(() => salesReturns.map((r) => r.id), [salesReturns]);
  const retSelection = useBulkSelection(retIds);

  const selectedSos = useMemo(
    () => soSelection.pickSelected(state.salesOrders),
    [soSelection, state.salesOrders]
  );
  const selectedDraftSoIds = useMemo(
    () => selectedSos.filter((s) => s.status === 'Draft').map((s) => s.id),
    [selectedSos]
  );

  const selectedQts = useMemo(
    () => qtSelection.pickSelected(state.salesQuotations),
    [qtSelection, state.salesQuotations]
  );
  const selectedDraftQtIds = useMemo(
    () => selectedQts.filter((q) => q.status === 'Draft').map((q) => q.id),
    [selectedQts]
  );
  const selectedRejectableQtIds = useMemo(
    () => selectedQts.filter((q) => q.status === 'Draft' || q.status === 'Sent').map((q) => q.id),
    [selectedQts]
  );

  const selectedRets = useMemo(
    () => retSelection.pickSelected(salesReturns),
    [retSelection, salesReturns]
  );
  const selectedPendingRetIds = useMemo(
    () => selectedRets.filter((r) => r.status === 'Pending').map((r) => r.id),
    [selectedRets]
  );

  const exportSelectedSos = () => {
    if (selectedSos.length === 0) return;
    exportTableToCsv(
      `Sales_Orders_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. SO', 'Customer', 'Gudang', 'Jatuh Tempo', 'Mata Uang', 'Total', 'Status', 'Invoice'],
      selectedSos.map((s) => [
        s.soNumber || '-',
        s.customerName || '-',
        s.warehouseName || '-',
        s.dueDate || '-',
        s.currency || 'IDR',
        s.totalAmount ?? 0,
        s.status || '-',
        s.invoiceNumber || '-',
      ])
    );
    toast.success(`${selectedSos.length} Sales Order diekspor ke CSV.`);
  };

  const exportSelectedQts = () => {
    if (selectedQts.length === 0) return;
    exportTableToCsv(
      `Sales_Quotations_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. Quotation', 'Buyer', 'Gudang', 'Berlaku s/d', 'Mata Uang', 'Total', 'Status', 'SO Terbit'],
      selectedQts.map((q) => [
        q.quotationNumber || '-',
        q.customerName || '-',
        q.warehouseName || '-',
        q.validUntil || '-',
        q.currency || 'IDR',
        q.totalAmount ?? 0,
        q.status || '-',
        q.convertedSoNumber || '-',
      ])
    );
    toast.success(`${selectedQts.length} Quotation diekspor ke CSV.`);
  };

  const exportSelectedReturns = () => {
    if (selectedRets.length === 0) return;
    exportTableToCsv(
      `Retur_Penjualan_Terpilih_${new Date().toISOString().slice(0, 10)}`,
      ['No. Retur', 'Ref SO', 'Buyer', 'Tanggal', 'Alasan', 'Mata Uang', 'Total', 'Status'],
      selectedRets.map((r) => [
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
    toast.success(`${selectedRets.length} Retur Penjualan diekspor ke CSV.`);
  };

  const selectedSo: SalesOrder | undefined = pickFresherRecordById(
    selectedSoId,
    state.salesOrders,
    pagedSos.items
  );

  const companyIsPkp = isCompanyPkp(state.settings);
  const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
  const effectiveCustomerId = customerId || state.customers[0]?.id || '';
  const effectiveWarehouseId = warehouseId || state.warehouses[0]?.id || '';
  const effectiveQtCustomerId = qtCustomerId || state.customers[0]?.id || '';
  const effectiveQtWarehouseId = qtWarehouseId || state.warehouses[0]?.id || '';

  const reservedByProductInWh = useMemo(
    () => computeWarehouseReservedByProduct(state.salesOrders, effectiveWarehouseId, state.products),
    [effectiveWarehouseId, state.products, state.salesOrders]
  );

  const stockCheck = checkSoStockAvailability(
    draftItems.map((i) => ({
      productId: i.productId,
      qty: i.qty,
      fulfilledQty: 0,
      isService: i.isService,
    })),
    effectiveWarehouseId,
    state.products,
    reservedByProductInWh
  );
  const totals = calculateOrderTotals(draftItems, effectiveTaxRate);
  const qtTotals = calculateOrderTotals(qtItems, effectiveTaxRate);
  const selectedCustomer = state.customers.find((c) => c.id === effectiveCustomerId);
  const newOrderAmountIdr = convertToIdr(
    totals.totalAmount,
    currency,
    state.settings.defaultExchangeRateUsdIdr
  );
  const openArIdr = selectedCustomer
    ? computeOpenArForCustomerIdr(
        state.invoices,
        selectedCustomer.id,
        state.settings.defaultExchangeRateUsdIdr
      )
    : 0;
  const overdueArIdr = selectedCustomer
    ? computeCustomerOverdueArIdr({
        invoices: state.invoices,
        customerId: selectedCustomer.id,
        defaultExchangeRateUsdIdr: state.settings.defaultExchangeRateUsdIdr,
      })
    : 0;
  const maxDraftDiscountPercent = useMemo(
    () =>
      draftItems.reduce((max, row) => {
        const prod = state.products.find((p) => p.id === row.productId);
        const listPrice =
          row.listPrice ??
          (prod
            ? currency === 'USD'
              ? Math.round((prod.sellPrice / (rate || 16200)) * 100) / 100
              : prod.sellPrice
            : row.unitPrice);
        const pct =
          row.discountPercent !== undefined
            ? row.discountPercent
            : listPrice > 0 && row.unitPrice < listPrice
              ? Math.round(((listPrice - row.unitPrice) / listPrice) * 10000) / 100
              : 0;
        return Math.max(max, pct);
      }, 0),
    [currency, draftItems, rate, state.products]
  );
  const roleMaxDiscountPercent = getRoleMaxDiscountPercent(currentUser?.role);
  const soApprovalEval = selectedCustomer
    ? evaluateSalesOrderApprovalNeeds({
        customer: selectedCustomer,
        newOrderAmountIdr,
        openArIdr,
        overdueArIdr,
        maxDiscountPercent: maxDraftDiscountPercent,
        actorRole: currentUser?.role,
        rules: state.approvalRules,
      })
    : {
        blocked: false,
        blockReason: undefined as string | undefined,
        needsApproval: false,
        requiredApproverRole: 'Manager' as const,
        triggerReasons: [] as ApprovalTriggerReason[],
        triggerSummary: '',
        roleMaxDiscountPercent,
      };
  const buyerEligibility = selectedCustomer
    ? validateBuyerForSalesOrder({
        customer: selectedCustomer,
        newOrderAmountIdr,
        openArIdr,
      })
    : { allowed: true };
  const selectedSoCustomer = selectedSo
    ? state.customers.find((c) => c.id === selectedSo.customerId)
    : undefined;
  const selectedSoInvoice = selectedSo
    ? state.invoices.find(
        (inv) =>
          inv.ledgerType === 'AR' &&
          (inv.referenceOrderId === selectedSo.id || inv.referenceOrderNumber === selectedSo.soNumber)
      )
    : undefined;

  const openSoDetail = (so: SalesOrder, openDelivery: boolean = false) => {
    setSelectedSoId(so.id);
    setDeliverMode(openDelivery);
    const map: Record<string, string> = {};
    so.items.forEach((it, idx) => {
      map[`line_${idx}`] = String(Math.max(0, it.qty - it.fulfilledQty));
    });
    setDeliverQtys(map);
    setDeliverNotes('');
    setPodReceiverName('');
    setPodFile(null);
  };

  const dummyTargets = useMemo(
    () => findSeededDummyOrderTargets(state, createInitialSeedState()),
    [state]
  );

  const applyContractPricesToItems = (
    items: DraftOrderRow[],
    targetCustomerId: string,
    targetCurr: CurrencyCode
  ) => {
    const cus = state.customers.find((c) => c.id === targetCustomerId);
    return items.map((it) => {
      if (it.isService) return it;
      const prod = state.products.find((p) => p.id === it.productId);
      if (!prod || prod.isService) return it;
      const resolved = resolveEffectiveUnitPrice(cus, prod, it.qty || 1, targetCurr, rate);
      return {
        ...it,
        listPrice: resolved.unitPrice,
        discountPercent: 0,
        unitPrice: resolved.unitPrice,
      };
    });
  };

  const buildManualServiceRow = (): DraftOrderRow => ({
    productId: `svc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    qty: 1,
    unitPrice: 0,
    isService: true,
    isManualService: true,
    productName: '',
    sku: 'SRV-MANUAL',
    uomCode: 'JASA',
  });

  const openCreateModal = () => {
    const cusId = customerId || state.customers[0]?.id || '';
    const whId = warehouseId || state.warehouses[0]?.id || '';
    if (!customerId && cusId) setCustomerId(cusId);
    if (!warehouseId && whId) setWarehouseId(whId);
    const cus = state.customers.find((c) => c.id === cusId);
    const wh = state.warehouses.find((w) => w.id === whId);
    const mapped = mapCustomerToPaymentTerm(cus);
    const inc = getDefaultSalesIncoterm();

    setNotes('');
    setSoSourceQuotationId('');
    setSoSourceQuotationNumber('');
    setSoPaymentTerm(mapped.paymentTerm);
    setSoPaymentTermCustom(mapped.paymentTermCustom);
    setDueDate(computeDueDateFromPaymentTerm(mapped.paymentTerm, mapped.paymentTermCustom));
    setSoIncoterm(inc);
    setSoDeliveryLocation(getDefaultSalesDeliveryLocation(inc, cus, wh));
    setSoTerms(getDefaultSalesOrderTerms());

    const baseItems: DraftOrderRow[] =
      (!draftItems[0]?.productId || draftItems.length === 0) && state.products[0]
        ? [
            {
              productId: state.products[0].id,
              qty: 5,
              unitPrice: state.products[0].sellPrice || 135000,
            },
          ]
        : draftItems;
    setDraftItems(applyContractPricesToItems(baseItems, cusId, currency));
    setCreateOpen(true);
  };

  const applyQuotationToCreateSo = (quotationId: string) => {
    setSoSourceQuotationId(quotationId);
    if (!quotationId) {
      setSoSourceQuotationNumber('');
      return;
    }
    const qt = state.salesQuotations.find((q) => q.id === quotationId);
    if (!qt) return;
    const cus = state.customers.find((c) => c.id === qt.customerId);
    const wh = state.warehouses.find((w) => w.id === qt.warehouseId);
    const inherited = inheritTermsFromQuotation(qt, cus, wh);

    setCustomerId(qt.customerId);
    setWarehouseId(qt.warehouseId);
    setCurrency(qt.currency);
    setSoSourceQuotationNumber(qt.quotationNumber);
    setSoPaymentTerm(inherited.paymentTerm);
    setSoPaymentTermCustom(inherited.paymentTermCustom);
    setDueDate(computeDueDateFromPaymentTerm(inherited.paymentTerm, inherited.paymentTermCustom));
    setSoIncoterm(inherited.incoterm);
    setSoDeliveryLocation(inherited.deliveryLocation);
    setSoTerms(inherited.termsAndConditions);
    setNotes(qt.notes || '');
    setDraftItems(
      qt.items.map((it) => ({
        productId: it.productId,
        qty: it.qty,
        unitPrice: it.unitPrice,
        isService: it.isService,
        isManualService: Boolean(it.isService && it.sku === 'SRV-MANUAL'),
        productName: it.productName,
        sku: it.sku,
        uomCode: it.uomCode,
      }))
    );
  };

  const openQuotationModal = () => {
    const cusId = qtCustomerId || state.customers[0]?.id || '';
    const whId = qtWarehouseId || state.warehouses[0]?.id || '';
    if (!qtCustomerId && cusId) setQtCustomerId(cusId);
    if (!qtWarehouseId && whId) setQtWarehouseId(whId);
    const cus = state.customers.find((c) => c.id === cusId);
    const wh = state.warehouses.find((w) => w.id === whId);
    const mapped = mapCustomerToPaymentTerm(cus);
    const inc = getDefaultSalesIncoterm();
    const todayIso = new Date().toISOString().slice(0, 10);
    const defaultValid = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

    setQtNotes('');
    setQtValidUntil(defaultValid);
    setQtValidityPeriod(computeValidityPeriodLabel(todayIso, defaultValid));
    setQtLeadTime('3-5 Hari Kerja setelah PO diterima');
    setQtPaymentTerm(mapped.paymentTerm);
    setQtPaymentTermCustom(mapped.paymentTermCustom);
    setQtIncoterm(inc);
    setQtDeliveryLocation(getDefaultSalesDeliveryLocation(inc, cus, wh));
    setQtTerms(getDefaultQuotationTerms());
    setQtOpeningText(getDefaultQuotationOpeningText(state.settings.companyName));

    const baseItems: DraftOrderRow[] =
      (!qtItems[0]?.productId || qtItems.length === 0) && state.products[0]
        ? [
            {
              productId: state.products[0].id,
              qty: 10,
              unitPrice: state.products[0].sellPrice || 135000,
            },
          ]
        : qtItems;
    setQtItems(applyContractPricesToItems(baseItems, cusId, qtCurrency));
    setQtOpen(true);
  };

  const openCreateModalRef = useRef(openCreateModal);
  openCreateModalRef.current = openCreateModal;
  const openQuotationModalRef = useRef(openQuotationModal);
  openQuotationModalRef.current = openQuotationModal;

  useEffect(() => {
    if (!quickCreateIntent) return;
    if (quickCreateIntent.kind === 'create_so') {
      clearQuickCreate();
      setModuleTab('sales', 'orders');
      openCreateModalRef.current();
    } else if (quickCreateIntent.kind === 'create_quotation') {
      clearQuickCreate();
      setModuleTab('sales', 'quotations');
      openQuotationModalRef.current();
    }
  }, [clearQuickCreate, quickCreateIntent, setModuleTab]);

  const openReturnModal = () => {
    const firstSo = returnableSos[0];
    setRetSoId(firstSo?.id || '');
    const map: Record<string, string> = {};
    firstSo?.items.forEach((it) => {
      map[it.productId] = '0';
    });
    setRetQtys(map);
    setRetReason('');
    setRetOpen(true);
  };

  const selectContractCustomer = (cid: string) => {
    setContractCustomerId(cid);
    const cus = state.customers.find((c) => c.id === cid);
    setContractDraftTiers(cus?.contractPrices ? [...cus.contractPrices] : []);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
            {tr('Sales Order (SO)', 'Sales Orders (SO)')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {tr(
              'Pengelolaan pesanan customer B2B dengan pengecekan stok gudang real-time, pengiriman, dan penerbitan invoice AR.',
              'Manage B2B customer orders with real-time warehouse stock checks, fulfillment delivery, and AR invoicing.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDelete && dummyTargets.soIds.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDummyOpen(true)}
              className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-800 dark:hover:text-rose-200 whitespace-nowrap flex-1 sm:flex-none"
            >
              <Trash2 className="h-4 w-4" />
              {tr('Hapus Dummy', 'Remove Sample')} ({dummyTargets.soIds.length})
            </Button>
          )}
          {canCreate && activeTab !== 'orders' && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={openCreateModal}
              className="flex-1 sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              {tr('Buat Sales Order', 'Create Sales Order')}
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {(() => {
          const draftSoCount = state.salesOrders.filter((so) => so.status === 'Draft').length;
          const openQuotesCount = state.salesQuotations.filter(
            (q) => q.status === 'Draft' || q.status === 'Sent'
          ).length;
          return (
            <ModuleTabBar
              lang={lang}
              activeValue={activeTab}
              onSelect={setActiveTab}
              items={[
                {
                  value: 'orders',
                  label: tr('Sales Order', 'Sales Orders'),
                  icon: ClipboardList,
                  badge:
                    draftSoCount > 0
                      ? {
                          count: draftSoCount,
                          tone: 'info',
                          tooltipId: `${draftSoCount} SO masih Draft`,
                          tooltipEn: `${draftSoCount} draft SO`,
                        }
                      : null,
                },
                {
                  value: 'quotations',
                  label: tr('Quotation', 'Quotations'),
                  icon: FileText,
                  badge:
                    openQuotesCount > 0
                      ? {
                          count: openQuotesCount,
                          tone: 'info',
                          tooltipId: `${openQuotesCount} Quotation menunggu respon`,
                          tooltipEn: `${openQuotesCount} open quotations`,
                        }
                      : null,
                },
                {
                  value: 'contracts',
                  label: tr('Harga Kontrak', 'Contract Pricing'),
                  icon: FileCheck2,
                },
                {
                  value: 'returns',
                  label: tr('Retur', 'Returns'),
                  icon: RotateCcw,
                },
                {
                  value: 'governance',
                  label: tr('Tata Kelola', 'Governance'),
                  icon: ShieldCheck,
                },
              ]}
            />
          );
        })()}

        <TabsContent value="orders" className="space-y-4">
          <SalesOrderTable
            soSearch={soSearch}
            onSoSearchChange={setSoSearch}
            soStatusFilter={soStatusFilter}
            onSoStatusFilterChange={setSoStatusFilter}
            soPeriod={soPeriod}
            onSoPeriodChange={setSoPeriod}
            filteredSos={filteredSos}
            pagedSos={pagedSos}
            soSelection={soSelection}
            selectedDraftSoIds={selectedDraftSoIds}
            canCreate={canCreate}
            canDeliver={canDeliver}
            canDelete={canDelete}
            hasActiveFilter={
              soPeriod !== 'all' || soStatusFilter !== 'ALL' || Boolean(soSearch.trim())
            }
            customers={state.customers}
            warehouses={state.warehouses}
            products={state.products}
            batches={state.inventoryBatches}
            settings={state.settings}
            onSoPageChange={setSoPage}
            onSoPageSizeChange={setSoPageSize}
            onExportSelectedSos={exportSelectedSos}
            onBulkConfirmSalesOrders={erp.bulkConfirmSalesOrders}
            onBulkDeleteSalesOrders={erp.bulkDeleteSalesOrders}
            onOpenSoDetail={openSoDetail}
            onOpenDetailDrawer={openDetailDrawer}
            onCloneDraft={triggerCloneDraft}
            onOpenPrintPreview={openPrintPreview}
            onRequestDeleteSo={setConfirmDeleteSo}
            onCreateSo={openCreateModal}
            onResetFilter={() => {
              setSoSearch('');
              setSoStatusFilter('ALL');
              setSoPeriod('all');
              setSoPage(1);
            }}
          />
        </TabsContent>

        <TabsContent value="quotations" className="space-y-4">
          <SalesQuotationTab
            canCreate={canCreate}
            canQuotation={canQuotation}
            canDelete={canDelete}
            customers={state.customers}
            warehouses={state.warehouses}
            products={state.products}
            settings={state.settings}
            rate={rate}
            companyIsPkp={companyIsPkp}
            effectiveTaxRate={effectiveTaxRate}
            qtPeriod={qtPeriod}
            onQtPeriodChange={setQtPeriod}
            filteredQts={filteredQts}
            pagedQts={pagedQts}
            qtSelection={qtSelection}
            selectedDraftQtIds={selectedDraftQtIds}
            selectedRejectableQtIds={selectedRejectableQtIds}
            onQtPageChange={setQtPage}
            onQtPageSizeChange={setQtPageSize}
            onExportSelectedQts={exportSelectedQts}
            onOpenQuotationModal={openQuotationModal}
            onOpenDetailDrawer={openDetailDrawer}
            onCloneDraft={triggerCloneDraft}
            onOpenPrintPreview={openPrintPreview}
            onUpdateQuotationStatus={erp.updateQuotationStatus}
            onBulkUpdateQuotationStatuses={erp.bulkUpdateQuotationStatuses}
            onConvertQuotationToSo={erp.convertQuotationToSo}
            onDeleteSalesQuotation={erp.deleteSalesQuotation}
            onBulkDeleteQuotations={erp.bulkDeleteQuotations}
            onRequestItemDelete={setConfirmItemDelete}
            qtOpen={qtOpen}
            setQtOpen={setQtOpen}
            isSubmittingQt={isSubmittingQt}
            setIsSubmittingQt={setIsSubmittingQt}
            qtCustomerId={qtCustomerId}
            setQtCustomerId={setQtCustomerId}
            qtWarehouseId={qtWarehouseId}
            setQtWarehouseId={setQtWarehouseId}
            qtCurrency={qtCurrency}
            setQtCurrency={setQtCurrency}
            qtValidUntil={qtValidUntil}
            setQtValidUntil={setQtValidUntil}
            qtNotes={qtNotes}
            setQtNotes={setQtNotes}
            qtPaymentTerm={qtPaymentTerm}
            setQtPaymentTerm={setQtPaymentTerm}
            qtPaymentTermCustom={qtPaymentTermCustom}
            setQtPaymentTermCustom={setQtPaymentTermCustom}
            qtIncoterm={qtIncoterm}
            setQtIncoterm={setQtIncoterm}
            qtDeliveryLocation={qtDeliveryLocation}
            setQtDeliveryLocation={setQtDeliveryLocation}
            qtValidityPeriod={qtValidityPeriod}
            setQtValidityPeriod={setQtValidityPeriod}
            qtLeadTime={qtLeadTime}
            setQtLeadTime={setQtLeadTime}
            qtTerms={qtTerms}
            setQtTerms={setQtTerms}
            qtOpeningText={qtOpeningText}
            setQtOpeningText={setQtOpeningText}
            qtItems={qtItems}
            setQtItems={setQtItems}
            effectiveQtCustomerId={effectiveQtCustomerId}
            effectiveQtWarehouseId={effectiveQtWarehouseId}
            qtTotals={qtTotals}
            applyContractPricesToItems={applyContractPricesToItems}
            buildManualServiceRow={buildManualServiceRow}
            onSaveSalesQuotation={erp.saveSalesQuotation}
          />
        </TabsContent>

        <TabsContent value="contracts" className="space-y-4">
          <SalesContractTab
            customers={state.customers}
            products={state.products}
            canContract={canContract}
            contractCustomerId={contractCustomerId}
            contractDraftTiers={contractDraftTiers}
            setContractDraftTiers={setContractDraftTiers}
            onSelectContractCustomer={selectContractCustomer}
            onSaveCustomerContractPrices={erp.saveCustomerContractPrices}
          />
        </TabsContent>

        <TabsContent value="returns" className="space-y-4">
          <SalesReturnTab
            salesReturns={salesReturns}
            returnableSos={returnableSos}
            canReturn={canReturn}
            canInvoice={canInvoice}
            canDelete={canDelete}
            retSelection={retSelection}
            selectedPendingRetIds={selectedPendingRetIds}
            onExportSelectedReturns={exportSelectedReturns}
            onOpenReturnModal={openReturnModal}
            onCompleteGoodsReturn={erp.completeGoodsReturn}
            onCancelGoodsReturn={erp.cancelGoodsReturn}
            onBulkCompleteGoodsReturns={erp.bulkCompleteGoodsReturns}
            onBulkCancelGoodsReturns={erp.bulkCancelGoodsReturns}
            onDeleteGoodsReturn={erp.deleteGoodsReturn}
            onBulkDeleteGoodsReturns={erp.bulkDeleteGoodsReturns}
            onRequestItemDelete={setConfirmItemDelete}
            retOpen={retOpen}
            setRetOpen={setRetOpen}
            retSoId={retSoId}
            setRetSoId={setRetSoId}
            retDate={retDate}
            setRetDate={setRetDate}
            retReason={retReason}
            setRetReason={setRetReason}
            retQtys={retQtys}
            setRetQtys={setRetQtys}
            onSaveGoodsReturn={erp.saveGoodsReturn}
          />
        </TabsContent>

        <TabsContent value="governance" className="space-y-4">
          <SalesGovernancePanel
            state={state}
            exchangeRateUsdIdr={rate}
            currentRole={currentUser?.role}
          />
        </TabsContent>
      </Tabs>

      <SalesOrderForm
        open={createOpen}
        onOpenChange={setCreateOpen}
        state={state}
        rate={rate}
        customerId={customerId}
        setCustomerId={setCustomerId}
        warehouseId={warehouseId}
        setWarehouseId={setWarehouseId}
        currency={currency}
        setCurrency={setCurrency}
        dueDate={dueDate}
        setDueDate={setDueDate}
        notes={notes}
        setNotes={setNotes}
        soSourceQuotationId={soSourceQuotationId}
        setSoSourceQuotationId={setSoSourceQuotationId}
        soSourceQuotationNumber={soSourceQuotationNumber}
        setSoSourceQuotationNumber={setSoSourceQuotationNumber}
        soPaymentTerm={soPaymentTerm}
        setSoPaymentTerm={setSoPaymentTerm}
        soPaymentTermCustom={soPaymentTermCustom}
        setSoPaymentTermCustom={setSoPaymentTermCustom}
        soIncoterm={soIncoterm}
        setSoIncoterm={setSoIncoterm}
        soDeliveryLocation={soDeliveryLocation}
        setSoDeliveryLocation={setSoDeliveryLocation}
        soTerms={soTerms}
        setSoTerms={setSoTerms}
        draftItems={draftItems}
        setDraftItems={setDraftItems}
        isSubmittingSo={isSubmittingSo}
        setIsSubmittingSo={setIsSubmittingSo}
        effectiveCustomerId={effectiveCustomerId}
        effectiveWarehouseId={effectiveWarehouseId}
        selectedCustomer={selectedCustomer}
        openArIdr={openArIdr}
        overdueArIdr={overdueArIdr}
        roleMaxDiscountPercent={roleMaxDiscountPercent}
        soApprovalEval={soApprovalEval}
        buyerEligibility={buyerEligibility}
        stockCheck={stockCheck}
        totals={totals}
        companyIsPkp={companyIsPkp}
        effectiveTaxRate={effectiveTaxRate}
        applyContractPricesToItems={applyContractPricesToItems}
        applyQuotationToCreateSo={applyQuotationToCreateSo}
        buildManualServiceRow={buildManualServiceRow}
        onCreateSalesOrder={erp.createSalesOrder}
      />

      <SalesOrderDetailDrawer
        selectedSo={selectedSo}
        selectedSoCustomer={selectedSoCustomer}
        selectedSoInvoice={selectedSoInvoice}
        products={state.products}
        customers={state.customers}
        warehouses={state.warehouses}
        batches={state.inventoryBatches}
        settings={state.settings}
        canCreate={canCreate}
        canDeliver={canDeliver}
        canInvoice={canInvoice}
        canDelete={canDelete}
        deliverMode={deliverMode}
        setDeliverMode={setDeliverMode}
        deliverQtys={deliverQtys}
        setDeliverQtys={setDeliverQtys}
        deliverNotes={deliverNotes}
        setDeliverNotes={setDeliverNotes}
        podReceiverName={podReceiverName}
        setPodReceiverName={setPodReceiverName}
        podFile={podFile}
        setPodFile={setPodFile}
        onClose={() => setSelectedSoId(null)}
        onDeliverSalesOrder={erp.deliverSalesOrder}
        onTransitionSalesOrder={erp.transitionSalesOrder}
        onRequestDeleteSo={setConfirmDeleteSo}
        onOpenPrintPreview={openPrintPreview}
      />

      <SalesConfirmDialogs
        confirmDeleteSo={confirmDeleteSo}
        setConfirmDeleteSo={setConfirmDeleteSo}
        confirmDummyOpen={confirmDummyOpen}
        setConfirmDummyOpen={setConfirmDummyOpen}
        dummySoCount={dummyTargets.soIds.length}
        confirmItemDelete={confirmItemDelete}
        setConfirmItemDelete={setConfirmItemDelete}
        isDeleting={isDeleting}
        setIsDeleting={setIsDeleting}
        selectedSoId={selectedSoId}
        setSelectedSoId={setSelectedSoId}
        onDeleteSalesOrder={erp.deleteSalesOrder}
        onClearDummySalesOrders={erp.clearDummySalesOrders}
      />
    </div>
  );
}
