import { getRoleMaxDiscountPercent, normalizeUserRole } from '../../../models/rbac';
import {
  type AccountingInvoice,
  type ApprovalRule,
  type ApprovalTriggerReason,
  type ArInvoice,
  type BuyerPaymentScheme,
  type CurrencyCode,
  type Customer,
  type DeliveryOrder,
  type OrderItem,
  type Product,
  type SalesOrder,
  type SapThreeWayMatchStatus,
  type SoStatus,
  type UserRole,
} from '../../../models/types';
import {
  convertToIdr,
  formatCurrency,
  getPartnerVerificationStatus,
  isServiceOrderItem,
  UNVERIFIED_PARTNER_MAX_TX_IDR,
  type InvoiceableDoLine,
  type OpenOrderLineSummary,
  type SapThreeWayValidationResult,
  type SapValidationResult,
} from '../../../models/erpShared';

export function canTransitionSoStatus(from: SoStatus, to: SoStatus): boolean {
  const transitions: Record<SoStatus, SoStatus[]> = {
    Draft: ['Open', 'Confirmed', 'Cancelled'],
    Open: ['Confirmed', 'Partially Delivered', 'Fully Delivered', 'Cancelled'],
    Confirmed: ['Partially Delivered', 'Fully Delivered', 'Cancelled'],
    'Partially Delivered': ['Partially Delivered', 'Fully Delivered', 'Cancelled'],
    'Fully Delivered': ['Invoiced'],
    Invoiced: ['Closed'],
    Closed: [],
    Cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function computeWarehouseReservedByProduct(
  salesOrders: SalesOrder[],
  warehouseId: string,
  products: Product[],
  excludeSoId?: string
): Record<string, number> {
  const reserved: Record<string, number> = {};
  if (!warehouseId) return reserved;
  for (const so of salesOrders) {
    if (excludeSoId && so.id === excludeSoId) continue;
    if (so.warehouseId !== warehouseId) continue;
    if (so.status !== 'Open' && so.status !== 'Confirmed' && so.status !== 'Partially Delivered') continue;
    for (const item of so.items) {
      if (!item.productId || isServiceOrderItem(item, products)) continue;
      const openQty = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
      if (openQty > 0) {
        reserved[item.productId] = (reserved[item.productId] || 0) + openQty;
      }
    }
  }
  return reserved;
}

export function checkSoStockAvailability(
  soItems: Pick<OrderItem, 'productId' | 'qty' | 'fulfilledQty' | 'isService'>[],
  warehouseId: string,
  products: Product[],
  reservedByProductInWarehouse?: Record<string, number>
): { sufficient: boolean; shortages: { productId: string; needed: number; available: number }[] } {
  const neededByProduct = new Map<string, number>();
  for (const item of soItems) {
    if (!item.productId) continue;
    const prod = products.find((p) => p.id === item.productId);
    if (item.isService || prod?.isService) continue;
    const needed = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
    if (needed <= 0) continue;
    neededByProduct.set(item.productId, (neededByProduct.get(item.productId) || 0) + needed);
  }

  const shortages: { productId: string; needed: number; available: number }[] = [];
  for (const [productId, needed] of neededByProduct.entries()) {
    const prod = products.find((p) => p.id === productId);
    const onHand = prod?.warehouseStocks?.[warehouseId] ?? 0;
    const reserved = reservedByProductInWarehouse?.[productId] ?? 0;
    const available = Math.max(0, onHand - reserved);
    if (available < needed) {
      shortages.push({ productId, needed, available });
    }
  }
  return { sufficient: shortages.length === 0, shortages };
}

export function resolveBuyerTermDays(scheme: BuyerPaymentScheme | undefined): number {
  if (scheme === 'TOP 14 Hari') return 14;
  if (scheme === 'TOP 30 Hari') return 30;
  return 0;
}

export function isBuyerTopScheme(customer: Pick<Customer, 'paymentScheme' | 'paymentTermDays'>): boolean {
  return (
    customer.paymentScheme === 'TOP 14 Hari' ||
    customer.paymentScheme === 'TOP 30 Hari' ||
    (Number(customer.paymentTermDays) || 0) > 0
  );
}

export function computeOpenArForCustomerIdr(
  invoices: AccountingInvoice[],
  customerId: string,
  defaultUsdToIdrRate: number
): number {
  return invoices
    .filter((i) => i.ledgerType === 'AR' && i.counterpartyId === customerId && i.balanceDue > 0)
    .reduce(
      (sum, i) => sum + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || defaultUsdToIdrRate),
      0
    );
}

export function validateBuyerForSalesOrder(params: {
  customer: Customer;
  newOrderAmountIdr: number;
  openArIdr: number;
}): { allowed: boolean; reason?: string } {
  const { customer, newOrderAmountIdr, openArIdr } = params;
  const status = getPartnerVerificationStatus(customer);
  if (status === 'Blacklisted') {
    return {
      allowed: false,
      reason: `Buyer ${customer.name} berstatus Blacklisted dan diblokir untuk transaksi Sales Order.`,
    };
  }

  const isTop = isBuyerTopScheme(customer);
  if (isTop) {
    if (status === 'Pending') {
      return {
        allowed: false,
        reason: `Buyer ${customer.name} mengajukan skema tempo (TOP) dan masih berstatus Pending. Wajib Approve & isi Credit Limit oleh Admin sebelum transaksi tempo.`,
      };
    }
    const limit = Number(customer.creditLimit) || 0;
    if (limit <= 0) {
      return {
        allowed: false,
        reason: `Buyer ${customer.name} belum memiliki Credit Limit aktif dari Admin untuk transaksi tempo (TOP).`,
      };
    }
    if (openArIdr + newOrderAmountIdr > limit) {
      return {
        allowed: false,
        reason: `Total piutang + order (${formatCurrency(openArIdr + newOrderAmountIdr, 'IDR')}) melebihi Credit Limit Admin (${formatCurrency(limit, 'IDR')}) untuk ${customer.name}.`,
      };
    }
  } else if (status === 'Pending' && newOrderAmountIdr > UNVERIFIED_PARTNER_MAX_TX_IDR) {
    return {
      allowed: false,
      reason: `Buyer ${customer.name} masih berstatus Pending. Transaksi nilai besar (> Rp 10.000.000) memerlukan persetujuan (Approve) dari Admin terlebih dahulu.`,
    };
  }

  return { allowed: true };
}

export function resolveEffectiveUnitPrice(
  customer: Customer | undefined,
  product: Product,
  qty: number,
  targetCurrency: CurrencyCode,
  usdToIdrRate: number,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): { unitPrice: number; isContractPrice: boolean } {
  const rate = usdToIdrRate > 0 ? usdToIdrRate : 16200;
  const convertBetween = (amount: number, fromCurr: CurrencyCode, toCurr: CurrencyCode): number => {
    if (fromCurr === toCurr) return amount;
    if (fromCurr === 'USD' && toCurr === 'IDR') return Math.round(amount * rate);
    if (fromCurr === 'IDR' && toCurr === 'USD') return Math.round((amount / rate) * 100) / 100;
    return amount;
  };

  const tiers = (customer?.contractPrices || []).filter((t) => {
    if (t.productId !== product.id) return false;
    if (t.minQty && qty < t.minQty) return false;
    if (t.validUntil && t.validUntil.slice(0, 10) < referenceDateIso.slice(0, 10)) return false;
    return true;
  });

  if (tiers.length > 0) {
    const bestTier = [...tiers].sort((a, b) => (b.minQty || 0) - (a.minQty || 0))[0];
    const tierCurrency = bestTier.currency || product.currency;
    return {
      unitPrice: convertBetween(bestTier.unitPrice, tierCurrency, targetCurrency),
      isContractPrice: true,
    };
  }

  return {
    unitPrice: convertBetween(product.sellPrice, product.currency, targetCurrency),
    isContractPrice: false,
  };
}

export function computeOpenSoDeliveryItems(
  so: SalesOrder,
  existingDeliveries: DeliveryOrder[]
): OpenOrderLineSummary[] {
  const postedDeliveries = existingDeliveries.filter(
    (d) => d.salesOrderId === so.id && d.isPosted && d.status !== 'Cancelled'
  );
  const hasPriorDo = postedDeliveries.length > 0;

  return (so.items || []).map((item, idx) => {
    const orderedQty = Math.max(0, Number(item.qty) || 0);
    const soFulfilledQty = Math.max(0, Number(item.fulfilledQty) || 0);
    const sumDoNetQty = postedDeliveries.reduce((sum, d) => {
      const matched = d.items
        .filter(
          (di) =>
            di.soItemIndex === idx ||
            (Boolean(item.productId) && di.productId === item.productId)
        )
        .reduce(
          (lineSum, di) =>
            lineSum + Math.max(0, (Number(di.deliveredQty) || 0) - (Number(di.returnedQty) || 0)),
          0
        );
      return sum + matched;
    }, 0);

    const fulfilledNetQty = hasPriorDo ? Math.max(sumDoNetQty, soFulfilledQty) : soFulfilledQty;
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

export function validateDeliveryOrderPosting(params: {
  so: SalesOrder;
  deliveryOrder: DeliveryOrder;
  existingDeliveries: DeliveryOrder[];
  products: Product[];
}): SapValidationResult {
  const { so, deliveryOrder, existingDeliveries, products } = params;
  const errors: string[] = [];

  if (
    deliveryOrder.isPosted ||
    (deliveryOrder.status !== 'Draft' && deliveryOrder.status !== 'Open')
  ) {
    errors.push(`DO ${deliveryOrder.doNumber} sudah diposting atau berstatus ${deliveryOrder.status}.`);
  }
  if (deliveryOrder.salesOrderId !== so.id) {
    errors.push(`DO ${deliveryOrder.doNumber} tidak terhubung ke SO ${so.soNumber}.`);
  }
  if (['Draft', 'Cancelled', 'Closed', 'Invoiced'].includes(so.status)) {
    errors.push(`Sales Order ${so.soNumber} berstatus ${so.status} sehingga tidak dapat diproses kirim.`);
  }
  if (!deliveryOrder.items || deliveryOrder.items.length === 0) {
    errors.push('Delivery Order harus memiliki minimal 1 baris item.');
  }

  const openLines = computeOpenSoDeliveryItems(
    so,
    existingDeliveries.filter((d) => d.id !== deliveryOrder.id)
  );
  const requestedByIdx = new Map<number, number>();
  const stockNeededByProd = new Map<string, { name: string; qty: number }>();

  for (const item of deliveryOrder.items || []) {
    const qty = Number(item.deliveredQty) || 0;
    if (qty <= 0) {
      errors.push(`Kuantitas kirim untuk ${item.productName} harus lebih dari 0.`);
      continue;
    }

    const lineSummary =
      openLines.find((l) => l.itemIndex === item.soItemIndex) ||
      openLines.find((l) => item.productId && l.productId === item.productId);

    if (!lineSummary) {
      errors.push(`Item ${item.productName} tidak ditemukan pada SO ${so.soNumber}.`);
      continue;
    }

    const prevReq = requestedByIdx.get(lineSummary.itemIndex) || 0;
    const totalReq = prevReq + qty;
    requestedByIdx.set(lineSummary.itemIndex, totalReq);

    if (totalReq > lineSummary.remainingOpenQty + 0.0001) {
      errors.push(
        `Over-delivery ditolak untuk ${item.productName}: sisa open SO ${lineSummary.remainingOpenQty}, diminta ${totalReq}.`
      );
    }

    const prod = item.productId ? products.find((p) => p.id === item.productId) : undefined;
    const isSvc = Boolean(item.isService || prod?.isService);
    if (!isSvc && item.productId) {
      if (!deliveryOrder.warehouseId) {
        errors.push(`Gudang asal wajib dipilih untuk pengiriman barang ${item.productName}.`);
      } else {
        const cur = stockNeededByProd.get(item.productId) || { name: item.productName, qty: 0 };
        stockNeededByProd.set(item.productId, { name: cur.name, qty: cur.qty + qty });
      }
    }
  }

  if (deliveryOrder.warehouseId) {
    for (const [productId, req] of stockNeededByProd.entries()) {
      const prod = products.find((p) => p.id === productId);
      const available = Number(prod?.warehouseStocks?.[deliveryOrder.warehouseId] || 0);
      if (available + 0.0001 < req.qty) {
        errors.push(
          `Stok gudang tidak cukup untuk ${req.name} (tersedia: ${available}, dibutuhkan: ${req.qty}).`
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function computeDoInvoiceableLines(
  deliveries: DeliveryOrder[],
  existingArInvoices: ArInvoice[] = []
): InvoiceableDoLine[] {
  const postedInvQtyByDoItem = new Map<string, number>();
  for (const inv of existingArInvoices) {
    if (inv.status === 'Draft' || inv.status === 'Cancelled') continue;
    for (const line of inv.items || []) {
      postedInvQtyByDoItem.set(
        line.deliveryOrderItemId,
        (postedInvQtyByDoItem.get(line.deliveryOrderItemId) || 0) + (Number(line.qty) || 0)
      );
    }
  }

  const lines: InvoiceableDoLine[] = [];
  for (const d of deliveries) {
    if (!d.isPosted || d.status === 'Draft' || d.status === 'Cancelled') continue;
    for (const item of d.items || []) {
      const deliveredQty = Math.max(0, Number(item.deliveredQty) || 0);
      const returnedQty = Math.max(0, Number(item.returnedQty) || 0);
      const trackedInvoiced = Math.max(
        Number(item.invoicedQty) || 0,
        postedInvQtyByDoItem.get(item.id) || 0
      );
      const remaining = Math.max(
        0,
        Math.round((deliveredQty - returnedQty - trackedInvoiced) * 100) / 100
      );
      lines.push({
        deliveryOrderId: d.id,
        doNumber: d.doNumber,
        deliveryOrderItemId: item.id,
        salesOrderId: d.salesOrderId,
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        uomCode: item.uomCode,
        isService: Boolean(item.isService),
        deliveredQty,
        returnedQty,
        invoicedQty: trackedInvoiced,
        remainingInvoiceableQty: remaining,
        lockedUnitPrice: Math.max(0, Number(item.unitPrice) || 0),
      });
    }
  }
  return lines;
}

export function validateArInvoiceThreeWayMatch(params: {
  so: SalesOrder;
  deliveries: DeliveryOrder[];
  invoice: ArInvoice;
  existingArInvoices?: ArInvoice[];
  priceTolerancePercent?: number;
}): SapThreeWayValidationResult {
  const {
    so,
    deliveries,
    invoice,
    existingArInvoices = [],
    priceTolerancePercent = 0,
  } = params;
  const errors: string[] = [];

  if (invoice.salesOrderId !== so.id) {
    errors.push(`A/R Invoice ${invoice.invoiceNumber} tidak cocok dengan SO ${so.soNumber}.`);
  }
  if (!invoice.items || invoice.items.length === 0) {
    errors.push('A/R Invoice wajib memiliki minimal 1 baris item yang terhubung ke Delivery Order.');
  }

  const soDeliveries = deliveries.filter((d) => d.salesOrderId === so.id);
  const invoiceableLines = computeDoInvoiceableLines(
    soDeliveries,
    existingArInvoices.filter((x) => x.id !== invoice.id)
  );
  const lineMap = new Map(invoiceableLines.map((l) => [l.deliveryOrderItemId, l]));
  const requestedByDoItem = new Map<string, number>();

  let calculatedSubtotal = 0;
  let totalInvoiceableQty = 0;

  for (const line of invoice.items || []) {
    const qty = Number(line.qty) || 0;
    const price = Number(line.unitPrice) || 0;
    if (qty <= 0) {
      errors.push(`Kuantitas tagihan untuk ${line.productName} harus lebih dari 0.`);
      continue;
    }
    const source = lineMap.get(line.deliveryOrderItemId);
    if (!source) {
      errors.push(
        `3-Way Match Gagal: Baris Delivery Order untuk ${line.productName} belum diposting atau tidak milik SO ${so.soNumber}.`
      );
      continue;
    }

    const totalReqForDoItem = (requestedByDoItem.get(line.deliveryOrderItemId) || 0) + qty;
    requestedByDoItem.set(line.deliveryOrderItemId, totalReqForDoItem);
    if (totalReqForDoItem > source.remainingInvoiceableQty + 0.0001) {
      errors.push(
        `3-Way Match Gagal (${line.productName}): Qty tagihan (${totalReqForDoItem}) melebihi sisa qty terkirim yang belum ditagih (${source.remainingInvoiceableQty}) pada ${source.doNumber}.`
      );
    }

    const allowedDiff = Math.max(
      0.01,
      Math.round(((source.lockedUnitPrice * Math.max(0, priceTolerancePercent)) / 100) * 100) / 100
    );
    if (Math.abs(price - source.lockedUnitPrice) > allowedDiff) {
      errors.push(
        `3-Way Match Gagal (${line.productName}): Harga A/R (${price}) menyimpang dari harga terkunci SO/DO (${source.lockedUnitPrice}).`
      );
    }

    calculatedSubtotal += Math.round(qty * price * 100) / 100;
    totalInvoiceableQty += qty;
  }

  calculatedSubtotal = Math.round(calculatedSubtotal * 100) / 100;
  if (Math.abs(calculatedSubtotal - (Number(invoice.subtotal) || 0)) > 1) {
    errors.push(
      `Subtotal A/R Invoice (${invoice.subtotal}) tidak sesuai dengan akumulasi baris item (${calculatedSubtotal}).`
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

  const totalOrdered = (so.items || []).reduce((s, it) => s + Math.max(0, Number(it.qty) || 0), 0);
  const totalNetDeliveredAfterReturn = soDeliveries
    .filter((d) => d.isPosted && d.status !== 'Cancelled')
    .reduce(
      (s, d) =>
        s +
        d.items.reduce(
          (ls, di) =>
            ls + Math.max(0, (Number(di.deliveredQty) || 0) - (Number(di.returnedQty) || 0)),
          0
        ),
      0
    );
  const allDoConsumed = invoiceableLines.every(
    (l) => l.remainingInvoiceableQty - (requestedByDoItem.get(l.deliveryOrderItemId) || 0) <= 0.0001
  );

  const matchStatus: SapThreeWayMatchStatus =
    allDoConsumed && totalNetDeliveredAfterReturn + 0.0001 >= totalOrdered
      ? 'MATCHED'
      : 'PARTIAL_DO';

  return {
    valid: true,
    errors: [],
    matchStatus,
    totalInvoiceableQty,
    calculatedSubtotal,
  };
}

export function computeCustomerOverdueArIdr(params: {
  invoices: AccountingInvoice[];
  customerId: string;
  defaultExchangeRateUsdIdr?: number;
  referenceDateIso?: string;
}): number {
  const { invoices, customerId, defaultExchangeRateUsdIdr = 16250, referenceDateIso } = params;
  const today = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  return Math.round(
    invoices
      .filter((inv) => {
        if (inv.ledgerType !== 'AR') return false;
        if (inv.counterpartyId !== customerId) return false;
        if (inv.status === 'PAID' || (Number(inv.balanceDue) || 0) <= 0) return false;
        const due = (inv.dueDate || '').slice(0, 10);
        return Boolean(due && due < today);
      })
      .reduce(
        (sum, inv) =>
          sum + convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || defaultExchangeRateUsdIdr),
        0
      )
  );
}

export interface SalesOrderApprovalEvaluation {
  blocked: boolean;
  blockReason?: string;
  needsApproval: boolean;
  requiredApproverRole: 'Manager' | 'Direktur';
  triggerReasons: ApprovalTriggerReason[];
  triggerSummary: string;
  roleMaxDiscountPercent: number;
}

export function evaluateSalesOrderApprovalNeeds(params: {
  customer: Customer;
  newOrderAmountIdr: number;
  openArIdr: number;
  overdueArIdr: number;
  maxDiscountPercent?: number;
  actorRole?: UserRole | string;
  rules?: ApprovalRule[];
}): SalesOrderApprovalEvaluation {
  const {
    customer,
    newOrderAmountIdr,
    openArIdr,
    overdueArIdr,
    maxDiscountPercent = 0,
    actorRole = 'Sales',
    rules = [],
  } = params;

  const verificationStatus = getPartnerVerificationStatus(customer);
  if (verificationStatus === 'Blacklisted') {
    return {
      blocked: true,
      blockReason: `Buyer ${customer.name} berstatus Blacklisted dan diblokir untuk transaksi Sales Order.`,
      needsApproval: false,
      requiredApproverRole: 'Direktur',
      triggerReasons: [],
      triggerSummary: '',
      roleMaxDiscountPercent: getRoleMaxDiscountPercent(actorRole),
    };
  }

  const normalizedRole = normalizeUserRole(actorRole);
  const activeSoRules = rules.filter((r) => r.documentType === 'SALES_ORDER' && r.active);
  const findRule = (triggerType: ApprovalRule['triggerType']) =>
    activeSoRules.find((r) => r.triggerType === triggerType);

  const discRule = findRule('SO_DISCOUNT_EXCEEDED');
  const roleMaxDiscountPercent = getRoleMaxDiscountPercent(normalizedRole, discRule?.roleMaxDiscounts);

  const triggerReasons: ApprovalTriggerReason[] = [];
  const summaryParts: string[] = [];
  let requiredApproverRole: 'Manager' | 'Direktur' = 'Manager';

  const creditLimit = Number(customer.creditLimit || 0);
  const projectedExposure = Math.max(0, openArIdr) + Math.max(0, newOrderAmountIdr);
  const clRuleActive = rules.length === 0 || Boolean(findRule('SO_CREDIT_LIMIT_EXCEEDED'));
  if (clRuleActive && creditLimit > 0 && projectedExposure > creditLimit) {
    triggerReasons.push('CREDIT_LIMIT_EXCEEDED');
    summaryParts.push(
      `Eksposur piutang (${formatCurrency(projectedExposure, 'IDR')}) melampaui Credit Limit (${formatCurrency(creditLimit, 'IDR')})`
    );
    const clRule = findRule('SO_CREDIT_LIMIT_EXCEEDED');
    if (!clRule || clRule.requiredApproverRole === 'Direktur') {
      requiredApproverRole = 'Direktur';
    }
  } else if (clRuleActive && isBuyerTopScheme(customer) && (verificationStatus === 'Pending' || creditLimit <= 0)) {
    triggerReasons.push('CREDIT_LIMIT_EXCEEDED');
    summaryParts.push(
      verificationStatus === 'Pending'
        ? `Buyer TOP ${customer.name} masih berstatus Pending`
        : `Credit Limit TOP untuk ${customer.name} belum ditetapkan (Rp 0)`
    );
    requiredApproverRole = 'Direktur';
  }

  const odRuleActive = rules.length === 0 || Boolean(findRule('SO_OVERDUE_AR'));
  if (odRuleActive && overdueArIdr > 0) {
    triggerReasons.push('OVERDUE_RECEIVABLE');
    summaryParts.push(`Customer memiliki piutang jatuh tempo sebesar ${formatCurrency(overdueArIdr, 'IDR')}`);
    const odRule = findRule('SO_OVERDUE_AR');
    if (odRule?.requiredApproverRole === 'Direktur') {
      requiredApproverRole = 'Direktur';
    }
  }

  const discRuleActive = rules.length === 0 || Boolean(findRule('SO_DISCOUNT_EXCEEDED'));
  const cleanMaxDiscount = Math.max(0, Number(maxDiscountPercent) || 0);
  if (discRuleActive && cleanMaxDiscount > roleMaxDiscountPercent) {
    triggerReasons.push('DISCOUNT_LIMIT_EXCEEDED');
    summaryParts.push(
      `Diskon item ${cleanMaxDiscount.toFixed(1)}% melampaui batas role ${normalizedRole} (maks ${roleMaxDiscountPercent}%)`
    );
    if (cleanMaxDiscount > 15 || discRule?.requiredApproverRole === 'Direktur') {
      requiredApproverRole = 'Direktur';
    }
  }

  return {
    blocked: false,
    needsApproval: triggerReasons.length > 0,
    requiredApproverRole,
    triggerReasons,
    triggerSummary: summaryParts.join(' · '),
    roleMaxDiscountPercent,
  };
}
