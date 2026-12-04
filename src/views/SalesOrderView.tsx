import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  MapPin,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Tag,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { OrderTermsFormSection } from '../components/OrderTermsFormSection';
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
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  filterByPeriodPreset,
  getProductStockBreakdown,
  type TablePeriodPreset,
} from '../models/erpUpgrades';
import {
  calculateOrderTotals,
  checkSoStockAvailability,
  computeCustomerOverdueArIdr,
  computeOpenArForCustomerIdr,
  computeWarehouseReservedByProduct,
  convertToIdr,
  evaluateSalesOrderApprovalNeeds,
  findSeededDummyOrderTargets,
  formatApprovalTriggerReasonLabel,
  formatCurrency,
  getEffectiveTaxRatePercent,
  getPartnerVerificationStatus,
  isBuyerTopScheme,
  isCompanyPkp,
  isSafeDocumentUrl,
  isServiceOrderItem,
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
  resolvePaymentTermDisplay,
} from '../models/orderTerms';
import {
  buildSalesInvoicePrintDoc,
  buildSalesOrderPrintDoc,
  buildSalesQuotationPrintDoc,
  buildSuratJalanPrintDoc,
} from '../models/printDocumentModel';
import { getRoleMaxDiscountPercent, hasPermission } from '../models/rbac';
import { createInitialSeedState } from '../models/seedData';
import type {
  ApprovalTriggerReason,
  CurrencyCode,
  CustomerPriceTier,
  GoodsReturn,
  PaymentTermOption,
  QuotationStatus,
  SalesOrder,
  SalesQuotation,
  SoStatus,
} from '../models/types';
import {
  exportSalesInvoicePdf,
  exportSalesOrderCsv,
  exportSalesOrderPdf,
  exportSalesQuotationPdf,
  exportSuratJalanCsv,
  exportSuratJalanPdf,
  exportTableToCsv,
} from '../services/exportService';

function getSoTone(status: SoStatus): 'neutral' | 'success' | 'warning' | 'info' {
  switch (status) {
    case 'Confirmed':
      return 'info';
    case 'Partially Delivered':
      return 'warning';
    case 'Fully Delivered':
    case 'Invoiced':
    case 'Closed':
      return 'success';
    default:
      return 'neutral';
  }
}

function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function SalesOrderView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const canCreate = hasPermission(currentUser?.role, 'so:create');
  const canDeliver =
    hasPermission(currentUser?.role, 'so:deliver') || canCreate;
  const canInvoice =
    hasPermission(currentUser?.role, 'accounting:write') || canCreate;
  const canDelete = hasPermission(currentUser?.role, 'master:users');
  const canQuotation = hasPermission(currentUser?.role, 'quotation:write');
  const canReturn = hasPermission(currentUser?.role, 'return:write');
  const canContract =
    hasPermission(currentUser?.role, 'buyer:write') ||
    hasPermission(currentUser?.role, 'partner:approve');
  const rate = state.settings.defaultExchangeRateUsdIdr;

  const { openDetailDrawer, cloneTarget, clearCloneDraft, triggerCloneDraft } = useUiPreferences();
  const [activeTab, setActiveTab] = useState('orders');
  const [soPeriod, setSoPeriod] = useState<TablePeriodPreset>('all');
  const [soPage, setSoPage] = useState(1);
  const [soPageSize, setSoPageSize] = useState(25);
  const [qtPeriod, setQtPeriod] = useState<TablePeriodPreset>('all');
  const [qtPage, setQtPage] = useState(1);
  const [qtPageSize, setQtPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedSoId, setSelectedSoId] = useState<string | null>(null);
  const [confirmDeleteSo, setConfirmDeleteSo] = useState<SalesOrder | null>(null);
  const [confirmItemDelete, setConfirmItemDelete] = useState<{
    title: string;
    description: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmDummyOpen, setConfirmDummyOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deliverMode, setDeliverMode] = useState(false);
  const [deliverQtys, setDeliverQtys] = useState<Record<string, string>>({});
  const [deliverNotes, setDeliverNotes] = useState('');
  const [podReceiverName, setPodReceiverName] = useState('');
  const [podFile, setPodFile] = useState<File | null>(null);
  const [isSubmittingSo, setIsSubmittingSo] = useState(false);
  const [isSubmittingQt, setIsSubmittingQt] = useState(false);

  type DraftOrderRow = {
    productId: string;
    qty: number;
    unitPrice: number;
    listPrice?: number;
    discountPercent?: number;
    isService?: boolean;
    isManualService?: boolean;
    productName?: string;
    sku?: string;
    uomCode?: string;
  };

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
  const [soPaymentTerm, setSoPaymentTerm] = useState<PaymentTermOption>(initialBuyerTerm.paymentTerm);
  const [soPaymentTermCustom, setSoPaymentTermCustom] = useState(initialBuyerTerm.paymentTermCustom);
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
  const [qtPaymentTerm, setQtPaymentTerm] = useState<PaymentTermOption>(initialBuyerTerm.paymentTerm);
  const [qtPaymentTermCustom, setQtPaymentTermCustom] = useState(initialBuyerTerm.paymentTermCustom);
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

  const filteredSos = useMemo(
    () => state.salesOrders.filter((s) => filterByPeriodPreset(s.createdAt, soPeriod)),
    [soPeriod, state.salesOrders]
  );
  const pagedSos = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'salesOrders',
    localItems: filteredSos,
    page: soPage,
    pageSize: soPageSize,
    periodPreset: soPeriod,
    syncTrigger: state.salesOrders.length,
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
    syncTrigger: state.salesQuotations.length,
  });

  useEffect(() => {
    setSoPage(1);
  }, [soPeriod]);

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
      setSoDeliveryLocation((prev) => prev || getDefaultSalesDeliveryLocation(soIncoterm, firstCus, firstWh));
    }
  }, [customerId, soIncoterm, state.customers, state.warehouses, warehouseId]);

  useEffect(() => {
    if (!warehouseId && state.warehouses.length > 0) {
      setWarehouseId(state.warehouses[0].id);
    }
  }, [state.warehouses, warehouseId]);

  useEffect(() => {
    if (state.products.length > 0 && draftItems.length === 1 && !draftItems[0].productId && !draftItems[0].isManualService) {
      const firstProd = state.products[0];
      const cus = state.customers.find((c) => c.id === customerId) || state.customers[0];
      const resolved = resolveEffectiveUnitPrice(cus, firstProd, 5, currency, rate);
      setDraftItems([{
        productId: firstProd.id,
        qty: 5,
        unitPrice: resolved.unitPrice,
        isService: Boolean(firstProd.isService),
        isManualService: false,
        productName: firstProd.name,
        sku: firstProd.sku,
        uomCode: firstProd.uomCode,
      }]);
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
      setQtDeliveryLocation((prev) => prev || getDefaultSalesDeliveryLocation(qtIncoterm, firstCus, firstWh));
    }
  }, [qtCustomerId, qtIncoterm, qtWarehouseId, state.customers, state.warehouses]);

  useEffect(() => {
    if (!qtWarehouseId && state.warehouses.length > 0) {
      setQtWarehouseId(state.warehouses[0].id);
    }
  }, [qtWarehouseId, state.warehouses]);

  useEffect(() => {
    if (state.products.length > 0 && qtItems.length === 1 && !qtItems[0].productId && !qtItems[0].isManualService) {
      const firstProd = state.products[0];
      const cus = state.customers.find((c) => c.id === qtCustomerId) || state.customers[0];
      const resolved = resolveEffectiveUnitPrice(cus, firstProd, 10, qtCurrency, rate);
      setQtItems([{
        productId: firstProd.id,
        qty: 10,
        unitPrice: resolved.unitPrice,
        isService: Boolean(firstProd.isService),
        isManualService: false,
        productName: firstProd.name,
        sku: firstProd.sku,
        uomCode: firstProd.uomCode,
      }]);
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
          isManualService: it.productId === '__MANUAL_SERVICE__' || (!it.productId && Boolean(it.isService)),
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
          isManualService: it.productId === '__MANUAL_SERVICE__' || (!it.productId && Boolean(it.isService)),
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

  const selectedSo: SalesOrder | undefined = state.salesOrders.find(
    (s) => s.id === selectedSoId
  );

  const companyIsPkp = isCompanyPkp(state.settings);
  const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
  const effectiveCustomerId = customerId || state.customers[0]?.id || '';
  const effectiveWarehouseId = warehouseId || state.warehouses[0]?.id || '';
  const effectiveQtCustomerId = qtCustomerId || state.customers[0]?.id || '';
  const effectiveQtWarehouseId = qtWarehouseId || state.warehouses[0]?.id || '';

  const reservedByProductInWh = useMemo(
    () =>
      computeWarehouseReservedByProduct(
        state.salesOrders,
        effectiveWarehouseId,
        state.products
      ),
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
          (inv.referenceOrderId === selectedSo.id ||
            inv.referenceOrderNumber === selectedSo.soNumber)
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
        ? [{ productId: state.products[0].id, qty: 5, unitPrice: state.products[0].sellPrice || 135000 }]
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
    setDueDate(
      computeDueDateFromPaymentTerm(inherited.paymentTerm, inherited.paymentTermCustom)
    );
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
        ? [{ productId: state.products[0].id, qty: 10, unitPrice: state.products[0].sellPrice || 135000 }]
        : qtItems;
    setQtItems(applyContractPricesToItems(baseItems, cusId, qtCurrency));
    setQtOpen(true);
  };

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
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A]">
            {tr('Sales Order (SO)', 'Sales Orders (SO)')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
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
              className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 whitespace-nowrap flex-1 sm:flex-none"
            >
              <Trash2 className="h-4 w-4" />
              {tr('Hapus Dummy', 'Remove Sample')} ({dummyTargets.soIds.length})
            </Button>
          )}
          {canCreate && (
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

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="orders">
            Daftar SO ({state.salesOrders.length})
          </TabsTrigger>
          <TabsTrigger value="quotations">
            Penawaran / Quotation ({state.salesQuotations.length})
          </TabsTrigger>
          <TabsTrigger value="contracts">
            Harga Kontrak Buyer
          </TabsTrigger>
          <TabsTrigger value="returns">
            Retur Penjualan ({salesReturns.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="orders" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PeriodFilterChips value={soPeriod} onChange={setSoPeriod} />
            <DensityToggleButton />
          </div>

          {filteredSos.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={soSelection.allVisibleSelected}
                  indeterminate={soSelection.someVisibleSelected}
                  onChange={soSelection.toggleAllVisible}
                  ariaLabel="Pilih semua Sales Order"
                />
                <span>Pilih Semua ({filteredSos.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={soSelection.selectedCount}
            itemLabel="Sales Order"
            onClear={soSelection.clearSelection}
            actions={[
              {
                id: 'export-so-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedSos,
              },
              ...(canCreate && selectedDraftSoIds.length > 0
                ? [
                    {
                      id: 'confirm-so-bulk',
                      label: `Konfirmasi Draft (${selectedDraftSoIds.length})`,
                      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                      variant: 'accent' as const,
                      onClick: async () => {
                        await erp.bulkConfirmSalesOrders(selectedDraftSoIds);
                        soSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canDelete
                ? [
                    {
                      id: 'delete-so-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${soSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteSalesOrders(Array.from(soSelection.selectedIds));
                        soSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

      {/* Mobile SO Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedSos.items.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500">
              Belum ada data Sales Order.
            </CardContent>
          </Card>
        ) : (
          pagedSos.items.map((so) => {
            const canShipSo =
              canDeliver && ['Confirmed', 'Partially Delivered'].includes(so.status);
            return (
            <Card key={`m_so_${so.id}`} className={soSelection.isSelected(so.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
              <CardContent className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <SelectCheckbox
                      checked={soSelection.isSelected(so.id)}
                      onChange={() => soSelection.toggleOne(so.id)}
                      ariaLabel={`Pilih SO ${so.soNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#0B1B3A] text-sm">{so.soNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {so.invoiceNumber ? `Inv: ${so.invoiceNumber}` : `${so.items.length} item`} · Tempo {so.dueDate || '-'}
                      </div>
                    </div>
                  </div>
                  <StatusLabel status={so.status} tone={getSoTone(so.status)} />
                </div>

                <div className="space-y-1">
                  <div className="font-semibold text-[#0B1B3A]">{so.customerName}</div>
                  <div className="text-[11px] text-slate-500">Gudang: {so.warehouseName}</div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] px-3 py-2.5">
                  <span className="text-[11px] text-slate-500">Total Order</span>
                  <span className="font-mono tabular-nums font-bold text-[#0B1B3A] text-sm">
                    {formatCurrency(so.totalAmount, so.currency)}
                  </span>
                </div>

                <div className={canShipSo ? 'grid grid-cols-2 gap-2 pt-1' : 'pt-1'}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={canShipSo ? '' : 'w-full'}
                    onClick={() => openSoDetail(so, false)}
                  >
                    Detail SO
                  </Button>
                  {canShipSo && (
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={() => openSoDetail(so, true)}
                    >
                      <Truck className="h-3.5 w-3.5" />
                      Kirim Barang
                    </Button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Alur dokumen SO ${so.soNumber}`}
                      onClick={() => openDetailDrawer({ entityType: 'sales_order', id: so.id })}
                    >
                      Alur
                    </Button>
                    {canCreate && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Duplikat SO ${so.soNumber}`}
                        onClick={() => triggerCloneDraft('so', so.id)}
                      >
                        <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
                        Duplikat
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Preview SO ${so.soNumber}`}
                      onClick={() => {
                        const cust = state.customers.find((c) => c.id === so.customerId);
                        const wh = state.warehouses.find((w) => w.id === so.warehouseId);
                        openPrintPreview(
                          buildSalesOrderPrintDoc(so, state.settings, cust, wh),
                          () => exportSalesOrderPdf(so, state.settings, cust, wh)
                        );
                      }}
                    >
                      <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                      Preview SO
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Preview Surat Jalan ${so.soNumber}`}
                      onClick={() => {
                        const cust = state.customers.find((c) => c.id === so.customerId);
                        const wh = state.warehouses.find((w) => w.id === so.warehouseId);
                        openPrintPreview(
                          buildSuratJalanPrintDoc(so, state.settings, cust, wh),
                          () => exportSuratJalanPdf(so, state.settings, cust, wh)
                        );
                      }}
                    >
                      <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                      SJ
                    </Button>
                  </div>
                  {canDelete && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus SO ${so.soNumber}`}
                      onClick={() => setConfirmDeleteSo(so)}
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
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
          totalItems={pagedSos.totalItems}
          currentPage={pagedSos.currentPage}
          totalPages={pagedSos.totalPages}
          pageSize={pagedSos.pageSize}
          startIndex={pagedSos.startIndex}
          endIndex={pagedSos.endIndex}
          onPageChange={setSoPage}
          onPageSizeChange={setSoPageSize}
        />
      </div>

      {/* Desktop SO Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={soSelection.allVisibleSelected}
                    indeterminate={soSelection.someVisibleSelected}
                    onChange={soSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Sales Order"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Nomor SO</th>
                <th className="py-3 px-3 font-semibold">Customer</th>
                <th className="py-3 px-3 font-semibold">Gudang Pengirim</th>
                <th className="py-3 px-3 font-semibold">Jatuh Tempo</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedSos.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Belum ada data Sales Order.
                  </td>
                </tr>
              ) : (
                pagedSos.items.map((so) => (
                  <tr key={so.id} className={soSelection.isSelected(so.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                    <td className="py-3 pl-4 pr-2">
                      <SelectCheckbox
                        checked={soSelection.isSelected(so.id)}
                        onChange={() => soSelection.toggleOne(so.id)}
                        ariaLabel={`Pilih SO ${so.soNumber}`}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{so.soNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {so.invoiceNumber ? `Invoice: ${so.invoiceNumber}` : `${so.items.length} item`}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">{so.customerName}</td>
                    <td className="py-3 px-3 text-slate-600">{so.warehouseName}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600">
                      {so.dueDate || '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(so.totalAmount, so.currency)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusLabel status={so.status} tone={getSoTone(so.status)} />
                    </td>
                    <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap sticky-action-col">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur dokumen SO ${so.soNumber}`}
                        onClick={() => openDetailDrawer({ entityType: 'sales_order', id: so.id })}
                      >
                        Alur
                      </Button>
                      {canCreate && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat SO ${so.soNumber}`}
                          onClick={() => triggerCloneDraft('so', so.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview SO ${so.soNumber}`}
                        onClick={() => {
                          const cust = state.customers.find((c) => c.id === so.customerId);
                          const wh = state.warehouses.find((w) => w.id === so.warehouseId);
                          openPrintPreview(
                            buildSalesOrderPrintDoc(so, state.settings, cust, wh),
                            () => exportSalesOrderPdf(so, state.settings, cust, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                        SO
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview Surat Jalan ${so.soNumber}`}
                        onClick={() => {
                          const cust = state.customers.find((c) => c.id === so.customerId);
                          const wh = state.warehouses.find((w) => w.id === so.warehouseId);
                          openPrintPreview(
                            buildSuratJalanPrintDoc(so, state.settings, cust, wh),
                            () => exportSuratJalanPdf(so, state.settings, cust, wh)
                          );
                        }}
                      >
                        <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                        SJ
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openSoDetail(so, false)}
                      >
                        Detail
                      </Button>
                      {canDeliver &&
                        ['Confirmed', 'Partially Delivered'].includes(so.status) && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => openSoDetail(so, true)}
                          >
                            <Truck className="h-3.5 w-3.5" />
                            Kirim Barang
                          </Button>
                        )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus SO ${so.soNumber}`}
                          onClick={() => setConfirmDeleteSo(so)}
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedSos.totalItems}
            currentPage={pagedSos.currentPage}
            totalPages={pagedSos.totalPages}
            pageSize={pagedSos.pageSize}
            startIndex={pagedSos.startIndex}
            endIndex={pagedSos.endIndex}
            onPageChange={setSoPage}
            onPageSizeChange={setSoPageSize}
          />
        </div>
      </Card>
        </TabsContent>

        {/* TAB 2: SALES QUOTATIONS */}
        <TabsContent value="quotations" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3.5">
            <div>
              <div className="text-sm font-semibold text-[#0B1B3A]">
                Penawaran Harga Resmi (Sales Quotation)
              </div>
              <div className="text-xs text-slate-500">
                Terapkan harga kontrak buyer otomatis, ekspor PDF dengan QR verifikasi, dan konversi 1 klik menjadi Sales Order.
              </div>
            </div>
            {canQuotation && (
              <Button
                type="button"
                variant="accent"
                size="sm"
                onClick={openQuotationModal}
                className="w-full sm:w-auto shrink-0"
              >
                <Plus className="h-4 w-4" />
                Buat Quotation
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <PeriodFilterChips value={qtPeriod} onChange={setQtPeriod} />
            <DensityToggleButton />
          </div>

          {filteredQts.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={qtSelection.allVisibleSelected}
                  indeterminate={qtSelection.someVisibleSelected}
                  onChange={qtSelection.toggleAllVisible}
                  ariaLabel="Pilih semua Sales Quotation"
                />
                <span>Pilih Semua ({filteredQts.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={qtSelection.selectedCount}
            itemLabel="Quotation"
            onClear={qtSelection.clearSelection}
            actions={[
              {
                id: 'export-qt-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedQts,
              },
              ...(canQuotation && selectedDraftQtIds.length > 0
                ? [
                    {
                      id: 'send-qt-bulk',
                      label: `Tandai Sent (${selectedDraftQtIds.length})`,
                      variant: 'outline' as const,
                      onClick: async () => {
                        await erp.bulkUpdateQuotationStatuses(selectedDraftQtIds, 'Sent');
                        qtSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canQuotation && selectedRejectableQtIds.length > 0
                ? [
                    {
                      id: 'reject-qt-bulk',
                      label: `Tandai Rejected (${selectedRejectableQtIds.length})`,
                      variant: 'outline' as const,
                      onClick: async () => {
                        await erp.bulkUpdateQuotationStatuses(selectedRejectableQtIds, 'Rejected');
                        qtSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canDelete
                ? [
                    {
                      id: 'delete-qt-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${qtSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteQuotations(Array.from(qtSelection.selectedIds));
                        qtSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {pagedQts.items.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  Belum ada data penawaran harga (Quotation).
                </CardContent>
              </Card>
            ) : (
              pagedQts.items.map((qt) => (
                <Card key={`m_qt_${qt.id}`} className={qtSelection.isSelected(qt.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
                  <CardContent className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <SelectCheckbox
                          checked={qtSelection.isSelected(qt.id)}
                          onChange={() => qtSelection.toggleOne(qt.id)}
                          ariaLabel={`Pilih Quotation ${qt.quotationNumber}`}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-[#0B1B3A] text-sm">
                            {qt.quotationNumber}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Berlaku s/d {qt.validUntil}
                          </div>
                        </div>
                      </div>
                      <StatusLabel
                        status={qt.status}
                        tone={
                          qt.status === 'Converted' || qt.status === 'Accepted'
                            ? 'success'
                            : qt.status === 'Rejected' || qt.status === 'Expired'
                            ? 'danger'
                            : qt.status === 'Sent'
                            ? 'info'
                            : 'neutral'
                        }
                      />
                    </div>
                    <div className="font-semibold text-[#0B1B3A]">{qt.customerName}</div>
                    <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] p-2.5">
                      <span className="text-slate-500">{qt.items.length} item</span>
                      <span className="font-mono font-bold text-[#0B1B3A]">
                        {formatCurrency(qt.totalAmount, qt.currency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur quotation ${qt.quotationNumber}`}
                        onClick={() => openDetailDrawer({ entityType: 'sales_quotation', id: qt.id })}
                      >
                        Alur
                      </Button>
                      {canQuotation && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat quotation ${qt.quotationNumber}`}
                          onClick={() => triggerCloneDraft('quotation', qt.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Cetak Preview Quotation ${qt.quotationNumber}`}
                        onClick={() => {
                          const cust = state.customers.find((c) => c.id === qt.customerId);
                          const wh = state.warehouses.find((w) => w.id === qt.warehouseId);
                          openPrintPreview(
                            buildSalesQuotationPrintDoc(qt, state.settings, cust, wh),
                            () => exportSalesQuotationPdf(qt, state.settings, cust, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                        Cetak
                      </Button>
                      {canQuotation && qt.status === 'Draft' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void erp.updateQuotationStatus(qt.id, 'Sent')}
                        >
                          Tandai Sent
                        </Button>
                      )}
                      {canQuotation && qt.status === 'Sent' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void erp.updateQuotationStatus(qt.id, 'Accepted')}
                        >
                          Accept
                        </Button>
                      )}
                      {canCreate && qt.status !== 'Converted' && qt.status !== 'Rejected' && (
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          onClick={() => void erp.convertQuotationToSo(qt.id)}
                        >
                          Konversi ke SO
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus quotation ${qt.quotationNumber}`}
                          onClick={() =>
                            setConfirmItemDelete({
                              title: 'Hapus Sales Quotation?',
                              description: 'Dokumen penawaran harga ini akan dihapus permanen.',
                              detail: `${qt.quotationNumber} · ${qt.customerName} (${qt.status})`,
                              onConfirm: async () => {
                                await erp.deleteSalesQuotation(qt.id);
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
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          <div className="md:hidden">
            <TablePaginationBar
              totalItems={pagedQts.totalItems}
              currentPage={pagedQts.currentPage}
              totalPages={pagedQts.totalPages}
              pageSize={pagedQts.pageSize}
              startIndex={pagedQts.startIndex}
              endIndex={pagedQts.endIndex}
              onPageChange={setQtPage}
              onPageSizeChange={setQtPageSize}
            />
          </div>

          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto erp-table-scroll">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={qtSelection.allVisibleSelected}
                        indeterminate={qtSelection.someVisibleSelected}
                        onChange={qtSelection.toggleAllVisible}
                        ariaLabel="Pilih semua Sales Quotation"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">No. Quotation</th>
                    <th className="py-3 px-3 font-semibold">Buyer / Customer</th>
                    <th className="py-3 px-3 font-semibold">Gudang</th>
                    <th className="py-3 px-3 font-semibold">Berlaku s/d</th>
                    <th className="py-3 px-3 font-semibold text-right">Total</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedQts.items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        Belum ada data Quotation.
                      </td>
                    </tr>
                  ) : (
                    pagedQts.items.map((qt) => (
                      <tr key={qt.id} className={qtSelection.isSelected(qt.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={qtSelection.isSelected(qt.id)}
                            onChange={() => qtSelection.toggleOne(qt.id)}
                            ariaLabel={`Pilih Quotation ${qt.quotationNumber}`}
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-semibold text-[#0B1B3A]">{qt.quotationNumber}</div>
                          {qt.convertedSoNumber && (
                            <div className="text-[11px] font-mono text-emerald-700">
                              → {qt.convertedSoNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800">{qt.customerName}</td>
                        <td className="py-2.5 px-3 text-slate-600">{qt.warehouseName}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                          {qt.validUntil}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(qt.totalAmount, qt.currency)}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusLabel
                            status={qt.status}
                            tone={
                              qt.status === 'Converted' || qt.status === 'Accepted'
                                ? 'success'
                                : qt.status === 'Rejected' || qt.status === 'Expired'
                                ? 'danger'
                                : qt.status === 'Sent'
                                ? 'info'
                                : 'neutral'
                            }
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Alur quotation ${qt.quotationNumber}`}
                            onClick={() => openDetailDrawer({ entityType: 'sales_quotation', id: qt.id })}
                          >
                            Alur
                          </Button>
                          {canQuotation && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Duplikat quotation ${qt.quotationNumber}`}
                              onClick={() => triggerCloneDraft('quotation', qt.id)}
                            >
                              <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
                              Duplikat
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Cetak Preview Quotation ${qt.quotationNumber}`}
                            onClick={() => {
                              const cust = state.customers.find((c) => c.id === qt.customerId);
                              const wh = state.warehouses.find((w) => w.id === qt.warehouseId);
                              openPrintPreview(
                                buildSalesQuotationPrintDoc(qt, state.settings, cust, wh),
                                () => exportSalesQuotationPdf(qt, state.settings, cust, wh)
                              );
                            }}
                          >
                            <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                            Cetak
                          </Button>
                          {canQuotation && qt.status === 'Draft' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void erp.updateQuotationStatus(qt.id, 'Sent')}
                            >
                              Sent
                            </Button>
                          )}
                          {canQuotation && qt.status === 'Sent' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void erp.updateQuotationStatus(qt.id, 'Accepted')}
                            >
                              Accept
                            </Button>
                          )}
                          {canCreate && qt.status !== 'Converted' && qt.status !== 'Rejected' && (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => void erp.convertQuotationToSo(qt.id)}
                            >
                              Konversi ke SO
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus quotation ${qt.quotationNumber}`}
                              onClick={() =>
                                setConfirmItemDelete({
                                  title: 'Hapus Sales Quotation?',
                                  description: 'Dokumen penawaran harga ini akan dihapus permanen.',
                                  detail: `${qt.quotationNumber} · ${qt.customerName} (${qt.status})`,
                                  onConfirm: async () => {
                                    await erp.deleteSalesQuotation(qt.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <TablePaginationBar
                totalItems={pagedQts.totalItems}
                currentPage={pagedQts.currentPage}
                totalPages={pagedQts.totalPages}
                pageSize={pagedQts.pageSize}
                startIndex={pagedQts.startIndex}
                endIndex={pagedQts.endIndex}
                onPageChange={setQtPage}
                onPageSizeChange={setQtPageSize}
              />
            </div>
          </Card>
        </TabsContent>

        {/* TAB 3: BUYER CONTRACT PRICES */}
        <TabsContent value="contracts" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Daftar Harga Kontrak Khusus Buyer (Contract Pricing)</CardTitle>
              <p className="text-xs text-slate-500">
                Harga kontrak otomatis diterapkan saat Sales membuat Quotation atau Sales Order sesuai minimal kuantitas dan masa berlaku.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1 flex-1 max-w-md">
                  <Label htmlFor="contract-cus">Pilih Buyer / Customer</Label>
                  <NativeSelect
                    id="contract-cus"
                    value={contractCustomerId}
                    onChange={(e) => selectContractCustomer(e.target.value)}
                  >
                    {state.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.contractPrices?.length || 0} kontrak)
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {canContract && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const firstProd = state.products[0];
                      if (!firstProd) return;
                      setContractDraftTiers((prev) => [
                        ...prev,
                        {
                          productId: firstProd.id,
                          currency: firstProd.currency,
                          minQty: 1,
                          unitPrice: firstProd.sellPrice,
                          validUntil: '2027-12-31',
                        },
                      ]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Item Kontrak
                  </Button>
                )}
              </div>

              {contractDraftTiers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  Belum ada harga kontrak khusus untuk buyer ini. Klik &ldquo;Tambah Item Kontrak&rdquo; untuk menambahkan.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[440px] overflow-y-auto pr-1">
                  {contractDraftTiers.map((tier, idx) => (
                    <div
                      key={`tier_${idx}`}
                      className="grid grid-cols-12 gap-2.5 items-end rounded-lg border border-slate-200 bg-[#F4F7FB] p-3 text-xs"
                    >
                      <div className="col-span-12 sm:col-span-4 space-y-1">
                        <Label className="text-[11px]">Produk</Label>
                        <NativeSelect
                          disabled={!canContract}
                          value={tier.productId}
                          onChange={(e) =>
                            setContractDraftTiers((prev) =>
                              prev.map((t, i) =>
                                i === idx ? { ...t, productId: e.target.value } : t
                              )
                            )
                          }
                        >
                          {state.products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.sku} — {p.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">Mata Uang</Label>
                        <NativeSelect
                          disabled={!canContract}
                          value={tier.currency || 'IDR'}
                          onChange={(e) =>
                            setContractDraftTiers((prev) =>
                              prev.map((t, i) =>
                                i === idx ? { ...t, currency: e.target.value as CurrencyCode } : t
                              )
                            )
                          }
                        >
                          <option value="IDR">IDR</option>
                          <option value="USD">USD</option>
                        </NativeSelect>
                      </div>
                      <div className="col-span-4 sm:col-span-1 space-y-1">
                        <Label className="text-[11px]">Min Qty</Label>
                        <Input
                          disabled={!canContract}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={String(tier.minQty || 1)}
                          onChange={(e) => {
                            const clean = sanitizeDigits(e.target.value);
                            setContractDraftTiers((prev) =>
                              prev.map((t, i) =>
                                i === idx ? { ...t, minQty: clean ? Number(clean) : 1 } : t
                              )
                            );
                          }}
                          className="font-mono text-right bg-white"
                        />
                      </div>
                      <div className="col-span-8 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">Harga Kontrak</Label>
                        <Input
                          disabled={!canContract}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={String(tier.unitPrice || 0)}
                          onChange={(e) => {
                            const clean = sanitizeDigits(e.target.value);
                            setContractDraftTiers((prev) =>
                              prev.map((t, i) =>
                                i === idx ? { ...t, unitPrice: clean ? Number(clean) : 0 } : t
                              )
                            );
                          }}
                          className="font-mono text-right bg-white"
                        />
                      </div>
                      <div className="col-span-9 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">Berlaku s/d</Label>
                        <Input
                          disabled={!canContract}
                          type="date"
                          value={tier.validUntil || ''}
                          onChange={(e) =>
                            setContractDraftTiers((prev) =>
                              prev.map((t, i) =>
                                i === idx ? { ...t, validUntil: e.target.value } : t
                              )
                            )
                          }
                          className="bg-white"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1 flex justify-end">
                        {canContract && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setContractDraftTiers((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {canContract && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="accent"
                    onClick={() =>
                      void erp.saveCustomerContractPrices(contractCustomerId, contractDraftTiers)
                    }
                  >
                    Simpan Harga Kontrak Buyer
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: SALES RETURNS (CREDIT NOTE) */}
        <TabsContent value="returns" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3.5">
            <div>
              <div className="text-sm font-semibold text-[#0B1B3A]">
                Retur Penjualan / Credit Note ({salesReturns.length})
              </div>
              <div className="text-xs text-slate-500">
                Retur dari buyer mengembalikan stok ke gudang dan membalikkan omzet, PPN Keluaran, serta HPP otomatis.
              </div>
            </div>
            {canReturn && returnableSos.length > 0 && (
              <Button
                type="button"
                variant="accent"
                size="sm"
                onClick={openReturnModal}
                className="w-full sm:w-auto shrink-0"
              >
                <RotateCcw className="h-4 w-4" />
                Ajukan Retur Penjualan
              </Button>
            )}
          </div>

          {salesReturns.length > 0 && (
            <div className="flex items-center justify-between gap-2 md:hidden px-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={retSelection.allVisibleSelected}
                  indeterminate={retSelection.someVisibleSelected}
                  onChange={retSelection.toggleAllVisible}
                  ariaLabel="Pilih semua Retur Penjualan"
                />
                <span>Pilih Semua ({salesReturns.length})</span>
              </label>
            </div>
          )}

          <BulkActionBar
            selectedCount={retSelection.selectedCount}
            itemLabel="retur penjualan"
            onClear={retSelection.clearSelection}
            actions={[
              {
                id: 'export-sret-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: exportSelectedReturns,
              },
              ...(canInvoice && selectedPendingRetIds.length > 0
                ? [
                    {
                      id: 'complete-sret-bulk',
                      label: `Selesaikan (${selectedPendingRetIds.length})`,
                      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                      variant: 'accent' as const,
                      onClick: async () => {
                        await erp.bulkCompleteGoodsReturns(selectedPendingRetIds);
                        retSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canReturn && selectedPendingRetIds.length > 0
                ? [
                    {
                      id: 'cancel-sret-bulk',
                      label: `Batalkan (${selectedPendingRetIds.length})`,
                      variant: 'outline' as const,
                      onClick: async () => {
                        await erp.bulkCancelGoodsReturns(selectedPendingRetIds);
                        retSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canDelete
                ? [
                    {
                      id: 'delete-sret-bulk',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: `Konfirmasi Hapus (${retSelection.selectedCount})`,
                      onClick: async () => {
                        await erp.bulkDeleteGoodsReturns(Array.from(retSelection.selectedIds));
                        retSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {salesReturns.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  Belum ada dokumen retur penjualan.
                </CardContent>
              </Card>
            ) : (
              salesReturns.map((ret) => (
                <Card key={`m_sret_${ret.id}`} className={retSelection.isSelected(ret.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}>
                  <CardContent className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <SelectCheckbox
                          checked={retSelection.isSelected(ret.id)}
                          onChange={() => retSelection.toggleOne(ret.id)}
                          ariaLabel={`Pilih retur ${ret.returnNumber}`}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-[#0B1B3A]">{ret.returnNumber}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            Ref: {ret.referenceOrderNumber} · {ret.returnDate}
                          </div>
                        </div>
                      </div>
                      <StatusLabel
                        status={ret.status}
                        tone={
                          ret.status === 'Completed'
                            ? 'success'
                            : ret.status === 'Cancelled'
                            ? 'danger'
                            : 'warning'
                        }
                      />
                    </div>
                    <div className="font-semibold text-[#0B1B3A]">{ret.counterpartyName}</div>
                    <div className="text-[11px] text-slate-600">{ret.reason}</div>
                    <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] p-2.5">
                      <span className="text-slate-500">{ret.items.length} item</span>
                      <span className="font-mono font-bold text-[#0B1B3A]">
                        {formatCurrency(ret.totalAmount, ret.currency)}
                      </span>
                    </div>
                    {(ret.status === 'Pending' || canDelete) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {ret.status === 'Pending' && canInvoice && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            className="flex-1"
                            onClick={() => void erp.completeGoodsReturn(ret.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Selesaikan &amp; Posting
                          </Button>
                        )}
                        {ret.status === 'Pending' && canReturn && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void erp.cancelGoodsReturn(ret.id)}
                            className="text-red-600 border-red-200"
                          >
                            Batalkan
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus retur ${ret.returnNumber}`}
                            onClick={() =>
                              setConfirmItemDelete({
                                title: 'Hapus Riwayat Retur Penjualan?',
                                description: 'Catatan retur penjualan yang dipilih akan dihapus permanen.',
                                detail: `${ret.returnNumber} · ${ret.counterpartyName} (${ret.status})`,
                                onConfirm: async () => {
                                  await erp.deleteGoodsReturn(ret.id);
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
              ))
            )}
          </div>

          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={retSelection.allVisibleSelected}
                        indeterminate={retSelection.someVisibleSelected}
                        onChange={retSelection.toggleAllVisible}
                        ariaLabel="Pilih semua Retur Penjualan"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">No. Retur</th>
                    <th className="py-3 px-3 font-semibold">Ref SO</th>
                    <th className="py-3 px-3 font-semibold">Buyer</th>
                    <th className="py-3 px-3 font-semibold">Alasan</th>
                    <th className="py-3 px-3 font-semibold text-right">Nilai Credit Note</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesReturns.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        Belum ada dokumen retur penjualan.
                      </td>
                    </tr>
                  ) : (
                    salesReturns.map((ret) => (
                      <tr key={ret.id} className={retSelection.isSelected(ret.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'}>
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={retSelection.isSelected(ret.id)}
                            onChange={() => retSelection.toggleOne(ret.id)}
                            ariaLabel={`Pilih retur ${ret.returnNumber}`}
                          />
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1B3A]">
                          {ret.returnNumber}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{ret.referenceOrderNumber}</td>
                        <td className="py-2.5 px-3 font-medium">{ret.counterpartyName}</td>
                        <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">{ret.reason}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(ret.totalAmount, ret.currency)}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusLabel
                            status={ret.status}
                            tone={
                              ret.status === 'Completed'
                                ? 'success'
                                : ret.status === 'Cancelled'
                                ? 'danger'
                                : 'warning'
                            }
                          />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                          {ret.status === 'Pending' && canInvoice && (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => void erp.completeGoodsReturn(ret.id)}
                            >
                              Selesaikan &amp; Posting
                            </Button>
                          )}
                          {ret.status === 'Pending' && canReturn && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void erp.cancelGoodsReturn(ret.id)}
                              className="text-red-600 border-red-200"
                            >
                              Batalkan
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus retur ${ret.returnNumber}`}
                              onClick={() =>
                                setConfirmItemDelete({
                                  title: 'Hapus Riwayat Retur Penjualan?',
                                  description: 'Catatan retur penjualan yang dipilih akan dihapus permanen.',
                                  detail: `${ret.returnNumber} · ${ret.counterpartyName} (${ret.status})`,
                                  onConfirm: async () => {
                                    await erp.deleteGoodsReturn(ret.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* CREATE SO MODAL */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>Buat Sales Order Baru</DialogTitle>
            <DialogDescription>
              Lengkapi tujuan pengiriman, item produk, atau jasa tambahan. Stok gudang diverifikasi otomatis.
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              if (isSubmittingSo) return;

              const finalCustomerId = effectiveCustomerId;
              const finalWarehouseId = effectiveWarehouseId;
              if (!finalCustomerId || !finalWarehouseId) {
                toast.error('Data Customer atau Gudang sumber belum tersedia.');
                return;
              }
              if (!dueDate.trim()) {
                toast.error('Tanggal Jatuh Tempo wajib diisi.');
                return;
              }
              if (draftItems.length === 0) {
                toast.error('Minimal 1 item produk/jasa wajib diisi.');
                return;
              }
              const invalidManualIdx = draftItems.findIndex(
                (it) => (it.isManualService || (it.isService && !state.products.some((p) => p.id === it.productId))) && !(it.productName || '').trim()
              );
              if (invalidManualIdx >= 0) {
                toast.error(`Nama jasa pada baris ke-${invalidManualIdx + 1} wajib diisi.`);
                return;
              }
              const invalidQtyIdx = draftItems.findIndex((it) => !it.qty || it.qty <= 0);
              if (invalidQtyIdx >= 0) {
                toast.error(`Kuantitas pada baris ke-${invalidQtyIdx + 1} harus lebih dari 0.`);
                return;
              }
              if (soPaymentTerm === 'Custom' && !soPaymentTermCustom.trim()) {
                toast.error('Termin pembayaran Custom wajib diisi.');
                return;
              }

              const finalCust = state.customers.find((c) => c.id === finalCustomerId);
              const finalWh = state.warehouses.find((w) => w.id === finalWarehouseId);
              const finalDeliveryLocation =
                soDeliveryLocation.trim() ||
                getDefaultSalesDeliveryLocation(soIncoterm, finalCust, finalWh);

              setIsSubmittingSo(true);
              try {
                const ok = await erp.createSalesOrder({
                  customerId: finalCustomerId,
                  warehouseId: finalWarehouseId,
                  currency,
                  dueDate,
                  notes,
                  paymentTerm: soPaymentTerm,
                  paymentTermCustom: soPaymentTermCustom,
                  incoterm: soIncoterm,
                  deliveryLocation: finalDeliveryLocation,
                  termsAndConditions: soTerms,
                  quotationId: soSourceQuotationId || undefined,
                  quotationNumber: soSourceQuotationNumber || undefined,
                  items: draftItems,
                  confirmImmediately: stockCheck.sufficient,
                });
                if (ok) {
                  setCreateOpen(false);
                  setNotes('');
                  setSoSourceQuotationId('');
                  setSoSourceQuotationNumber('');
                }
              } finally {
                setIsSubmittingSo(false);
              }
            }}
          >
            <DialogBody>
              {/* Section 1: Header Info */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Informasi Pesanan
                  </div>
                  {state.salesQuotations.filter((q) => q.status !== 'Rejected').length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <Label htmlFor="so-copy-qt" className="text-[11px] text-slate-500 whitespace-nowrap">
                        Salin dari Quotation:
                      </Label>
                      <NativeSelect
                        id="so-copy-qt"
                        value={soSourceQuotationId}
                        onChange={(e) => applyQuotationToCreateSo(e.target.value)}
                        className="h-8 min-h-[32px] md:min-h-[32px] text-xs w-56"
                      >
                        <option value="">-- Input Manual (Tanpa Ref. QT) --</option>
                        {state.salesQuotations
                          .filter((q) => q.status !== 'Rejected')
                          .map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.quotationNumber} · {q.customerName}
                            </option>
                          ))}
                      </NativeSelect>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="so-cus">Customer / Buyer</Label>
                    <NativeSelect
                      id="so-cus"
                      value={customerId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCustomerId(nextId);
                        setDraftItems((prev) => applyContractPricesToItems(prev, nextId, currency));
                        const cus = state.customers.find((c) => c.id === nextId);
                        const wh = state.warehouses.find((w) => w.id === warehouseId);
                        if (cus && !soSourceQuotationId) {
                          const mapped = mapCustomerToPaymentTerm(cus);
                          setSoPaymentTerm(mapped.paymentTerm);
                          setSoPaymentTermCustom(mapped.paymentTermCustom);
                          setDueDate(
                            computeDueDateFromPaymentTerm(mapped.paymentTerm, mapped.paymentTermCustom)
                          );
                          setSoDeliveryLocation(
                            getDefaultSalesDeliveryLocation(soIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.paymentScheme || `NET ${c.paymentTermDays}`} · {getPartnerVerificationStatus(c)})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="so-wh">Gudang Sumber</Label>
                    <NativeSelect
                      id="so-wh"
                      value={warehouseId}
                      onChange={(e) => {
                        const nextWhId = e.target.value;
                        setWarehouseId(nextWhId);
                        if (soIncoterm.startsWith('EXW')) {
                          const wh = state.warehouses.find((w) => w.id === nextWhId);
                          setSoDeliveryLocation(
                            getDefaultSalesDeliveryLocation(soIncoterm, selectedCustomer, wh)
                          );
                        }
                      }}
                    >
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 col-span-1 lg:col-span-2">
                    <Label htmlFor="so-curr">Mata Uang</Label>
                    <NativeSelect
                      id="so-curr"
                      value={currency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as CurrencyCode;
                        setCurrency(nextCurr);
                        setDraftItems((prev) => applyContractPricesToItems(prev, customerId, nextCurr));
                      }}
                    >
                      <option value="IDR">IDR (Rupiah)</option>
                      <option value="USD">USD (Dollar)</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 col-span-1 lg:col-span-2">
                    <Label htmlFor="so-due">Jatuh Tempo</Label>
                    <Input
                      id="so-due"
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                    />
                  </div>
                </div>

                {selectedCustomer && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Skema Bayar:{' '}
                        <strong className="text-[#0B1B3A]">
                          {selectedCustomer.paymentScheme || `NET ${selectedCustomer.paymentTermDays} Hari`}
                        </strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        Status:{' '}
                        <strong className="text-[#0B1B3A]">
                          {getPartnerVerificationStatus(selectedCustomer)}
                        </strong>
                      </span>
                    </div>
                    {isBuyerTopScheme(selectedCustomer) && (
                      <div className="font-mono text-[11px] text-slate-600">
                        AR: {formatCurrency(openArIdr, 'IDR')}
                        {overdueArIdr > 0 && (
                          <span className="text-red-600 font-semibold">
                            {' '}
                            (Overdue: {formatCurrency(overdueArIdr, 'IDR')})
                          </span>
                        )}{' '}
                        / Limit:{' '}
                        <strong className="text-[#0B1B3A]">
                          {formatCurrency(selectedCustomer.creditLimit, 'IDR')}
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                {soApprovalEval.blocked ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Transaksi Diblokir</div>
                      <div>{soApprovalEval.blockReason}</div>
                    </div>
                  </div>
                ) : soApprovalEval.needsApproval ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        Memerlukan Approval {soApprovalEval.requiredApproverRole} (Disimpan sebagai Draft &amp; Dikirim ke Approval Center)
                      </div>
                      {soApprovalEval.triggerSummary && (
                        <div className="text-[11px] font-medium">{soApprovalEval.triggerSummary}</div>
                      )}
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                        {soApprovalEval.triggerReasons.map((r, i) => (
                          <li key={i}>{formatApprovalTriggerReasonLabel(r)}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : !buyerEligibility.allowed ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Persetujuan Admin / Credit Limit Diperlukan</div>
                      <div>{buyerEligibility.reason}</div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Section 2: Items & Services */}
              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Item Produk &amp; Jasa ({draftItems.length})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDraftItems((prev) => [...prev, buildManualServiceRow()])}
                      className="border-[#BFD9EF] text-[#154C7E] hover:bg-[#EBF3FA]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Service
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const p = state.products[0];
                        if (!p) return;
                        const resolved = resolveEffectiveUnitPrice(selectedCustomer, p, 1, currency, rate);
                        setDraftItems((prev) => [
                          ...prev,
                          {
                            productId: p.id,
                            qty: 1,
                            unitPrice: resolved.unitPrice,
                            listPrice: resolved.unitPrice,
                            discountPercent: 0,
                            isService: Boolean(p.isService),
                            isManualService: false,
                            productName: p.name,
                            sku: p.sku,
                            uomCode: p.uomCode,
                          },
                        ]);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Produk
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                  {/* Desktop Table Header */}
                  <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_76px_76px_138px_124px_34px] gap-2.5 px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <div>Produk / Jasa Manual</div>
                    <div className="text-right">Qty</div>
                    <div className="text-right">Diskon %</div>
                    <div className="text-right">Harga ({currency})</div>
                    <div className="text-right">Subtotal</div>
                    <div />
                  </div>

                  <div className="divide-y divide-slate-100">
                    {draftItems.map((row, idx) => {
                      const prod = state.products.find((p) => p.id === row.productId);
                      const isManualSvc = Boolean(row.isManualService || (row.isService && !prod));
                      const isSvc = Boolean(row.isService || prod?.isService);
                      const avail = prod?.warehouseStocks[effectiveWarehouseId] ?? 0;
                      const breakdown =
                        prod && !isSvc ? getProductStockBreakdown(prod.id, state, effectiveWarehouseId) : null;
                      const lineTotal = (row.qty || 0) * (row.unitPrice || 0);
                      const contractCheck =
                        prod && !isSvc
                          ? resolveEffectiveUnitPrice(selectedCustomer, prod, row.qty || 1, currency, rate)
                          : { isContractPrice: false, unitPrice: row.unitPrice };
                      const baseListPrice = row.listPrice ?? contractCheck.unitPrice ?? row.unitPrice;
                      const rowDiscountPct =
                        row.discountPercent !== undefined
                          ? row.discountPercent
                          : baseListPrice > 0 && row.unitPrice < baseListPrice
                            ? Math.round(((baseListPrice - row.unitPrice) / baseListPrice) * 10000) / 100
                            : 0;
                      return (
                        <div
                          key={row.productId && isManualSvc ? row.productId : `so_row_${idx}`}
                          className="p-3.5 md:py-3 md:px-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_76px_76px_138px_124px_34px] gap-2.5 items-start"
                        >
                          <div className="col-span-12 md:col-span-1 space-y-1">
                            <div className="flex items-center justify-between md:hidden">
                              <Label className="text-[11px] text-slate-500">
                                {isManualSvc ? `Service #${idx + 1}` : `Produk #${idx + 1}`}
                              </Label>
                              {draftItems.length > 1 && (
                                <button
                                  type="button"
                                  aria-label={`Hapus item SO ${idx + 1}`}
                                  onClick={() =>
                                    setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>

                            {isManualSvc ? (
                              <Input
                                required
                                aria-label={`Nama service SO ${idx + 1}`}
                                placeholder="Ketik nama jasa (misal: Jasa pengiriman, angkut, packing)"
                                value={row.productName || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, productName: val } : it))
                                  );
                                }}
                              />
                            ) : (
                              <NativeSelect
                                aria-label={`Produk SO ${idx + 1}`}
                                value={row.productId}
                                onChange={(e) => {
                                  const pid = e.target.value;
                                  const p = state.products.find((pr) => pr.id === pid);
                                  const resolved =
                                    p && !p.isService
                                      ? resolveEffectiveUnitPrice(selectedCustomer, p, row.qty || 1, currency, rate)
                                      : undefined;
                                  setDraftItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? {
                                            ...it,
                                            productId: pid,
                                            isService: Boolean(p?.isService),
                                            isManualService: false,
                                            productName: p?.name,
                                            sku: p?.sku,
                                            uomCode: p?.uomCode,
                                            listPrice: resolved?.unitPrice ?? p?.sellPrice ?? it.unitPrice,
                                            discountPercent: 0,
                                            unitPrice: resolved?.unitPrice ?? p?.sellPrice ?? it.unitPrice,
                                          }
                                        : it
                                    )
                                  );
                                }}
                              >
                                {state.products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.sku} — {p.name}
                                    {p.isService
                                      ? ' [Service / Non-Stok]'
                                      : ` (Stok: ${p.warehouseStocks[warehouseId] ?? 0})`}
                                  </option>
                                ))}
                              </NativeSelect>
                            )}

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] pl-0.5">
                              {isSvc ? (
                                <span className="text-[#154C7E] font-medium">
                                  Service / Non-Stok · Tidak memengaruhi stok &amp; HPP
                                </span>
                              ) : (
                                <span
                                  className={`font-mono ${
                                    avail >= row.qty && (!breakdown || breakdown.available >= row.qty)
                                      ? 'text-emerald-700'
                                      : 'text-red-600 font-semibold'
                                  }`}
                                >
                                  Gudang: {avail} {prod?.uomCode || ''}
                                  {breakdown &&
                                    ` · Direservasi SO: ${breakdown.reserved} · ATP Tersedia: ${breakdown.available}`}
                                </span>
                              )}
                              {contractCheck.isContractPrice && (
                                <span className="inline-flex items-center gap-1 font-medium text-[#8F670D]">
                                  <Tag className="h-3 w-3" />
                                  Harga kontrak diterapkan
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="col-span-4 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 md:hidden">Qty</Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              aria-label={`Qty SO ${idx + 1}`}
                              value={row.qty === 0 ? '' : String(row.qty)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                const nextQty = clean ? Number(clean) : 0;
                                const resolved =
                                  prod && !isSvc
                                    ? resolveEffectiveUnitPrice(
                                        selectedCustomer,
                                        prod,
                                        Math.max(1, nextQty),
                                        currency,
                                        rate
                                      )
                                    : undefined;
                                setDraftItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          qty: nextQty,
                                          unitPrice: resolved?.isContractPrice ? resolved.unitPrice : it.unitPrice,
                                        }
                                      : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-4 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 md:hidden">Diskon %</Label>
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              aria-label={`Diskon SO ${idx + 1}`}
                              value={rowDiscountPct === 0 ? '' : String(rowDiscountPct)}
                              placeholder="0"
                              onChange={(e) => {
                                const rawPct = Number(e.target.value);
                                const pct = Number.isFinite(rawPct)
                                  ? Math.max(0, Math.min(100, rawPct))
                                  : 0;
                                const listP = baseListPrice > 0 ? baseListPrice : row.unitPrice;
                                const discounted = Math.round(listP * (1 - pct / 100));
                                setDraftItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          listPrice: listP,
                                          discountPercent: pct,
                                          unitPrice: discounted,
                                        }
                                      : it
                                  )
                                );
                              }}
                              className={`text-right font-mono tabular-nums ${
                                rowDiscountPct > roleMaxDiscountPercent
                                  ? 'border-amber-400 bg-amber-50/70 text-amber-900'
                                  : ''
                              }`}
                            />
                            {rowDiscountPct > roleMaxDiscountPercent && (
                              <div className="text-[10px] font-semibold text-amber-700 text-right">
                                &gt; {roleMaxDiscountPercent}%
                              </div>
                            )}
                          </div>

                          <div className="col-span-4 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 md:hidden">
                              {isSvc ? `Biaya (${currency})` : `Harga (${currency})`}
                            </Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              aria-label={`Harga SO ${idx + 1}`}
                              value={row.unitPrice === 0 ? '' : String(row.unitPrice)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                const nextPrice = clean ? Number(clean) : 0;
                                const listP = baseListPrice > 0 ? baseListPrice : nextPrice;
                                const nextDisc =
                                  listP > 0 && nextPrice < listP
                                    ? Math.round(((listP - nextPrice) / listP) * 10000) / 100
                                    : 0;
                                setDraftItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          listPrice: listP,
                                          unitPrice: nextPrice,
                                          discountPercent: nextDisc,
                                        }
                                      : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-12 md:col-span-1 flex items-center justify-between md:justify-end md:min-h-[40px] pt-1 md:pt-0 text-xs font-mono tabular-nums font-semibold text-[#0B1B3A]">
                            <span className="text-slate-500 font-sans font-normal md:hidden">Subtotal</span>
                            <span>{formatCurrency(lineTotal, currency)}</span>
                          </div>

                          <div className="hidden md:flex items-center justify-center md:min-h-[40px]">
                            {draftItems.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus item SO ${idx + 1}`}
                                onClick={() =>
                                  setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {!stockCheck.sufficient && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
                    Stok gudang belum mencukupi untuk sebagian item — order akan disimpan sebagai Draft.
                  </div>
                )}
              </div>

              {/* Section 3: Notes */}
              <div className="border-t border-slate-100 pt-5 space-y-1.5">
                <Label htmlFor="so-notes">Catatan Order Tambahan (Opsional)</Label>
                <Textarea
                  id="so-notes"
                  placeholder="Instruksi pengiriman internal, jadwal bongkar, atau catatan tambahan..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-[64px]"
                />
              </div>

              {/* Section 4: Footer Left (Terms & Conditions) + Right (Ringkasan Total) */}
              <OrderTermsFormSection
                idPrefix="so"
                docType="SALES_ORDER"
                paymentTerm={soPaymentTerm}
                onPaymentTermChange={(term) => {
                  setSoPaymentTerm(term);
                  if (term !== 'Custom') {
                    setSoPaymentTermCustom('');
                    setDueDate(computeDueDateFromPaymentTerm(term));
                  }
                }}
                paymentTermCustom={soPaymentTermCustom}
                onPaymentTermCustomChange={(val) => {
                  setSoPaymentTermCustom(val);
                  setDueDate(computeDueDateFromPaymentTerm('Custom', val));
                }}
                incoterm={soIncoterm}
                onIncotermChange={(nextInc) => {
                  setSoIncoterm(nextInc);
                  const wh = state.warehouses.find((w) => w.id === warehouseId);
                  setSoDeliveryLocation(
                    getDefaultSalesDeliveryLocation(nextInc, selectedCustomer, wh)
                  );
                }}
                deliveryLocation={soDeliveryLocation}
                onDeliveryLocationChange={setSoDeliveryLocation}
                termsAndConditions={soTerms}
                onTermsAndConditionsChange={setSoTerms}
                sourceBadge={
                  soSourceQuotationNumber
                    ? `Disalin dari ${soSourceQuotationNumber}`
                    : selectedCustomer
                    ? `Default Buyer (${selectedCustomer.code})`
                    : undefined
                }
                onResetDefaultTerms={() => setSoTerms(getDefaultSalesOrderTerms())}
                currency={currency}
                subtotal={totals.subtotal}
                taxAmount={totals.taxAmount}
                totalAmount={totals.totalAmount}
                companyIsPkp={companyIsPkp}
                effectiveTaxRate={effectiveTaxRate}
                extraTotalsNode={
                  <div className="space-y-1 text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <span>Kesiapan Stok</span>
                      <span
                        className={`font-semibold ${
                          stockCheck.sufficient ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {stockCheck.sufficient ? 'Tersedia (Konfirmasi)' : 'Sebagian Kurang (Draft)'}
                      </span>
                    </div>
                  </div>
                }
              />
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-600">
                  Subtotal:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(totals.subtotal, currency)}
                  </strong>
                </span>
                <span className="text-slate-600">
                  {companyIsPkp ? `PPN (${effectiveTaxRate}%)` : 'PPN (Non-PKP · 0%)'}:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(totals.taxAmount, currency)}
                  </strong>
                </span>
                <span className="text-sm font-bold text-[#0B1B3A] font-mono tabular-nums">
                  Total: {formatCurrency(totals.totalAmount, currency)}
                </span>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 shrink-0">
                <Button type="button" variant="outline" disabled={isSubmittingSo} onClick={() => setCreateOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={soApprovalEval.blocked || isSubmittingSo}>
                  {isSubmittingSo
                    ? 'Menyimpan...'
                    : soApprovalEval.needsApproval
                      ? 'Ajukan Draft ke Approval Center'
                      : stockCheck.sufficient
                        ? 'Simpan & Konfirmasi SO'
                        : 'Simpan sebagai Draft'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* SO DETAIL + DELIVERY MODAL */}
      <Dialog open={!!selectedSo} onOpenChange={(open) => !open && setSelectedSoId(null)}>
        <DialogContent size="xl" structured>
          {selectedSo && (
            <>
              <DialogHeader structured>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <DialogTitle className="font-mono">{selectedSo.soNumber}</DialogTitle>
                    <DialogDescription>
                      {selectedSo.customerName} · Gudang: {selectedSo.warehouseName}
                    </DialogDescription>
                  </div>
                  <StatusLabel status={selectedSo.status} tone={getSoTone(selectedSo.status)} />
                </div>
              </DialogHeader>

              <DialogBody>

              {selectedSoCustomer && (
                <div className="rounded-lg border border-[#BFD9EF] bg-[#EBF3FA]/60 px-3 py-2.5 text-xs text-[#0B1B3A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <MapPin className="h-4 w-4 text-[#1B5E99] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Alamat Pengiriman: </span>
                      <span>{selectedSoCustomer.shippingAddress || selectedSoCustomer.address || '-'}</span>
                    </div>
                  </div>
                  <div className="text-[11px] font-medium shrink-0">
                    PIC Lapangan:{' '}
                    <strong>
                      {selectedSoCustomer.picWarehouseName || selectedSoCustomer.contactPerson || '-'}
                    </strong>{' '}
                    ({selectedSoCustomer.picWarehousePhone || selectedSoCustomer.phone || '-'})
                  </div>
                </div>
              )}

              {/* Mobile Line Items Cards */}
              <div className="space-y-2.5 md:hidden">
                {selectedSo.items.map((it, idx) => {
                  const lineKey = `line_${idx}`;
                  const rem = Math.max(0, it.qty - it.fulfilledQty);
                  const isSvc = isServiceOrderItem(it, state.products);
                  return (
                    <div
                      key={`m_so_it_${lineKey}_${it.productId}`}
                      className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A] flex items-center gap-1.5 flex-wrap">
                            <span>{it.productName}</span>
                            {isSvc && (
                              <span className="inline-flex px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E] text-[10px] font-semibold">
                                Non-Stok
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">{it.sku}</div>
                        </div>
                        <span className="font-mono font-semibold text-[#0B1B3A] shrink-0">
                          {formatCurrency(it.lineTotal, selectedSo.currency)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Order</span>
                          <span className="font-mono font-semibold">
                            {it.qty} {it.uomCode}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">Terkirim</span>
                          <span className="font-mono font-semibold text-[#1B5E99]">
                            {it.fulfilledQty} {it.uomCode}
                          </span>
                        </div>
                      </div>

                      {deliverMode && (
                        <div className="space-y-1 pt-1">
                          <Label className="text-[11px] text-[#0B1B3A]">
                            Kirim Sekarang (Sisa: {rem} {it.uomCode})
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? '0'}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const clamped = clean ? String(Math.min(rem, Number(clean))) : '0';
                              setDeliverQtys((prev) => ({
                                ...prev,
                                [lineKey]: clamped,
                              }));
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Line Items Table */}
              <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Produk</th>
                      <th className="py-2.5 px-3 text-right">Order</th>
                      <th className="py-2.5 px-3 text-right">Terkirim</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                      {deliverMode && <th className="py-2.5 px-3 text-right">Kirim Sekarang</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedSo.items.map((it, idx) => {
                      const lineKey = `line_${idx}`;
                      const rem = Math.max(0, it.qty - it.fulfilledQty);
                      const isSvc = isServiceOrderItem(it, state.products);
                      return (
                        <tr key={`${lineKey}_${it.productId}`}>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{it.productName}</span>
                              {isSvc && (
                                <span className="inline-flex px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E] text-[10px] font-semibold">
                                  Non-Stok
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">{it.sku}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {it.qty} {it.uomCode}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1B5E99] font-semibold">
                            {it.fulfilledQty} {it.uomCode}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(it.lineTotal, selectedSo.currency)}
                          </td>
                          {deliverMode && (
                            <td className="py-2.5 px-3 text-right">
                              <Input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                aria-label={`Qty dikirim ${it.sku} baris ${idx + 1}`}
                                value={deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? '0'}
                                onChange={(e) => {
                                  const clean = sanitizeDigits(e.target.value);
                                  const clamped = clean
                                    ? String(Math.min(rem, Number(clean)))
                                    : '0';
                                  setDeliverQtys((prev) => ({
                                    ...prev,
                                    [lineKey]: clamped,
                                  }));
                                }}
                                className="h-9 w-24 ml-auto text-right font-mono tabular-nums"
                              />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Terms & Conditions + Ringkasan Total inside SO Detail */}
              {!deliverMode && (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(240px,0.8fr)] gap-3.5 items-start">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase tracking-wider text-[11px] text-[#0B1B3A]">
                        Terms &amp; Conditions
                      </span>
                      {selectedSo.quotationNumber && (
                        <span className="font-mono text-[11px] font-semibold text-[#154C7E] bg-[#EBF3FA] px-2 py-0.5 rounded">
                          Ref. {selectedSo.quotationNumber}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
                      <div>
                        <span className="text-slate-500">Payment Term: </span>
                        <strong className="text-[#0B1B3A]">
                          {resolvePaymentTermDisplay(
                            selectedSo.paymentTerm,
                            selectedSo.paymentTermCustom,
                            selectedSoCustomer?.paymentScheme || 'CBD'
                          )}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Incoterms: </span>
                        <strong className="text-[#0B1B3A]">
                          {selectedSo.incoterm || getDefaultSalesIncoterm()}
                        </strong>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500">Lokasi Pengiriman: </span>
                        <strong className="text-[#0B1B3A]">
                          {selectedSo.deliveryLocation ||
                            selectedSoCustomer?.shippingAddress ||
                            selectedSoCustomer?.address ||
                            '-'}
                        </strong>
                      </div>
                    </div>
                    <div className="whitespace-pre-wrap text-[11.5px] text-slate-700 leading-relaxed">
                      {selectedSo.termsAndConditions || getDefaultSalesOrderTerms()}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#D8E2EF] bg-[#F4F7FB] p-3.5 space-y-1.5 text-xs">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-[#0B1B3A]">
                      Ringkasan Total
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono font-semibold text-[#0B1B3A]">
                        {formatCurrency(selectedSo.subtotal ?? selectedSo.totalAmount, selectedSo.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>PPN</span>
                      <span className="font-mono font-semibold text-[#0B1B3A]">
                        {formatCurrency(selectedSo.taxAmount ?? 0, selectedSo.currency)}
                      </span>
                    </div>
                    <div className="border-t border-slate-300 pt-1.5 flex justify-between font-bold text-sm text-[#0B1B3A]">
                      <span>Grand Total</span>
                      <span className="font-mono">
                        {formatCurrency(selectedSo.totalAmount, selectedSo.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {selectedSo.podReceiverName && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      e-POD Terverifikasi — Diterima oleh: {selectedSo.podReceiverName}
                    </div>
                    <div className="text-[11px] text-emerald-700 font-mono">
                      {(selectedSo.podTimestamp || '').slice(0, 16).replace('T', ' ')}
                      {selectedSo.podFileName ? ` · Bukti: ${selectedSo.podFileName}` : ''}
                    </div>
                  </div>
                  {isSafeDocumentUrl(selectedSo.podImageUrl) && (
                    <a
                      href={selectedSo.podImageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[#1B5E99] hover:underline shrink-0"
                    >
                      Lihat Foto / Bukti e-POD
                    </a>
                  )}
                </div>
              )}

              {deliverMode && (
                <div className="space-y-3 bg-[#EBF3FA]/60 border border-[#BFD9EF] rounded-lg p-3.5 sm:p-4">
                  <div className="text-xs font-semibold text-[#0B1B3A]">
                    Konversi ke Delivery / Goods Issue &amp; e-POD Lapangan
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="so-pod-name" className="text-[11px]">Nama Penerima (e-POD)</Label>
                      <Input
                        id="so-pod-name"
                        placeholder="Nama penerima & jabatan di lokasi..."
                        value={podReceiverName}
                        onChange={(e) => setPodReceiverName(e.target.value)}
                        className="bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="so-pod-file" className="text-[11px]">Upload Foto / Bukti Serah Terima (JPG/PNG/PDF)</Label>
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 min-h-[40px] text-xs cursor-pointer hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5 text-[#1B5E99] shrink-0" />
                        <span className="truncate text-slate-600">
                          {podFile ? podFile.name : 'Pilih foto e-POD / tanda terima...'}
                        </span>
                        <input
                          id="so-pod-file"
                          type="file"
                          accept="image/*,application/pdf"
                          className="sr-only"
                          onChange={(e) => setPodFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                  </div>
                  <Input
                    placeholder="Nomor resi ekspedisi / catatan surat jalan..."
                    value={deliverNotes}
                    onChange={(e) => setDeliverNotes(e.target.value)}
                    className="bg-white"
                  />
                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setDeliverMode(false)}>
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={async () => {
                        const map: Record<string, number> = {};
                        selectedSo.items.forEach((it, idx) => {
                          const lineKey = `line_${idx}`;
                          map[lineKey] = Number(deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? 0) || 0;
                        });
                        await erp.deliverSalesOrder(selectedSo.id, map, deliverNotes, {
                          receiverName: podReceiverName.trim() || undefined,
                          file: podFile,
                        });
                        setDeliverMode(false);
                        setSelectedSoId(null);
                      }}
                    >
                      <Truck className="h-4 w-4" />
                      Konfirmasi Pengiriman (Kurangi Stok)
                    </Button>
                  </div>
                </div>
              )}
              </DialogBody>

              {!deliverMode && (
                <DialogFooter className="sm:items-center">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const cust = state.customers.find((c) => c.id === selectedSo.customerId);
                        const wh = state.warehouses.find((w) => w.id === selectedSo.warehouseId);
                        openPrintPreview(
                          buildSalesOrderPrintDoc(selectedSo, state.settings, cust, wh),
                          () => exportSalesOrderPdf(selectedSo, state.settings, cust, wh)
                        );
                      }}
                    >
                      <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                      Preview SO
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => exportSalesOrderCsv(selectedSo)}
                    >
                      <Download className="h-3.5 w-3.5 text-slate-700" />
                      CSV SO
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const cust = state.customers.find((c) => c.id === selectedSo.customerId);
                        const wh = state.warehouses.find((w) => w.id === selectedSo.warehouseId);
                        openPrintPreview(
                          buildSuratJalanPrintDoc(selectedSo, state.settings, cust, wh),
                          () => exportSuratJalanPdf(selectedSo, state.settings, cust, wh)
                        );
                      }}
                    >
                      <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                      Preview SJ
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => exportSuratJalanCsv(selectedSo)}
                    >
                      <Download className="h-3.5 w-3.5 text-slate-700" />
                      CSV SJ
                    </Button>
                    {selectedSoInvoice && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          openPrintPreview(
                            buildSalesInvoicePrintDoc(
                              selectedSoInvoice,
                              state.settings,
                              selectedSoCustomer,
                              selectedSo
                            ),
                            () =>
                              exportSalesInvoicePdf(
                                selectedSoInvoice,
                                state.settings,
                                selectedSoCustomer,
                                selectedSo
                              )
                          )
                        }
                      >
                        <Receipt className="h-3.5 w-3.5 text-emerald-700" />
                        Preview Invoice
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                    {canCreate && selectedSo.status === 'Draft' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void erp.transitionSalesOrder(selectedSo.id, 'Confirmed')}
                      >
                        Konfirmasi SO
                      </Button>
                    )}
                    {canDeliver &&
                      ['Confirmed', 'Partially Delivered'].includes(selectedSo.status) && (
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          onClick={() => setDeliverMode(true)}
                        >
                          <Truck className="h-4 w-4" />
                          Proses Pengiriman
                        </Button>
                      )}
                    {canInvoice && selectedSo.status === 'Fully Delivered' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void erp.transitionSalesOrder(selectedSo.id, 'Invoiced')}
                      >
                        <Receipt className="h-4 w-4" />
                        Terbitkan Invoice AR
                      </Button>
                    )}
                    {canInvoice && selectedSo.status === 'Invoiced' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void erp.transitionSalesOrder(selectedSo.id, 'Closed')}
                      >
                        Tutup Sales Order
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmDeleteSo(selectedSo)}
                        className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus SO
                      </Button>
                    )}
                  </div>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE SINGLE SO MODAL */}
      <Dialog open={!!confirmDeleteSo} onOpenChange={(open) => !open && setConfirmDeleteSo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Sales Order?</DialogTitle>
            <DialogDescription>
              Dokumen Sales Order akan dihapus permanen dari sistem.
            </DialogDescription>
          </DialogHeader>
          {confirmDeleteSo && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
              <div className="font-mono font-semibold text-slate-900">{confirmDeleteSo.soNumber}</div>
              <div>Customer: {confirmDeleteSo.customerName}</div>
              <div>
                Status: {confirmDeleteSo.status} · Total:{' '}
                <span className="font-mono font-semibold">
                  {formatCurrency(confirmDeleteSo.totalAmount, confirmDeleteSo.currency)}
                </span>
              </div>
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDeleteSo(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmDeleteSo) return;
                setIsDeleting(true);
                try {
                  const targetId = confirmDeleteSo.id;
                  await erp.deleteSalesOrder(targetId);
                  if (selectedSoId === targetId) setSelectedSoId(null);
                  setConfirmDeleteSo(null);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus SO'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR DUMMY SO MODAL */}
      <Dialog open={confirmDummyOpen} onOpenChange={setConfirmDummyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Semua SO Dummy?</DialogTitle>
            <DialogDescription>
              Tindakan ini hanya menghapus {dummyTargets.soIds.length} Sales Order bawaan/dummy sistem. SO yang Anda buat sendiri tetap aman dan tidak terhapus.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDummyOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                setIsDeleting(true);
                try {
                  await erp.clearDummySalesOrders();
                  setSelectedSoId(null);
                  setConfirmDummyOpen(false);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus SO Dummy'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CREATE QUOTATION MODAL */}
      <Dialog open={qtOpen} onOpenChange={setQtOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>Buat Penawaran Harga (Sales Quotation)</DialogTitle>
            <DialogDescription>
              Harga kontrak khusus buyer otomatis diterapkan bila berlaku. Tambahkan produk atau jasa manual.
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              if (isSubmittingQt) return;
              const finalCusId = effectiveQtCustomerId;
              const finalWhId = effectiveQtWarehouseId;
              if (!finalCusId || !finalWhId) {
                toast.error('Data Customer atau Gudang sumber belum tersedia.');
                return;
              }
              if (!qtValidUntil.trim()) {
                toast.error('Tanggal Berlaku Hingga wajib diisi.');
                return;
              }
              if (qtItems.length === 0) {
                toast.error('Minimal 1 item penawaran wajib diisi.');
                return;
              }
              const invalidManualIdx = qtItems.findIndex(
                (it) => (it.isManualService || (it.isService && !state.products.some((p) => p.id === it.productId))) && !(it.productName || '').trim()
              );
              if (invalidManualIdx >= 0) {
                toast.error(`Nama jasa pada baris ke-${invalidManualIdx + 1} wajib diisi.`);
                return;
              }
              const invalidQtyIdx = qtItems.findIndex((it) => !it.qty || it.qty <= 0);
              if (invalidQtyIdx >= 0) {
                toast.error(`Kuantitas penawaran pada baris ke-${invalidQtyIdx + 1} harus lebih dari 0.`);
                return;
              }
              const cus = state.customers.find((c) => c.id === finalCusId);
              const wh = state.warehouses.find((w) => w.id === finalWhId);
              const finalDeliveryLoc =
                qtDeliveryLocation.trim() ||
                getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh);

              setIsSubmittingQt(true);
              try {
                const ok = await erp.saveSalesQuotation({
                  isNew: true,
                  customerId: finalCusId,
                  warehouseId: finalWhId,
                  currency: qtCurrency,
                  validUntil: qtValidUntil,
                  notes: qtNotes,
                  paymentTerm: qtPaymentTerm,
                  paymentTermCustom: qtPaymentTermCustom,
                  incoterm: qtIncoterm,
                  deliveryLocation: finalDeliveryLoc,
                  validityPeriod: qtValidityPeriod,
                  leadTime: qtLeadTime,
                  termsAndConditions: qtTerms,
                  openingText: qtOpeningText,
                  items: qtItems,
                  sendImmediately: true,
                });
                if (ok) setQtOpen(false);
              } finally {
                setIsSubmittingQt(false);
              }
            }}
          >
            <DialogBody>
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Informasi Penawaran
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="qt-cus">Buyer / Customer</Label>
                    <NativeSelect
                      id="qt-cus"
                      value={qtCustomerId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setQtCustomerId(cid);
                        setQtItems((prev) => applyContractPricesToItems(prev, cid, qtCurrency));
                        const cus = state.customers.find((c) => c.id === cid);
                        const wh = state.warehouses.find((w) => w.id === qtWarehouseId);
                        if (cus) {
                          const mapped = mapCustomerToPaymentTerm(cus);
                          setQtPaymentTerm(mapped.paymentTerm);
                          setQtPaymentTermCustom(mapped.paymentTermCustom);
                          setQtDeliveryLocation(
                            getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="qt-wh">Gudang Sumber</Label>
                    <NativeSelect
                      id="qt-wh"
                      value={qtWarehouseId}
                      onChange={(e) => {
                        const nextWhId = e.target.value;
                        setQtWarehouseId(nextWhId);
                        if (qtIncoterm.startsWith('EXW')) {
                          const cus = state.customers.find((c) => c.id === qtCustomerId);
                          const wh = state.warehouses.find((w) => w.id === nextWhId);
                          setQtDeliveryLocation(
                            getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
                    <Label htmlFor="qt-curr">Mata Uang</Label>
                    <NativeSelect
                      id="qt-curr"
                      value={qtCurrency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as CurrencyCode;
                        setQtCurrency(nextCurr);
                        setQtItems((prev) => applyContractPricesToItems(prev, qtCustomerId, nextCurr));
                      }}
                    >
                      <option value="IDR">IDR (Rupiah)</option>
                      <option value="USD">USD (Dollar)</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
                    <Label htmlFor="qt-valid">Berlaku Hingga</Label>
                    <Input
                      id="qt-valid"
                      type="date"
                      required
                      value={qtValidUntil}
                      onChange={(e) => {
                        const nextValid = e.target.value;
                        setQtValidUntil(nextValid);
                        const todayIso = new Date().toISOString().slice(0, 10);
                        setQtValidityPeriod(computeValidityPeriodLabel(todayIso, nextValid));
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="qt-opening">Kalimat Pembuka Surat Penawaran</Label>
                  <button
                    type="button"
                    onClick={() =>
                      setQtOpeningText(getDefaultQuotationOpeningText(state.settings.companyName))
                    }
                    className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
                <Textarea
                  id="qt-opening"
                  rows={3}
                  maxLength={1000}
                  placeholder="Dengan hormat, bersama surat ini kami menyampaikan penawaran harga resmi..."
                  value={qtOpeningText}
                  onChange={(e) => setQtOpeningText(e.target.value)}
                  className="text-xs leading-relaxed"
                />
              </div>

              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Item Penawaran &amp; Jasa ({qtItems.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setQtItems((prev) => [...prev, buildManualServiceRow()])}
                      className="border-[#BFD9EF] text-[#154C7E] hover:bg-[#EBF3FA]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Service
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const p = state.products[0];
                        if (!p) return;
                        const cus = state.customers.find((c) => c.id === qtCustomerId);
                        const res = resolveEffectiveUnitPrice(cus, p, 1, qtCurrency, rate);
                        setQtItems((prev) => [
                          ...prev,
                          {
                            productId: p.id,
                            qty: 1,
                            unitPrice: res.unitPrice,
                            isService: Boolean(p.isService),
                            isManualService: false,
                            productName: p.name,
                            sku: p.sku,
                            uomCode: p.uomCode,
                          },
                        ]);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Produk
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                  <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <div>Produk / Jasa Manual</div>
                    <div className="text-right">Qty</div>
                    <div className="text-right">Harga ({qtCurrency})</div>
                    <div className="text-right">Subtotal</div>
                    <div />
                  </div>
                  <div className="divide-y divide-slate-100">
                    {qtItems.map((row, idx) => {
                      const prod = state.products.find((p) => p.id === row.productId);
                      const isManualSvc = Boolean(row.isManualService || (row.isService && !prod));
                      const isSvc = Boolean(row.isService || prod?.isService);
                      const lineTotal = (row.qty || 0) * (row.unitPrice || 0);
                      return (
                        <div
                          key={row.productId && isManualSvc ? row.productId : `qt_it_${idx}`}
                          className="p-3.5 md:py-3 md:px-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 items-start"
                        >
                          <div className="col-span-12 md:col-span-1 space-y-1">
                            <div className="flex items-center justify-between md:hidden">
                              <Label className="text-[11px] text-slate-500">
                                {isManualSvc ? `Service #${idx + 1}` : `Produk #${idx + 1}`}
                              </Label>
                              {qtItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setQtItems((prev) => prev.filter((_, i) => i !== idx))}
                                  className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>

                            {isManualSvc ? (
                              <Input
                                required
                                placeholder="Ketik nama jasa (misal: Jasa pengiriman, angkut, packing)"
                                value={row.productName || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQtItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, productName: val } : it))
                                  );
                                }}
                              />
                            ) : (
                              <NativeSelect
                                value={row.productId}
                                onChange={(e) => {
                                  const pid = e.target.value;
                                  const foundProd = state.products.find((p) => p.id === pid);
                                  const cus = state.customers.find((c) => c.id === qtCustomerId);
                                  const res =
                                    foundProd && !foundProd.isService
                                      ? resolveEffectiveUnitPrice(cus, foundProd, row.qty || 1, qtCurrency, rate)
                                      : undefined;
                                  setQtItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? {
                                            ...it,
                                            productId: pid,
                                            isService: Boolean(foundProd?.isService),
                                            isManualService: false,
                                            productName: foundProd?.name,
                                            sku: foundProd?.sku,
                                            uomCode: foundProd?.uomCode,
                                            unitPrice: res?.unitPrice ?? foundProd?.sellPrice ?? it.unitPrice,
                                          }
                                        : it
                                    )
                                  );
                                }}
                              >
                                {state.products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.sku} — {p.name} {p.isService ? '[Service / Non-Stok]' : ''}
                                  </option>
                                ))}
                              </NativeSelect>
                            )}

                            {isSvc && (
                              <div className="text-[11px] text-[#154C7E] font-medium pl-0.5">
                                Service / Non-Stok · Tidak memengaruhi stok &amp; HPP
                              </div>
                            )}
                          </div>

                          <div className="col-span-4 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 md:hidden">Qty</Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={row.qty === 0 ? '' : String(row.qty)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                const nextQty = clean ? Number(clean) : 0;
                                const cus = state.customers.find((c) => c.id === qtCustomerId);
                                const res =
                                  prod && !isSvc
                                    ? resolveEffectiveUnitPrice(cus, prod, Math.max(1, nextQty), qtCurrency, rate)
                                    : undefined;
                                setQtItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          qty: nextQty,
                                          unitPrice: res?.isContractPrice ? res.unitPrice : it.unitPrice,
                                        }
                                      : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-8 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 md:hidden">
                              {isSvc ? `Biaya (${qtCurrency})` : `Harga (${qtCurrency})`}
                            </Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={row.unitPrice === 0 ? '' : String(row.unitPrice)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                setQtItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, unitPrice: clean ? Number(clean) : 0 } : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-12 md:col-span-1 flex items-center justify-between md:justify-end md:min-h-[40px] pt-1 md:pt-0 text-xs font-mono tabular-nums font-semibold text-[#0B1B3A]">
                            <span className="text-slate-500 font-sans font-normal md:hidden">Subtotal</span>
                            <span>{formatCurrency(lineTotal, qtCurrency)}</span>
                          </div>

                          <div className="hidden md:flex items-center justify-center md:min-h-[40px]">
                            {qtItems.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus item quotation ${idx + 1}`}
                                onClick={() => setQtItems((prev) => prev.filter((_, i) => i !== idx))}
                                className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 space-y-1.5">
                <Label htmlFor="qt-notes">Catatan Tambahan Penawaran (Opsional)</Label>
                <Textarea
                  id="qt-notes"
                  placeholder="Catatan tambahan khusus penawaran untuk buyer..."
                  value={qtNotes}
                  onChange={(e) => setQtNotes(e.target.value)}
                  className="min-h-[64px]"
                />
              </div>

              {/* Footer Left (Terms & Conditions + Validity Period + Lead Time) + Right (Ringkasan Total) */}
              <OrderTermsFormSection
                idPrefix="qt"
                docType="QUOTATION"
                paymentTerm={qtPaymentTerm}
                onPaymentTermChange={(term) => {
                  setQtPaymentTerm(term);
                  if (term !== 'Custom') setQtPaymentTermCustom('');
                }}
                paymentTermCustom={qtPaymentTermCustom}
                onPaymentTermCustomChange={setQtPaymentTermCustom}
                incoterm={qtIncoterm}
                onIncotermChange={(nextInc) => {
                  setQtIncoterm(nextInc);
                  const cus = state.customers.find((c) => c.id === qtCustomerId);
                  const wh = state.warehouses.find((w) => w.id === qtWarehouseId);
                  setQtDeliveryLocation(getDefaultSalesDeliveryLocation(nextInc, cus, wh));
                }}
                deliveryLocation={qtDeliveryLocation}
                onDeliveryLocationChange={setQtDeliveryLocation}
                validityPeriod={qtValidityPeriod}
                onValidityPeriodChange={setQtValidityPeriod}
                leadTime={qtLeadTime}
                onLeadTimeChange={setQtLeadTime}
                termsAndConditions={qtTerms}
                onTermsAndConditionsChange={setQtTerms}
                sourceBadge="Penawaran B2B Standar"
                onResetDefaultTerms={() => setQtTerms(getDefaultQuotationTerms())}
                currency={qtCurrency}
                subtotal={qtTotals.subtotal}
                taxAmount={qtTotals.taxAmount}
                totalAmount={qtTotals.totalAmount}
                companyIsPkp={companyIsPkp}
                effectiveTaxRate={effectiveTaxRate}
              />
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-600">
                  Subtotal:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(qtTotals.subtotal, qtCurrency)}
                  </strong>
                </span>
                <span className="text-slate-600">
                  {companyIsPkp ? `PPN (${effectiveTaxRate}%)` : 'PPN (Non-PKP · 0%)'}:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A]">
                    {formatCurrency(qtTotals.taxAmount, qtCurrency)}
                  </strong>
                </span>
                <span className="text-sm font-bold text-[#0B1B3A] font-mono tabular-nums">
                  Total: {formatCurrency(qtTotals.totalAmount, qtCurrency)}
                </span>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 shrink-0">
                <Button type="button" variant="outline" onClick={() => setQtOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan &amp; Terbitkan Quotation
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CREATE SALES RETURN MODAL */}
      <Dialog open={retOpen} onOpenChange={setRetOpen}>
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>Ajukan Retur Penjualan (Credit Note)</DialogTitle>
            <DialogDescription>
              Pilih Sales Order yang sudah dikirim untuk mencatat barang retur dari customer.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const items = Object.entries(retQtys)
                .map(([productId, qtyStr]) => ({ productId, qty: Number(qtyStr) || 0 }))
                .filter((x) => x.qty > 0);
              const ok = await erp.saveGoodsReturn({
                returnType: 'SALES_RETURN',
                referenceOrderId: retSoId,
                returnDate: retDate,
                reason: retReason,
                items,
              });
              if (ok) setRetOpen(false);
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="sret-so">Referensi Sales Order</Label>
                  <NativeSelect
                    id="sret-so"
                    value={retSoId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setRetSoId(nextId);
                      const found = returnableSos.find((s) => s.id === nextId);
                      const map: Record<string, string> = {};
                      found?.items.forEach((it) => {
                        map[it.productId] = '0';
                      });
                      setRetQtys(map);
                    }}
                  >
                    {returnableSos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.soNumber} — {s.customerName}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sret-date">Tanggal Retur</Label>
                  <Input
                    id="sret-date"
                    type="date"
                    required
                    value={retDate}
                    onChange={(e) => setRetDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 space-y-2.5">
                <Label>Kuantitas Item Diretur</Label>
                <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100 bg-white">
                  {(returnableSos.find((s) => s.id === retSoId)?.items || []).map((it) => (
                    <div
                      key={it.productId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1B3A] truncate">{it.productName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Terkirim: {it.fulfilledQty} {it.uomCode}
                        </div>
                      </div>
                      <Input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={retQtys[it.productId] ?? '0'}
                        onChange={(e) =>
                          setRetQtys((prev) => ({
                            ...prev,
                            [it.productId]: sanitizeDigits(e.target.value),
                          }))
                        }
                        className="w-24 text-right font-mono tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5 space-y-1.5">
                <Label htmlFor="sret-reason">Alasan Retur *</Label>
                <Textarea
                  id="sret-reason"
                  required
                  placeholder="Contoh: Barang tidak sesuai spesifikasi PO / rusak pengiriman..."
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                />
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 w-full sm:w-auto">
                <Button type="button" variant="outline" onClick={() => setRetOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Dokumen Retur
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* CONFIRM DELETE QUOTATION / SALES RETURN DIALOG */}
      <Dialog open={!!confirmItemDelete} onOpenChange={(open) => !open && setConfirmItemDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmItemDelete?.title}</DialogTitle>
            <DialogDescription>{confirmItemDelete?.description}</DialogDescription>
          </DialogHeader>
          {confirmItemDelete && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800">
              {confirmItemDelete.detail}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmItemDelete(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmItemDelete) return;
                setIsDeleting(true);
                try {
                  await confirmItemDelete.onConfirm();
                  setConfirmItemDelete(null);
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
    </div>
  );
}
