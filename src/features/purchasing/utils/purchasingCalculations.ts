import {
  type AccountingInvoice,
  type ApInvoice,
  type ApprovalRule,
  type ApprovalTriggerReason,
  type CompanySettings,
  type GoodsReceipt,
  type MrpRecommendationItem,
  type MrpSupplierPoGroup,
  type MrpUrgencyStatus,
  type PoStatus,
  type Product,
  type PurchaseOrder,
  type SalesOrder,
  type SapThreeWayMatchStatus,
  type SoStatus,
  type Supplier,
  type SupplierPaymentScheme,
  type Warehouse,
} from '../../../models/types';
import {
  convertToIdr,
  formatCurrency,
  getEffectiveTaxRatePercent,
  getPartnerVerificationStatus,
  UNVERIFIED_PARTNER_MAX_TX_IDR,
  type InvoiceableGrpoLine,
  type OpenOrderLineSummary,
  type SapThreeWayValidationResult,
  type SapValidationResult,
} from '../../../models/erpShared';

export function canTransitionPoStatus(from: PoStatus, to: PoStatus): boolean {
  const transitions: Record<PoStatus, PoStatus[]> = {
    Draft: ['Open', 'Submitted', 'Cancelled'],
    Open: ['Submitted', 'Approved by Manager', 'Ordered', 'Partially Received', 'Fully Received', 'Cancelled'],
    Submitted: ['Open', 'Approved by Manager', 'Cancelled'],
    'Approved by Manager': ['Open', 'Ordered', 'Partially Received', 'Fully Received', 'Cancelled'],
    Ordered: ['Partially Received', 'Fully Received', 'Cancelled'],
    'Partially Received': ['Partially Received', 'Fully Received', 'Cancelled'],
    'Fully Received': ['Closed'],
    Closed: [],
    Cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function isPoOverdue(po: PurchaseOrder, nowDate: Date = new Date()): boolean {
  if (!po.expectedDate) return false;
  if (['Fully Received', 'Closed', 'Cancelled'].includes(po.status)) return false;
  const expected = new Date(po.expectedDate);
  return !Number.isNaN(expected.getTime()) && expected.getTime() < nowDate.getTime();
}

export function resolveSupplierTermDays(
  scheme: SupplierPaymentScheme | undefined,
  requestedDays: number
): number {
  if (scheme === 'CBD' || scheme === 'COD') return 0;
  return Math.max(1, Math.min(365, Math.round(requestedDays || 30)));
}

export function isSupplierTopScheme(supplier: Pick<Supplier, 'paymentScheme' | 'paymentTermDays'>): boolean {
  return (
    supplier.paymentScheme === 'TOP' ||
    (!supplier.paymentScheme && (Number(supplier.paymentTermDays) || 0) > 0)
  );
}

export function validateSupplierForPurchaseOrder(params: {
  supplier: Supplier;
  totalAmountIdr: number;
}): { allowed: boolean; reason?: string } {
  const { supplier, totalAmountIdr } = params;
  const status = getPartnerVerificationStatus(supplier);
  if (status === 'Blacklisted') {
    return {
      allowed: false,
      reason: `Supplier ${supplier.name} berstatus Blacklisted dan diblokir untuk transaksi Purchase Order.`,
    };
  }
  if (status === 'Pending') {
    if (isSupplierTopScheme(supplier)) {
      return {
        allowed: false,
        reason: `Supplier ${supplier.name} masih berstatus Pending. Transaksi tempo (TOP) membutuhkan persetujuan (Approve / Verified) dari Admin terlebih dahulu.`,
      };
    }
    if (totalAmountIdr > UNVERIFIED_PARTNER_MAX_TX_IDR) {
      return {
        allowed: false,
        reason: `Supplier ${supplier.name} masih berstatus Pending. Transaksi nilai besar (> Rp 10.000.000) memerlukan persetujuan (Approve / Verified) dari Admin terlebih dahulu.`,
      };
    }
  }
  return { allowed: true };
}

export function validateSupplierForPayment(params: {
  supplier?: Supplier;
  payAmountIdr: number;
}): { allowed: boolean; reason?: string } {
  const { supplier, payAmountIdr } = params;
  if (!supplier) return { allowed: true };
  const status = getPartnerVerificationStatus(supplier);
  if (status === 'Blacklisted') {
    return {
      allowed: false,
      reason: `Pembayaran ditolak: Supplier ${supplier.name} berstatus Blacklisted.`,
    };
  }
  if (status === 'Pending' && payAmountIdr > UNVERIFIED_PARTNER_MAX_TX_IDR) {
    return {
      allowed: false,
      reason: `Pembayaran besar (> Rp 10.000.000) ke Supplier ${supplier.name} ditahan sebelum Admin klik Approve (Verified).`,
    };
  }
  return { allowed: true };
}

export const DEFAULT_MANAGER_APPROVAL_LIMIT_IDR = 25_000_000;

export function requiresDirectorApproval(
  totalIdr: number,
  managerLimitIdr: number = DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
): boolean {
  const limit = Number.isFinite(managerLimitIdr) && managerLimitIdr > 0
    ? managerLimitIdr
    : DEFAULT_MANAGER_APPROVAL_LIMIT_IDR;
  return totalIdr > limit;
}

export type ThreeWayMatchStatus = 'MATCHED' | 'PARTIAL_GR' | 'VARIANCE' | 'NO_INVOICE';

export interface ThreeWayMatchResult {
  status: ThreeWayMatchStatus;
  orderedQty: number;
  receivedQty: number;
  orderedValueIdr: number;
  receivedValueIdr: number;
  invoicedValueIdr: number;
  varianceIdr: number;
  reason: string;
}

export function computeThreeWayMatchStatus(
  po: PurchaseOrder,
  invoices: AccountingInvoice[],
  defaultUsdToIdrRate: number
): ThreeWayMatchResult {
  const rate = po.exchangeRate > 0 ? po.exchangeRate : defaultUsdToIdrRate || 16200;
  const orderedQty = po.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const receivedQty = po.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0);
  const orderedValueIdr = convertToIdr(po.totalAmount, po.currency, rate);

  const taxPct =
    po.subtotal && po.subtotal > 0 && po.taxAmount !== undefined
      ? po.taxAmount / po.subtotal
      : 0.11;
  const receivedSubtotal = po.items.reduce(
    (s, it) => s + (Number(it.fulfilledQty) || 0) * (Number(it.unitPrice) || 0),
    0
  );
  const receivedTotalOrigin = receivedSubtotal * (1 + taxPct);
  const receivedValueIdr = convertToIdr(receivedTotalOrigin, po.currency, rate);

  const linkedInvoices = invoices.filter(
    (inv) =>
      inv.ledgerType === 'AP' &&
      (inv.referenceOrderId === po.id || inv.referenceOrderNumber === po.poNumber)
  );

  if (linkedInvoices.length === 0) {
    return {
      status: 'NO_INVOICE',
      orderedQty,
      receivedQty,
      orderedValueIdr,
      receivedValueIdr,
      invoicedValueIdr: 0,
      varianceIdr: receivedValueIdr,
      reason:
        receivedQty === 0
          ? 'Belum ada Goods Receipt maupun Tagihan AP vendor.'
          : 'Barang sudah diterima sebagian/penuh, tetapi invoice AP vendor belum tercatat.',
    };
  }

  const invoicedValueIdr = linkedInvoices.reduce(
    (s, inv) => s + convertToIdr(inv.totalAmount, inv.currency, inv.exchangeRate || rate),
    0
  );
  const varianceIdr = invoicedValueIdr - receivedValueIdr;
  const toleranceIdr = 1000;

  if (Math.abs(varianceIdr) > toleranceIdr) {
    return {
      status: 'VARIANCE',
      orderedQty,
      receivedQty,
      orderedValueIdr,
      receivedValueIdr,
      invoicedValueIdr,
      varianceIdr,
      reason: `Selisih nilai Tagihan AP vs Nilai Goods Receipt sebesar ${formatCurrency(
        Math.abs(varianceIdr),
        'IDR'
      )}.`,
    };
  }

  if (receivedQty < orderedQty) {
    return {
      status: 'PARTIAL_GR',
      orderedQty,
      receivedQty,
      orderedValueIdr,
      receivedValueIdr,
      invoicedValueIdr,
      varianceIdr: 0,
      reason: `Tagihan AP cocok dengan penerimaan parsial (${receivedQty}/${orderedQty} unit diterima).`,
    };
  }

  return {
    status: 'MATCHED',
    orderedQty,
    receivedQty,
    orderedValueIdr,
    receivedValueIdr,
    invoicedValueIdr,
    varianceIdr: 0,
    reason: '3-Way Match Valid: Qty & Nilai PO = Goods Receipt = Tagihan AP.',
  };
}

export function computeOpenPoReceiptItems(
  po: PurchaseOrder,
  existingReceipts: GoodsReceipt[]
): OpenOrderLineSummary[] {
  const postedReceipts = existingReceipts.filter(
    (gr) => gr.purchaseOrderId === po.id && gr.isPosted && gr.status !== 'Cancelled'
  );
  const hasPriorGrpo = postedReceipts.length > 0;

  return (po.items || []).map((item, idx) => {
    const orderedQty = Math.max(0, Number(item.qty) || 0);
    const poFulfilledQty = Math.max(0, Number(item.fulfilledQty) || 0);
    const sumGrpoNetQty = postedReceipts.reduce((sum, gr) => {
      const matched = gr.items
        .filter(
          (gi) =>
            gi.poItemIndex === idx ||
            (Boolean(item.productId) && gi.productId === item.productId)
        )
        .reduce(
          (lineSum, gi) =>
            lineSum + Math.max(0, (Number(gi.receivedQty) || 0) - (Number(gi.returnedQty) || 0)),
          0
        );
      return sum + matched;
    }, 0);

    const fulfilledNetQty = hasPriorGrpo
      ? Math.max(sumGrpoNetQty, poFulfilledQty)
      : poFulfilledQty;
    const remainingOpenQty = Math.max(0, Math.round((orderedQty - fulfilledNetQty) * 100) / 100);

    return {
      itemIndex: idx,
      productId: item.productId,
      sku: item.sku,
      productName: item.productName,
      uomCode: item.uomCode,
      isService: Boolean(item.isService),
      orderedQty,
      fulfilledNetQty,
      remainingOpenQty,
      unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    };
  });
}

export function validateGrpoPosting(params: {
  po: PurchaseOrder;
  grpo: GoodsReceipt;
  existingReceipts: GoodsReceipt[];
}): SapValidationResult {
  const { po, grpo, existingReceipts } = params;
  const errors: string[] = [];

  if (grpo.isPosted || (grpo.status !== 'Draft' && grpo.status !== 'Open')) {
    errors.push(`GRPO ${grpo.grpoNumber} sudah diposting atau berstatus ${grpo.status}.`);
  }
  if (grpo.purchaseOrderId !== po.id) {
    errors.push(`GRPO ${grpo.grpoNumber} tidak terhubung ke PO ${po.poNumber}.`);
  }
  if (['Draft', 'Submitted', 'Cancelled', 'Closed'].includes(po.status)) {
    errors.push(`Purchase Order ${po.poNumber} berstatus ${po.status} sehingga belum/tidak bisa menerima barang.`);
  }
  if (!grpo.items || grpo.items.length === 0) {
    errors.push('GRPO harus memiliki minimal 1 baris item.');
  }

  const openLines = computeOpenPoReceiptItems(
    po,
    existingReceipts.filter((r) => r.id !== grpo.id)
  );
  const requestedByIdx = new Map<number, number>();

  for (const item of grpo.items || []) {
    const qty = Number(item.receivedQty) || 0;
    if (qty <= 0) {
      errors.push(`Kuantitas terima untuk ${item.productName} harus lebih dari 0.`);
      continue;
    }
    if (!item.isService && item.productId && !grpo.warehouseId) {
      errors.push(`Gudang tujuan wajib dipilih untuk penerimaan barang ${item.productName}.`);
    }

    const lineSummary =
      openLines.find((l) => l.itemIndex === item.poItemIndex) ||
      openLines.find((l) => item.productId && l.productId === item.productId);

    if (!lineSummary) {
      errors.push(`Item ${item.productName} tidak ditemukan pada PO ${po.poNumber}.`);
      continue;
    }

    const prevReq = requestedByIdx.get(lineSummary.itemIndex) || 0;
    const totalReq = prevReq + qty;
    requestedByIdx.set(lineSummary.itemIndex, totalReq);

    if (totalReq > lineSummary.remainingOpenQty + 0.0001) {
      errors.push(
        `Over-receipt ditolak untuk ${item.productName}: sisa open PO ${lineSummary.remainingOpenQty}, diminta ${totalReq}.`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export function computeGrpoInvoiceableLines(
  grpos: GoodsReceipt[],
  existingApInvoices: ApInvoice[] = []
): InvoiceableGrpoLine[] {
  const postedInvQtyByGrItem = new Map<string, number>();
  for (const inv of existingApInvoices) {
    if (inv.status === 'Draft' || inv.status === 'Cancelled') continue;
    for (const line of inv.items || []) {
      postedInvQtyByGrItem.set(
        line.goodsReceiptItemId,
        (postedInvQtyByGrItem.get(line.goodsReceiptItemId) || 0) + (Number(line.qty) || 0)
      );
    }
  }

  const lines: InvoiceableGrpoLine[] = [];
  for (const gr of grpos) {
    if (!gr.isPosted || gr.status === 'Draft' || gr.status === 'Cancelled') continue;
    for (const item of gr.items || []) {
      const receivedQty = Math.max(0, Number(item.receivedQty) || 0);
      const returnedQty = Math.max(0, Number(item.returnedQty) || 0);
      const trackedInvoiced = Math.max(
        Number(item.invoicedQty) || 0,
        postedInvQtyByGrItem.get(item.id) || 0
      );
      const remaining = Math.max(
        0,
        Math.round((receivedQty - returnedQty - trackedInvoiced) * 100) / 100
      );
      lines.push({
        goodsReceiptId: gr.id,
        grpoNumber: gr.grpoNumber,
        goodsReceiptItemId: item.id,
        purchaseOrderId: gr.purchaseOrderId,
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        uomCode: item.uomCode,
        isService: Boolean(item.isService),
        receivedQty,
        returnedQty,
        invoicedQty: trackedInvoiced,
        remainingInvoiceableQty: remaining,
        lockedUnitPrice: Math.max(0, Number(item.unitPrice) || 0),
      });
    }
  }
  return lines;
}

export function validateApInvoiceThreeWayMatch(params: {
  po: PurchaseOrder;
  grpos: GoodsReceipt[];
  invoice: ApInvoice;
  existingApInvoices?: ApInvoice[];
  priceTolerancePercent?: number;
}): SapThreeWayValidationResult {
  const {
    po,
    grpos,
    invoice,
    existingApInvoices = [],
    priceTolerancePercent = 0,
  } = params;
  const errors: string[] = [];

  if (invoice.purchaseOrderId !== po.id) {
    errors.push(`A/P Invoice ${invoice.invoiceNumber} tidak cocok dengan PO ${po.poNumber}.`);
  }
  if (!invoice.items || invoice.items.length === 0) {
    errors.push('A/P Invoice wajib memiliki minimal 1 baris item yang terhubung ke GRPO.');
  }

  const poGrpos = grpos.filter((g) => g.purchaseOrderId === po.id);
  const invoiceableLines = computeGrpoInvoiceableLines(
    poGrpos,
    existingApInvoices.filter((x) => x.id !== invoice.id)
  );
  const lineMap = new Map(invoiceableLines.map((l) => [l.goodsReceiptItemId, l]));
  const requestedByGrItem = new Map<string, number>();

  let calculatedSubtotal = 0;
  let totalInvoiceableQty = 0;

  for (const line of invoice.items || []) {
    const qty = Number(line.qty) || 0;
    const price = Number(line.unitPrice) || 0;
    if (qty <= 0) {
      errors.push(`Kuantitas tagihan untuk ${line.productName} harus lebih dari 0.`);
      continue;
    }
    const source = lineMap.get(line.goodsReceiptItemId);
    if (!source) {
      errors.push(
        `3-Way Match Gagal: Baris GRPO untuk ${line.productName} belum diposting atau tidak milik PO ${po.poNumber}.`
      );
      continue;
    }

    const totalReqForGrItem = (requestedByGrItem.get(line.goodsReceiptItemId) || 0) + qty;
    requestedByGrItem.set(line.goodsReceiptItemId, totalReqForGrItem);
    if (totalReqForGrItem > source.remainingInvoiceableQty + 0.0001) {
      errors.push(
        `3-Way Match Gagal (${line.productName}): Qty tagihan (${totalReqForGrItem}) melebihi sisa qty diterima yang belum ditagih (${source.remainingInvoiceableQty}) pada ${source.grpoNumber}.`
      );
    }

    const allowedDiff = Math.max(
      0.01,
      Math.round(((source.lockedUnitPrice * Math.max(0, priceTolerancePercent)) / 100) * 100) / 100
    );
    if (Math.abs(price - source.lockedUnitPrice) > allowedDiff) {
      errors.push(
        `3-Way Match Gagal (${line.productName}): Harga A/P (${price}) menyimpang dari harga terkunci PO/GRPO (${source.lockedUnitPrice}).`
      );
    }

    calculatedSubtotal += Math.round(qty * price * 100) / 100;
    totalInvoiceableQty += qty;
  }

  calculatedSubtotal = Math.round(calculatedSubtotal * 100) / 100;
  if (Math.abs(calculatedSubtotal - (Number(invoice.subtotal) || 0)) > 1) {
    errors.push(
      `Subtotal A/P Invoice (${invoice.subtotal}) tidak sesuai dengan akumulasi baris item (${calculatedSubtotal}).`
    );
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      matchStatus: 'VARIANCE_BLOCKED',
      totalInvoiceableQty,
      calculatedSubtotal,
    };
  }

  const totalOrdered = (po.items || []).reduce((s, it) => s + Math.max(0, Number(it.qty) || 0), 0);
  const totalNetReceivedAfterReturn = poGrpos
    .filter((g) => g.isPosted && g.status !== 'Cancelled')
    .reduce(
      (s, g) =>
        s +
        g.items.reduce(
          (ls, gi) => ls + Math.max(0, (Number(gi.receivedQty) || 0) - (Number(gi.returnedQty) || 0)),
          0
        ),
      0
    );
  const allGrConsumed = invoiceableLines.every(
    (l) => l.remainingInvoiceableQty - (requestedByGrItem.get(l.goodsReceiptItemId) || 0) <= 0.0001
  );

  const matchStatus: SapThreeWayMatchStatus =
    allGrConsumed && totalNetReceivedAfterReturn + 0.0001 >= totalOrdered
      ? 'MATCHED'
      : 'PARTIAL_GR';

  return {
    valid: true,
    errors: [],
    matchStatus,
    totalInvoiceableQty,
    calculatedSubtotal,
  };
}

export function evaluatePurchaseOrderApprovalNeeds(params: {
  poTotalIdr: number;
  managerLimitIdr?: number;
  rules?: ApprovalRule[];
}): {
  needsApproval: boolean;
  requiredApproverRole: 'Manager' | 'Direktur';
  triggerReasons: ApprovalTriggerReason[];
  triggerSummary: string;
} {
  const { poTotalIdr, managerLimitIdr = DEFAULT_MANAGER_APPROVAL_LIMIT_IDR, rules = [] } = params;
  const poRule = rules.find((r) => r.documentType === 'PURCHASE_ORDER' && r.triggerType === 'PO_AMOUNT_THRESHOLD' && r.active);
  const threshold =
    poRule && Number(poRule.escalationAmountIdr || poRule.thresholdAmountIdr) > 0
      ? Number(poRule.escalationAmountIdr || poRule.thresholdAmountIdr)
      : managerLimitIdr;
  const needsDirector = requiresDirectorApproval(poTotalIdr, threshold);
  const requiredApproverRole: 'Manager' | 'Direktur' = needsDirector ? 'Direktur' : 'Manager';
  return {
    needsApproval: true,
    requiredApproverRole,
    triggerReasons: ['PO_AMOUNT_THRESHOLD'],
    triggerSummary: needsDirector
      ? `Nilai PO ${formatCurrency(poTotalIdr, 'IDR')} melebihi batas Manager (${formatCurrency(threshold, 'IDR')}) — wajib Direktur`
      : `Persetujuan PO senilai ${formatCurrency(poTotalIdr, 'IDR')} oleh Manager`,
  };
}

// ============================================================================
// SAP BUSINESS ONE MRP (MATERIAL REQUIREMENTS PLANNING) ENGINE (TAHAP 6)
// ============================================================================

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').slice(0, 10));
  if (!m) {
    const base = new Date();
    const utc = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + deltaDays));
    return utc.toISOString().slice(0, 10);
  }
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]) + Math.trunc(deltaDays);
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

export function calculateMrpRecommendations(params: {
  products: Product[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  settings: CompanySettings;
  horizonEndDate: string;
  warehouseId?: string;
  includeDraftOrders?: boolean;
  onlyShortage?: boolean;
  todayIso?: string;
}): MrpRecommendationItem[] {
  const {
    products,
    suppliers,
    warehouses,
    purchaseOrders,
    salesOrders,
    settings,
    horizonEndDate,
    warehouseId = 'ALL',
    includeDraftOrders = false,
    onlyShortage = false,
  } = params;
  const todayIso = (params.todayIso || new Date().toISOString()).slice(0, 10);
  const horizon = horizonEndDate || shiftIsoDateDays(todayIso, 30);
  const isAllWarehouses = !warehouseId || warehouseId === 'ALL';
  const targetWarehouse = !isAllWarehouses ? warehouses.find((w) => w.id === warehouseId) : undefined;
  const fallbackWarehouse = targetWarehouse || warehouses.find((w) => w.active) || warehouses[0];
  const resolvedWhId = targetWarehouse?.id || fallbackWarehouse?.id || 'wh_jkt_01';
  const resolvedWhName = isAllWarehouses
    ? 'Semua Gudang (Konsolidasi)'
    : targetWarehouse?.name || 'Gudang Terpilih';

  const fxRate = Math.max(1, Number(settings.defaultExchangeRateUsdIdr) || 16250);
  const activeSuppliers = suppliers.filter((s) => s.active !== false);
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const defaultSupplier = activeSuppliers[0] || suppliers[0];

  const openPoStatuses = new Set<PoStatus>([
    'Open',
    'Submitted',
    'Approved by Manager',
    'Ordered',
    'Partially Received',
    ...(includeDraftOrders ? (['Draft'] as PoStatus[]) : []),
  ]);
  const openSoStatuses = new Set<SoStatus>([
    'Open',
    'Confirmed',
    'Partially Delivered',
    ...(includeDraftOrders ? (['Draft'] as SoStatus[]) : []),
  ]);

  const openPoByProd = new Map<string, { qty: number; supplierId?: string }>();
  for (const po of purchaseOrders) {
    if (!openPoStatuses.has(po.status)) continue;
    if (!isAllWarehouses && po.warehouseId !== warehouseId) continue;
    if (po.expectedDate && po.expectedDate > horizon) continue;
    for (const item of po.items || []) {
      if (item.isService || !item.productId) continue;
      const openQty = Math.max(0, (Number(item.qty) || 0) - (Number(item.fulfilledQty) || 0));
      if (openQty <= 0) continue;
      const cur = openPoByProd.get(item.productId) || { qty: 0 };
      openPoByProd.set(item.productId, {
        qty: Math.round((cur.qty + openQty) * 100) / 100,
        supplierId: cur.supplierId || po.supplierId,
      });
    }
  }

  const openSoByProd = new Map<string, { qty: number; earliestDue?: string }>();
  for (const so of salesOrders) {
    if (!openSoStatuses.has(so.status)) continue;
    if (!isAllWarehouses && so.warehouseId !== warehouseId) continue;
    if (so.dueDate && so.dueDate > horizon) continue;
    for (const item of so.items || []) {
      if (item.isService || !item.productId) continue;
      const openQty = Math.max(0, (Number(item.qty) || 0) - (Number(item.fulfilledQty) || 0));
      if (openQty <= 0) continue;
      const cur = openSoByProd.get(item.productId) || { qty: 0 };
      const earliestDue =
        so.dueDate && (!cur.earliestDue || so.dueDate < cur.earliestDue)
          ? so.dueDate
          : cur.earliestDue;
      openSoByProd.set(item.productId, {
        qty: Math.round((cur.qty + openQty) * 100) / 100,
        earliestDue,
      });
    }
  }

  const results: MrpRecommendationItem[] = [];

  for (const prod of products) {
    if (prod.active === false || prod.isService) continue;

    const currentOnHand = isAllWarehouses
      ? Object.values(prod.warehouseStocks || {}).reduce((s, q) => s + Math.max(0, Number(q) || 0), 0)
      : Math.max(0, Number(prod.warehouseStocks?.[warehouseId] || 0));

    const poInfo = openPoByProd.get(prod.id);
    const soInfo = openSoByProd.get(prod.id);

    const openPoQty = poInfo?.qty || 0;
    const openSoQty = soInfo?.qty || 0;
    const isStockRequired = prod.stockPolicy !== 'NON_STOCK';
    const minSafetyStock = isStockRequired ? Math.max(0, Number(prod.minStock) || 0) : 0;
    const maxStock = isStockRequired ? Math.max(0, Number(prod.maxStock) || 0) : 0;

    // SAP Business One Formula:
    // Projected Available Stock = (Current On-Hand Stock + Open Purchase Orders) - (Open Sales Orders + Minimum Safety Stock)
    const projectedAvailableStock =
      Math.round(((currentOnHand + openPoQty) - (openSoQty + minSafetyStock)) * 100) / 100;

    const primarySup =
      (prod.primarySupplierId ? supplierById.get(prod.primarySupplierId) : undefined) ||
      (poInfo?.supplierId ? supplierById.get(poInfo.supplierId) : undefined) ||
      defaultSupplier;

    const leadTimeDays = Math.max(
      1,
      Math.round(Number(prod.leadTimeDays ?? primarySup?.leadTimeDays ?? 7) || 7)
    );
    const moq = Math.max(1, Number(prod.moq) || 1);

    const netRequirementQty =
      projectedAvailableStock < 0
        ? Math.round(Math.abs(projectedAvailableStock) * 100) / 100
        : 0;

    const recommendedOrderQty =
      netRequirementQty > 0
        ? Math.round(Math.max(netRequirementQty, moq) * 100) / 100
        : 0;

    const requiredDate = soInfo?.earliestDue || shiftIsoDateDays(todayIso, leadTimeDays);
    const recommendedOrderDate = shiftIsoDateDays(requiredDate, -leadTimeDays);

    const unitBuyPrice = Math.max(0, Number(prod.buyPrice) || 0);
    const exchangeRate = prod.currency === 'USD' ? fxRate : 1;
    const estimatedCostOrigin = Math.round(recommendedOrderQty * unitBuyPrice * 100) / 100;
    const estimatedCostIdr = Math.round(estimatedCostOrigin * exchangeRate * 100) / 100;

    let urgencyStatus: MrpUrgencyStatus = 'OK';
    if (projectedAvailableStock < 0 && recommendedOrderDate <= todayIso) {
      urgencyStatus = 'URGENT_OVERDUE';
    } else if (projectedAvailableStock < 0) {
      urgencyStatus = 'SHORTAGE';
    } else if (
      isStockRequired &&
      projectedAvailableStock <= Math.max(2, Math.round(minSafetyStock * 0.2 * 100) / 100)
    ) {
      urgencyStatus = 'WARNING';
    }

    if (onlyShortage && recommendedOrderQty <= 0) continue;

    results.push({
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      uomCode: prod.uomCode,
      categoryName: prod.categoryName || '',
      warehouseId: resolvedWhId,
      warehouseName: resolvedWhName,
      primarySupplierId: primarySup?.id || '',
      primarySupplierName: primarySup?.name || 'Belum Ditentukan',
      currency: prod.currency,
      unitBuyPrice,
      exchangeRate,
      moq,
      leadTimeDays,
      currentOnHand: Math.round(currentOnHand * 100) / 100,
      openPoQty,
      openSoQty,
      minSafetyStock,
      maxStock,
      projectedAvailableStock,
      netRequirementQty,
      recommendedOrderQty,
      requiredDate,
      recommendedOrderDate,
      estimatedCostOrigin,
      estimatedCostIdr,
      urgencyStatus,
    });
  }

  const rank: Record<MrpUrgencyStatus, number> = {
    URGENT_OVERDUE: 1,
    SHORTAGE: 2,
    WARNING: 3,
    OK: 4,
  };

  return results.sort((a, b) => {
    const r = rank[a.urgencyStatus] - rank[b.urgencyStatus];
    if (r !== 0) return r;
    const d = a.recommendedOrderDate.localeCompare(b.recommendedOrderDate);
    if (d !== 0) return d;
    return a.sku.localeCompare(b.sku);
  });
}

export function groupMrpRecommendationsBySupplier(params: {
  selectedItems: Array<{
    recommendation: MrpRecommendationItem;
    orderQty: number;
    supplierIdOverride?: string;
  }>;
  suppliers: Supplier[];
  warehouses: Warehouse[];
  settings: CompanySettings;
  targetWarehouseId?: string;
}): MrpSupplierPoGroup[] {
  const { selectedItems, suppliers, warehouses, settings, targetWarehouseId } = params;
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const defaultWarehouse =
    (targetWarehouseId && targetWarehouseId !== 'ALL'
      ? warehouses.find((w) => w.id === targetWarehouseId)
      : undefined) ||
    warehouses.find((w) => w.active) ||
    warehouses[0];

  const taxRate = getEffectiveTaxRatePercent(settings);
  const fxRate = Math.max(1, Number(settings.defaultExchangeRateUsdIdr) || 16250);
  const groups = new Map<string, MrpSupplierPoGroup>();

  for (const entry of selectedItems) {
    const qty = Math.round(Math.max(0, Number(entry.orderQty) || 0) * 100) / 100;
    if (qty <= 0) continue;

    const rec = entry.recommendation;
    const supId = entry.supplierIdOverride || rec.primarySupplierId;
    const supplier = supplierById.get(supId);
    const resolvedSupId = supplier?.id || supId || 'unassigned';
    const resolvedSupName = supplier?.name || rec.primarySupplierName || 'Supplier Umum';
    const whId = defaultWarehouse?.id || rec.warehouseId || 'wh_jkt_01';
    const whName = defaultWarehouse?.name || rec.warehouseName || 'Gudang Pusat';
    const groupKey = `${resolvedSupId}::${rec.currency}::${whId}`;

    const lineTotal = Math.round(qty * rec.unitBuyPrice * 100) / 100;
    const itemEntry = {
      productId: rec.productId,
      sku: rec.sku,
      productName: rec.productName,
      uomCode: rec.uomCode,
      qty,
      unitPrice: rec.unitBuyPrice,
      lineTotal,
      requiredDate: rec.requiredDate,
      orderDate: rec.recommendedOrderDate,
      moq: rec.moq,
      leadTimeDays: rec.leadTimeDays,
    };

    const existing = groups.get(groupKey);
    if (!existing) {
      groups.set(groupKey, {
        supplierId: resolvedSupId,
        supplierName: resolvedSupName,
        supplierVerified: supplier ? getPartnerVerificationStatus(supplier) === 'Verified' : false,
        warehouseId: whId,
        warehouseName: whName,
        currency: rec.currency,
        exchangeRate: rec.currency === 'USD' ? fxRate : rec.exchangeRate || fxRate,
        expectedDate: rec.requiredDate,
        subtotal: lineTotal,
        taxAmount: 0,
        totalAmount: 0,
        totalAmountIdr: 0,
        items: [itemEntry],
      });
    } else {
      existing.items.push(itemEntry);
      existing.subtotal = Math.round((existing.subtotal + lineTotal) * 100) / 100;
      if (rec.requiredDate < existing.expectedDate) {
        existing.expectedDate = rec.requiredDate;
      }
    }
  }

  return Array.from(groups.values())
    .map((group) => {
      const taxAmount = Math.round(group.subtotal * (taxRate / 100) * 100) / 100;
      const totalAmount = Math.round((group.subtotal + taxAmount) * 100) / 100;
      const totalAmountIdr = convertToIdr(totalAmount, group.currency, group.exchangeRate);
      return {
        ...group,
        taxAmount,
        totalAmount,
        totalAmountIdr,
      };
    })
    .sort((a, b) => b.totalAmountIdr - a.totalAmountIdr);
}
