import { getRoleMaxDiscountPercent, normalizeUserRole } from './rbac';
import {
  BLUEPRINT_CONSTRAINTS,
  type AccountCategory,
  type AccountingInvoice,
  type AccountingPeriod,
  type AccountingPeriodLock,
  type ApInvoice,
  type AppModule,
  type ApprovalRule,
  type ApprovalTriggerReason,
  type ArInvoice,
  type AuditChangedFieldValue,
  type AuditLog,
  type BuyerPaymentScheme,
  type ChartAccount,
  type CompanySettings,
  type CurrencyCode,
  type Customer,
  type DeliveryOrder,
  type DocumentReturn,
  type GlAccountDetermination,
  type GoodsReceipt,
  type GoodsReturn,
  type InventoryBatch,
  type InventoryCostLayer,
  type InventoryValuationMethod,
  type InvoiceStatus,
  type JournalEntry,
  type JournalLine,
  type LandedCost,
  type LandedCostAllocation,
  type LandedCostAllocationMethod,
  type MonthlyBudget,
  type MrpRecommendationItem,
  type MrpSupplierPoGroup,
  type MrpUrgencyStatus,
  type OrderItem,
  type PartnerVerificationStatus,
  type PoStatus,
  type PostingPeriodStatus,
  type Product,
  type PurchaseOrder,
  type SalesOrder,
  type SapDocumentStatus,
  type SapThreeWayMatchStatus,
  type SoStatus,
  type StockMovement,
  type Supplier,
  type SupplierPaymentScheme,
  type UserRole,
  type Warehouse,
} from './types';

export function convertToIdr(
  amount: number,
  currency: CurrencyCode,
  usdToIdrRate: number
): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'USD') {
    const rate = usdToIdrRate > 0 ? usdToIdrRate : 16000;
    return Math.round(amount * rate);
  }
  return Math.round(amount);
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'IDR'): string {
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatCompactIdr(amount: number, lang: 'id' | 'en' = 'id'): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) {
    return `Rp ${(amount / 1_000_000_000).toFixed(2)} ${lang === 'en' ? 'B' : 'M'}`;
  }
  if (abs >= 1_000_000) {
    return `Rp ${(amount / 1_000_000).toFixed(1)} ${lang === 'en' ? 'M' : 'Jt'}`;
  }
  return formatCurrency(amount, 'IDR');
}

export function calculateOrderTotals(
  items: Pick<OrderItem, 'qty' | 'unitPrice'>[],
  taxRatePercent: number = 11
): { subtotal: number; taxAmount: number; totalAmount: number } {
  const subtotal = items.reduce((sum, item) => {
    const q = Math.max(0, Number(item.qty) || 0);
    const p = Math.max(0, Number(item.unitPrice) || 0);
    return sum + q * p;
  }, 0);
  const clampedTax = Math.max(0, Math.min(100, taxRatePercent));
  const taxAmount = Math.round((subtotal * clampedTax) / 100 * 100) / 100;
  const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
  return { subtotal, taxAmount, totalAmount };
}

export function getTotalProductStock(product: Product): number {
  return Object.values(product.warehouseStocks || {}).reduce(
    (sum, qty) => sum + (Number(qty) || 0),
    0
  );
}

export function isLowStockProduct(product: Product): boolean {
  if (product.isService) return false;
  return product.active && getTotalProductStock(product) <= product.minStock;
}

export function calculateTotalStockValueIdr(
  products: Product[],
  usdToIdrRate: number
): number {
  return products.reduce((total, product) => {
    if (product.isService) return total;
    const qty = getTotalProductStock(product);
    const unitCostIdr = convertToIdr(product.buyPrice, product.currency, usdToIdrRate);
    return total + qty * unitCostIdr;
  }, 0);
}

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

export function computeInvoiceStatus(
  totalAmount: number,
  paidAmount: number,
  dueDateIso: string,
  nowDate: Date = new Date()
): { balanceDue: number; status: InvoiceStatus } {
  const safeTotal = Math.max(0, totalAmount);
  const safePaid = Math.max(0, Math.min(safeTotal, paidAmount));
  const balanceDue = Math.max(0, Math.round((safeTotal - safePaid) * 100) / 100);

  if (balanceDue <= 0.001) {
    return { balanceDue: 0, status: 'PAID' };
  }

  const dueTime = new Date(dueDateIso).getTime();
  const isOverdue = Number.isFinite(dueTime) && dueTime < nowDate.getTime();

  if (safePaid > 0) {
    return { balanceDue, status: isOverdue ? 'OVERDUE' : 'PARTIAL' };
  }
  return { balanceDue, status: isOverdue ? 'OVERDUE' : 'UNPAID' };
}

export type AgingBucket = 'Belum Jatuh Tempo' | '1-30 Hari' | '31-60 Hari' | '61-90 Hari' | '> 90 Hari';

export function getAgingBucket(dueDateIso: string, nowDate: Date = new Date()): AgingBucket {
  const due = new Date(dueDateIso);
  if (Number.isNaN(due.getTime())) return 'Belum Jatuh Tempo';
  const diffMs = nowDate.getTime() - due.getTime();
  const daysPastDue = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (daysPastDue <= 0) return 'Belum Jatuh Tempo';
  if (daysPastDue <= 30) return '1-30 Hari';
  if (daysPastDue <= 60) return '31-60 Hari';
  if (daysPastDue <= 90) return '61-90 Hari';
  return '> 90 Hari';
}

export function summarizeAgingReport(
  invoices: AccountingInvoice[],
  ledgerType: 'AP' | 'AR',
  usdToIdrRate: number,
  nowDate: Date = new Date()
): Record<AgingBucket, number> {
  const summary: Record<AgingBucket, number> = {
    'Belum Jatuh Tempo': 0,
    '1-30 Hari': 0,
    '31-60 Hari': 0,
    '61-90 Hari': 0,
    '> 90 Hari': 0,
  };

  for (const inv of invoices) {
    if (inv.ledgerType !== ledgerType || inv.balanceDue <= 0) continue;
    const bucket = getAgingBucket(inv.dueDate, nowDate);
    const rate = inv.exchangeRate || usdToIdrRate;
    summary[bucket] += convertToIdr(inv.balanceDue, inv.currency, rate);
  }
  return summary;
}

export function isPoOverdue(po: PurchaseOrder, nowDate: Date = new Date()): boolean {
  if (!po.expectedDate) return false;
  if (['Fully Received', 'Closed', 'Cancelled'].includes(po.status)) return false;
  const expected = new Date(po.expectedDate);
  return !Number.isNaN(expected.getTime()) && expected.getTime() < nowDate.getTime();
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

export function buildSixMonthChartSeries(
  purchaseOrders: PurchaseOrder[],
  salesOrders: SalesOrder[],
  usdToIdrRate: number,
  referenceDate: Date = new Date(),
  lang: 'id' | 'en' = 'id'
): { monthLabel: string; pembelianIdr: number; penjualanIdr: number }[] {
  const monthNames =
    lang === 'en'
      ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const buckets: { key: string; label: string; pembelianIdr: number; penjualanIdr: number }[] = [];

  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
      pembelianIdr: 0,
      penjualanIdr: 0,
    });
  }

  for (const po of purchaseOrders) {
    if (po.status === 'Cancelled' || po.status === 'Draft') continue;
    const key = (po.createdAt || '').slice(0, 7);
    const bucket = buckets.find((b) => b.key === key);
    if (bucket) {
      bucket.pembelianIdr += convertToIdr(po.totalAmount, po.currency, po.exchangeRate || usdToIdrRate);
    }
  }

  for (const so of salesOrders) {
    if (so.status === 'Draft') continue;
    const key = (so.createdAt || '').slice(0, 7);
    const bucket = buckets.find((b) => b.key === key);
    if (bucket) {
      bucket.penjualanIdr += convertToIdr(so.totalAmount, so.currency, usdToIdrRate);
    }
  }

  return buckets.map(({ label, pembelianIdr, penjualanIdr }) => ({
    monthLabel: label,
    pembelianIdr,
    penjualanIdr,
  }));
}

export function validateBlueprintId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= BLUEPRINT_CONSTRAINTS.ID_MAX_LENGTH &&
    BLUEPRINT_CONSTRAINTS.ID_PATTERN.test(id)
  );
}

export function sanitizeString(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function normalizeUserEmail(email: string): string {
  return (email ?? '').trim().toLowerCase().slice(0, 254);
}

export function isValidEmailFormat(email: string): boolean {
  const normalized = normalizeUserEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

export function isEmailRegistered(
  users: Array<{ uid: string; email: string }>,
  email: string,
  excludeUid?: string
): boolean {
  const target = normalizeUserEmail(email);
  if (!target) return false;
  return users.some(
    (u) => u.uid !== excludeUid && normalizeUserEmail(u.email) === target
  );
}

export interface DummyMasterTargets {
  productIds: string[];
  supplierIds: string[];
  customerIds: string[];
  warehouseIds: string[];
  categoryIds: string[];
  uomIds: string[];
  totalCount: number;
}

export function findSeededDummyMasterTargets(
  current: {
    products: Array<{ id: string }>;
    suppliers: Array<{ id: string }>;
    customers: Array<{ id: string }>;
    warehouses: Array<{ id: string }>;
    categories: Array<{ id: string }>;
    uoms: Array<{ id: string }>;
  },
  seed: {
    products: Array<{ id: string }>;
    suppliers: Array<{ id: string }>;
    customers: Array<{ id: string }>;
    warehouses: Array<{ id: string }>;
    categories: Array<{ id: string }>;
    uoms: Array<{ id: string }>;
  }
): DummyMasterTargets {
  const seedProdIds = new Set(seed.products.map((x) => x.id));
  const seedSupIds = new Set(seed.suppliers.map((x) => x.id));
  const seedCusIds = new Set(seed.customers.map((x) => x.id));
  const seedWhIds = new Set(seed.warehouses.map((x) => x.id));
  const seedCatIds = new Set(seed.categories.map((x) => x.id));
  const seedUomIds = new Set(seed.uoms.map((x) => x.id));

  const productIds = current.products.filter((x) => seedProdIds.has(x.id)).map((x) => x.id);
  const supplierIds = current.suppliers.filter((x) => seedSupIds.has(x.id)).map((x) => x.id);
  const customerIds = current.customers.filter((x) => seedCusIds.has(x.id)).map((x) => x.id);
  const warehouseIds = current.warehouses.filter((x) => seedWhIds.has(x.id)).map((x) => x.id);
  const categoryIds = current.categories.filter((x) => seedCatIds.has(x.id)).map((x) => x.id);
  const uomIds = current.uoms.filter((x) => seedUomIds.has(x.id)).map((x) => x.id);

  return {
    productIds,
    supplierIds,
    customerIds,
    warehouseIds,
    categoryIds,
    uomIds,
    totalCount:
      productIds.length +
      supplierIds.length +
      customerIds.length +
      warehouseIds.length +
      categoryIds.length +
      uomIds.length,
  };
}

export interface DummyOrderTargets {
  poIds: string[];
  soIds: string[];
  totalCount: number;
}

export function findSeededDummyOrderTargets(
  current: {
    purchaseOrders: Array<{ id: string }>;
    salesOrders: Array<{ id: string }>;
  },
  seed: {
    purchaseOrders: Array<{ id: string }>;
    salesOrders: Array<{ id: string }>;
  }
): DummyOrderTargets {
  const seedPoIds = new Set(seed.purchaseOrders.map((x) => x.id));
  const seedSoIds = new Set(seed.salesOrders.map((x) => x.id));

  const poIds = current.purchaseOrders.filter((x) => seedPoIds.has(x.id)).map((x) => x.id);
  const soIds = current.salesOrders.filter((x) => seedSoIds.has(x.id)).map((x) => x.id);

  return {
    poIds,
    soIds,
    totalCount: poIds.length + soIds.length,
  };
}

// =========================================================================
// General Ledger (Buku Besar) & Financial Statements Engine
// =========================================================================

export function validateBalancedJournalLines(
  lines: Array<Pick<JournalLine, 'accountId' | 'debitIdr' | 'creditIdr'>>
): {
  valid: boolean;
  totalDebitIdr: number;
  totalCreditIdr: number;
  differenceIdr: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      totalDebitIdr: 0,
      totalCreditIdr: 0,
      differenceIdr: 0,
      error: 'Jurnal wajib memiliki minimal 2 baris akun (Debit & Kredit).',
    };
  }
  if (lines.length > 30) {
    return {
      valid: false,
      totalDebitIdr: 0,
      totalCreditIdr: 0,
      differenceIdr: 0,
      error: 'Maksimal 30 baris akun per dokumen jurnal.',
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.accountId) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Akun belum dipilih.`,
      };
    }
    const d = Math.round(Number(line.debitIdr) || 0);
    const c = Math.round(Number(line.creditIdr) || 0);
    if (d < 0 || c < 0) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Nominal Debit/Kredit tidak boleh negatif.`,
      };
    }
    if ((d === 0 && c === 0) || (d > 0 && c > 0)) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Isi salah satu nominal Debit atau Kredit (> 0).`,
      };
    }
    totalDebit += d;
    totalCredit += c;
  }

  const diff = Math.abs(totalDebit - totalCredit);
  if (totalDebit <= 0) {
    return {
      valid: false,
      totalDebitIdr: totalDebit,
      totalCreditIdr: totalCredit,
      differenceIdr: diff,
      error: 'Total nominal jurnal harus lebih besar dari Rp 0.',
    };
  }
  if (diff !== 0) {
    return {
      valid: false,
      totalDebitIdr: totalDebit,
      totalCreditIdr: totalCredit,
      differenceIdr: diff,
      error: `Jurnal belum seimbang (selisih ${formatCurrency(diff, 'IDR')}).`,
    };
  }

  return {
    valid: true,
    totalDebitIdr: totalDebit,
    totalCreditIdr: totalCredit,
    differenceIdr: 0,
  };
}

export function isCashBankAccount(account: Pick<ChartAccount, 'id' | 'code' | 'name' | 'category'>): boolean {
  if (account.category !== 'Aset') return false;
  const code = (account.code || '').trim().toLowerCase();
  const name = (account.name || '').trim().toLowerCase();

  // Exclude non-cash standard current asset keywords unless explicitly prefixed as cash/bank
  const isReceivableOrStockOrTax =
    name.includes('piutang') ||
    name.includes('persediaan') ||
    name.includes('ppn') ||
    name.includes('pajak') ||
    name.includes('inventori') ||
    name.includes('inventory');
  if (isReceivableOrStockOrTax) return false;

  if (
    account.id === 'coa_1101' ||
    account.id === 'coa_1102' ||
    account.id === 'coa_1103' ||
    code.startsWith('11') ||
    code.startsWith('1-11') ||
    code.startsWith('1.11')
  ) {
    return true;
  }

  return (
    name.includes('kas') ||
    name.includes('cash') ||
    name.includes('bank') ||
    name.includes('giro') ||
    name.includes('petty') ||
    name.includes('rekening') ||
    name.includes('dompet') ||
    name.includes('ewallet') ||
    name.includes('e-wallet') ||
    name.includes('treasury')
  );
}

export function getCashBankAccounts(accounts: ChartAccount[]): ChartAccount[] {
  const active = accounts
    .filter((a) => a.active)
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));
  const cashBank = active.filter(isCashBankAccount);
  if (cashBank.length > 0) return cashBank;
  // Graceful fallback if user uses custom numbering outside 11xx without cash/bank keywords
  return active.filter((a) => a.category === 'Aset');
}

export function pickCashBankAccountId(paymentMethod: string, accounts?: ChartAccount[]): string {
  const lower = (paymentMethod || '').toLowerCase();
  if (accounts && accounts.length > 0) {
    const candidates = getCashBankAccounts(accounts);
    const byCode = candidates.find((a) => a.code && lower.includes(a.code.toLowerCase()));
    if (byCode) return byCode.id;
    const byName = candidates.find((a) => a.name && lower.includes(a.name.toLowerCase()));
    if (byName) return byName.id;
  }
  if (lower.includes('kas') || lower.includes('tunai')) {
    const fallbackKas = accounts?.find((a) => a.id === 'coa_1101' || a.code === '1101');
    return fallbackKas?.id || 'coa_1101';
  }
  if (lower.includes('bca')) {
    const fallbackBca = accounts?.find((a) => a.id === 'coa_1103' || a.code === '1103');
    return fallbackBca?.id || 'coa_1103';
  }
  const fallbackBank = accounts?.find((a) => a.id === 'coa_1102' || a.code === '1102');
  return fallbackBank?.id || 'coa_1102';
}

export interface LedgerTransactionRow {
  entryId: string;
  entryNumber: string;
  entryDate: string;
  journalType: JournalEntry['journalType'];
  referenceNumber?: string;
  description: string;
  memo?: string;
  debitIdr: number;
  creditIdr: number;
  runningBalanceIdr: number;
}

export interface AccountLedgerStatement {
  account: ChartAccount;
  openingBalanceIdr: number;
  totalDebitIdr: number;
  totalCreditIdr: number;
  closingBalanceIdr: number;
  rows: LedgerTransactionRow[];
}

export function computeLedgerStatement(
  account: ChartAccount,
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string,
  knownAccountIds?: Set<string>
): AccountLedgerStatement {
  const posted = entries
    .filter((e) => e.status === 'Posted')
    .slice()
    .sort((a, b) => {
      if (a.entryDate !== b.entryDate) return a.entryDate.localeCompare(b.entryDate);
      return a.createdAt.localeCompare(b.createdAt);
    });

  let opening = Math.round(Number(account.openingBalanceIdr) || 0);
  const rows: LedgerTransactionRow[] = [];
  let periodDebit = 0;
  let periodCredit = 0;

  const applyDelta = (bal: number, d: number, c: number) =>
    account.normalBalance === 'Debit' ? bal + d - c : bal + c - d;

  for (const entry of posted) {
    if (endDate && entry.entryDate > endDate) continue;
    for (const line of entry.lines) {
      const exactMatch = line.accountId === account.id;
      const unmappedCodeMatch =
        Boolean(account.code) &&
        line.accountCode === account.code &&
        (!knownAccountIds || !knownAccountIds.has(line.accountId));
      if (!exactMatch && !unmappedCodeMatch) continue;
      const d = Math.round(Number(line.debitIdr) || 0);
      const c = Math.round(Number(line.creditIdr) || 0);
      if (startDate && entry.entryDate < startDate) {
        opening = applyDelta(opening, d, c);
      } else {
        periodDebit += d;
        periodCredit += c;
        const prevBalance =
          rows.length > 0 ? rows[rows.length - 1].runningBalanceIdr : opening;
        const runningBalanceIdr = applyDelta(prevBalance, d, c);
        rows.push({
          entryId: entry.id,
          entryNumber: entry.entryNumber,
          entryDate: entry.entryDate,
          journalType: entry.journalType,
          referenceNumber: entry.referenceNumber,
          description: entry.description,
          memo: line.memo,
          debitIdr: d,
          creditIdr: c,
          runningBalanceIdr,
        });
      }
    }
  }

  const closingBalanceIdr =
    rows.length > 0 ? rows[rows.length - 1].runningBalanceIdr : opening;

  return {
    account,
    openingBalanceIdr: opening,
    totalDebitIdr: periodDebit,
    totalCreditIdr: periodCredit,
    closingBalanceIdr,
    rows,
  };
}

export interface TrialBalanceRow {
  account: ChartAccount;
  openingBalanceIdr: number;
  periodDebitIdr: number;
  periodCreditIdr: number;
  closingBalanceIdr: number;
  endingDebitIdr: number;
  endingCreditIdr: number;
}

export interface TrialBalanceSummary {
  rows: TrialBalanceRow[];
  totalPeriodDebitIdr: number;
  totalPeriodCreditIdr: number;
  totalEndingDebitIdr: number;
  totalEndingCreditIdr: number;
  isBalanced: boolean;
}

export function computeTrialBalance(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string
): TrialBalanceSummary {
  const knownAccountIds = new Set(accounts.map((a) => a.id));
  const sortedAccounts = accounts
    .filter((a) => a.active)
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));

  let totalPeriodDebitIdr = 0;
  let totalPeriodCreditIdr = 0;
  let totalEndingDebitIdr = 0;
  let totalEndingCreditIdr = 0;

  const rows: TrialBalanceRow[] = sortedAccounts.map((acc) => {
    const stmt = computeLedgerStatement(acc, entries, startDate, endDate, knownAccountIds);
    totalPeriodDebitIdr += stmt.totalDebitIdr;
    totalPeriodCreditIdr += stmt.totalCreditIdr;

    let endingDebitIdr = 0;
    let endingCreditIdr = 0;
    if (acc.normalBalance === 'Debit') {
      if (stmt.closingBalanceIdr >= 0) {
        endingDebitIdr = stmt.closingBalanceIdr;
      } else {
        endingCreditIdr = Math.abs(stmt.closingBalanceIdr);
      }
    } else {
      if (stmt.closingBalanceIdr >= 0) {
        endingCreditIdr = stmt.closingBalanceIdr;
      } else {
        endingDebitIdr = Math.abs(stmt.closingBalanceIdr);
      }
    }

    totalEndingDebitIdr += endingDebitIdr;
    totalEndingCreditIdr += endingCreditIdr;

    return {
      account: acc,
      openingBalanceIdr: stmt.openingBalanceIdr,
      periodDebitIdr: stmt.totalDebitIdr,
      periodCreditIdr: stmt.totalCreditIdr,
      closingBalanceIdr: stmt.closingBalanceIdr,
      endingDebitIdr,
      endingCreditIdr,
    };
  });

  return {
    rows,
    totalPeriodDebitIdr,
    totalPeriodCreditIdr,
    totalEndingDebitIdr,
    totalEndingCreditIdr,
    isBalanced: Math.round(totalEndingDebitIdr) === Math.round(totalEndingCreditIdr),
  };
}

export interface FinancialLineSummary {
  accountId: string;
  code: string;
  name: string;
  category: AccountCategory;
  amountIdr: number;
}

export interface IncomeStatementSummary {
  revenues: FinancialLineSummary[];
  cogs: FinancialLineSummary[];
  expenses: FinancialLineSummary[];
  totalRevenueIdr: number;
  totalCogsIdr: number;
  grossProfitIdr: number;
  totalExpensesIdr: number;
  netIncomeIdr: number;
}

export function computeIncomeStatement(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string
): IncomeStatementSummary {
  const tb = computeTrialBalance(accounts, entries, startDate, endDate);
  const revenues: FinancialLineSummary[] = [];
  const cogs: FinancialLineSummary[] = [];
  const expenses: FinancialLineSummary[] = [];

  for (const r of tb.rows) {
    if (r.account.category === 'Pendapatan') {
      revenues.push({
        accountId: r.account.id,
        code: r.account.code,
        name: r.account.name,
        category: r.account.category,
        amountIdr: r.closingBalanceIdr,
      });
    } else if (r.account.category === 'Beban') {
      const target = r.account.code.startsWith('5') ? cogs : expenses;
      target.push({
        accountId: r.account.id,
        code: r.account.code,
        name: r.account.name,
        category: r.account.category,
        amountIdr: r.closingBalanceIdr,
      });
    }
  }

  const totalRevenueIdr = revenues.reduce((s, x) => s + x.amountIdr, 0);
  const totalCogsIdr = cogs.reduce((s, x) => s + x.amountIdr, 0);
  const grossProfitIdr = totalRevenueIdr - totalCogsIdr;
  const totalExpensesIdr = expenses.reduce((s, x) => s + x.amountIdr, 0);
  const netIncomeIdr = grossProfitIdr - totalExpensesIdr;

  return {
    revenues,
    cogs,
    expenses,
    totalRevenueIdr,
    totalCogsIdr,
    grossProfitIdr,
    totalExpensesIdr,
    netIncomeIdr,
  };
}

export interface BalanceSheetSummary {
  assets: FinancialLineSummary[];
  liabilities: FinancialLineSummary[];
  equities: FinancialLineSummary[];
  currentPeriodEarningsIdr: number;
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  isBalanced: boolean;
}

export function computeBalanceSheet(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  asOfDate?: string
): BalanceSheetSummary {
  const tb = computeTrialBalance(accounts, entries, undefined, asOfDate);
  const pnl = computeIncomeStatement(accounts, entries, undefined, asOfDate);

  const assets: FinancialLineSummary[] = [];
  const liabilities: FinancialLineSummary[] = [];
  const equities: FinancialLineSummary[] = [];

  for (const r of tb.rows) {
    const item: FinancialLineSummary = {
      accountId: r.account.id,
      code: r.account.code,
      name: r.account.name,
      category: r.account.category,
      amountIdr: r.closingBalanceIdr,
    };
    if (r.account.category === 'Aset') assets.push(item);
    else if (r.account.category === 'Kewajiban') liabilities.push(item);
    else if (r.account.category === 'Ekuitas') equities.push(item);
  }

  const totalAssetsIdr = assets.reduce((s, x) => s + x.amountIdr, 0);
  const totalLiabilitiesIdr = liabilities.reduce((s, x) => s + x.amountIdr, 0);
  const baseEquity = equities.reduce((s, x) => s + x.amountIdr, 0);
  const totalEquityIdr = baseEquity + pnl.netIncomeIdr;

  return {
    assets,
    liabilities,
    equities,
    currentPeriodEarningsIdr: pnl.netIncomeIdr,
    totalAssetsIdr,
    totalLiabilitiesIdr,
    totalEquityIdr,
    isBalanced: Math.round(totalAssetsIdr) === Math.round(totalLiabilitiesIdr + totalEquityIdr),
  };
}

export function findSeededDummyAccountingTargets(
  current: { journalEntries: Array<{ id: string }> },
  seed: { journalEntries: Array<{ id: string }> }
): string[] {
  const seedIds = new Set(seed.journalEntries.map((j) => j.id));
  return current.journalEntries.filter((j) => seedIds.has(j.id)).map((j) => j.id);
}

const MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const MONTH_NAMES_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatMonthKeyLabel(monthKey: string, lang: 'id' | 'en' = 'id'): string {
  const [yr, mo] = monthKey.split('-');
  const mIdx = Number(mo) - 1;
  if (!yr || Number.isNaN(mIdx) || mIdx < 0 || mIdx > 11) return monthKey;
  const names = lang === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_ID;
  return `${names[mIdx]} ${yr}`;
}

export interface MonthlyPerformanceRow {
  monthKey: string;
  monthLabel: string;
  revenueIdr: number;
  cogsIdr: number;
  grossProfitIdr: number;
  grossMarginPercent: number;
  operatingExpensesIdr: number;
  netIncomeIdr: number;
  netMarginPercent: number;
  poCount: number;
  poTotalIdr: number;
  soCount: number;
  soTotalIdr: number;
}

export interface MonthlyPerformanceSummary {
  months: MonthlyPerformanceRow[];
  totalRevenueIdr: number;
  totalCogsIdr: number;
  totalGrossProfitIdr: number;
  totalOperatingExpensesIdr: number;
  totalNetIncomeIdr: number;
  totalPoIdr: number;
  totalSoIdr: number;
}

export function computeMonthlyPerformance(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  purchaseOrders: Array<{
    status: string;
    totalAmount: number;
    currency: CurrencyCode;
    exchangeRate?: number;
    createdAt: string;
  }>,
  salesOrders: Array<{
    totalAmount: number;
    currency: CurrencyCode;
    createdAt: string;
  }>,
  defaultExchangeRateUsdIdr: number
): MonthlyPerformanceSummary {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const monthSet = new Set<string>();

  const postedEntries = entries.filter((e) => e.status === 'Posted');
  for (const e of postedEntries) {
    if (e.entryDate && e.entryDate.length >= 7) {
      monthSet.add(e.entryDate.slice(0, 7));
    }
  }
  for (const po of purchaseOrders) {
    if (po.status !== 'Cancelled' && po.createdAt && po.createdAt.length >= 7) {
      monthSet.add(po.createdAt.slice(0, 7));
    }
  }
  for (const so of salesOrders) {
    if (so.createdAt && so.createdAt.length >= 7) {
      monthSet.add(so.createdAt.slice(0, 7));
    }
  }

  const sortedMonths = Array.from(monthSet).sort();

  const months: MonthlyPerformanceRow[] = sortedMonths.map((monthKey) => {
    let revenueIdr = 0;
    let cogsIdr = 0;
    let operatingExpensesIdr = 0;

    for (const entry of postedEntries) {
      if ((entry.entryDate || '').slice(0, 7) !== monthKey) continue;
      for (const line of entry.lines) {
        const acc = accMap.get(line.accountId);
        if (!acc || !acc.active) continue;
        const debit = Math.round(Number(line.debitIdr) || 0);
        const credit = Math.round(Number(line.creditIdr) || 0);
        if (acc.category === 'Pendapatan') {
          revenueIdr += acc.normalBalance === 'Kredit' ? credit - debit : debit - credit;
        } else if (acc.category === 'Beban') {
          const delta = acc.normalBalance === 'Debit' ? debit - credit : credit - debit;
          if (acc.code.startsWith('5')) {
            cogsIdr += delta;
          } else {
            operatingExpensesIdr += delta;
          }
        }
      }
    }

    const grossProfitIdr = revenueIdr - cogsIdr;
    const netIncomeIdr = grossProfitIdr - operatingExpensesIdr;
    const grossMarginPercent =
      revenueIdr > 0 ? Math.round((grossProfitIdr / revenueIdr) * 1000) / 10 : 0;
    const netMarginPercent =
      revenueIdr > 0 ? Math.round((netIncomeIdr / revenueIdr) * 1000) / 10 : 0;

    const monthPos = purchaseOrders.filter(
      (p) => p.status !== 'Cancelled' && (p.createdAt || '').slice(0, 7) === monthKey
    );
    const poTotalIdr = monthPos.reduce(
      (s, p) => s + convertToIdr(p.totalAmount, p.currency, p.exchangeRate || defaultExchangeRateUsdIdr),
      0
    );

    const monthSos = salesOrders.filter((s) => (s.createdAt || '').slice(0, 7) === monthKey);
    const soTotalIdr = monthSos.reduce(
      (s, so) => s + convertToIdr(so.totalAmount, so.currency, defaultExchangeRateUsdIdr),
      0
    );

    return {
      monthKey,
      monthLabel: formatMonthKeyLabel(monthKey),
      revenueIdr,
      cogsIdr,
      grossProfitIdr,
      grossMarginPercent,
      operatingExpensesIdr,
      netIncomeIdr,
      netMarginPercent,
      poCount: monthPos.length,
      poTotalIdr,
      soCount: monthSos.length,
      soTotalIdr,
    };
  });

  return {
    months,
    totalRevenueIdr: months.reduce((s, m) => s + m.revenueIdr, 0),
    totalCogsIdr: months.reduce((s, m) => s + m.cogsIdr, 0),
    totalGrossProfitIdr: months.reduce((s, m) => s + m.grossProfitIdr, 0),
    totalOperatingExpensesIdr: months.reduce((s, m) => s + m.operatingExpensesIdr, 0),
    totalNetIncomeIdr: months.reduce((s, m) => s + m.netIncomeIdr, 0),
    totalPoIdr: months.reduce((s, m) => s + m.poTotalIdr, 0),
    totalSoIdr: months.reduce((s, m) => s + m.soTotalIdr, 0),
  };
}

export type ExecutivePeriodFilter = 'month' | 'quarter' | '6m' | 'all';

export function resolvePeriodDateRange(
  period: ExecutivePeriodFilter,
  referenceDate: Date = new Date()
): { startDate?: string; endDate?: string } {
  if (period === 'all') return {};
  const endStr = referenceDate.toISOString().slice(0, 10);
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  let start: Date;
  if (period === 'month') {
    start = new Date(year, month, 1);
  } else if (period === 'quarter') {
    start = new Date(year, month - 2, 1);
  } else {
    start = new Date(year, month - 5, 1);
  }
  const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  return { startDate: startStr, endDate: endStr };
}

export interface ExecutiveRankItem {
  id: string;
  name: string;
  count: number;
  amountIdr: number;
  sharePercent: number;
}

export function buildExecutiveContributions(params: {
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  products: Product[];
  usdToIdrRate: number;
  startDate?: string;
  endDate?: string;
}): {
  topCustomers: ExecutiveRankItem[];
  topSuppliers: ExecutiveRankItem[];
  stockByCategory: ExecutiveRankItem[];
} {
  const { purchaseOrders, salesOrders, products, usdToIdrRate, startDate, endDate } = params;

  const inRange = (isoDate: string) => {
    const d = (isoDate || '').slice(0, 10);
    if (!d) return true;
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  const customerMap = new Map<string, { name: string; count: number; amountIdr: number }>();
  let totalSoIdr = 0;
  for (const so of salesOrders) {
    if (so.status === 'Draft' || !inRange(so.createdAt)) continue;
    const val = convertToIdr(so.totalAmount, so.currency, usdToIdrRate);
    totalSoIdr += val;
    const prev = customerMap.get(so.customerId) || {
      name: so.customerName || so.customerId,
      count: 0,
      amountIdr: 0,
    };
    prev.count += 1;
    prev.amountIdr += val;
    customerMap.set(so.customerId, prev);
  }

  const supplierMap = new Map<string, { name: string; count: number; amountIdr: number }>();
  let totalPoIdr = 0;
  for (const po of purchaseOrders) {
    if (po.status === 'Cancelled' || po.status === 'Draft' || !inRange(po.createdAt)) continue;
    const val = convertToIdr(po.totalAmount, po.currency, po.exchangeRate || usdToIdrRate);
    totalPoIdr += val;
    const prev = supplierMap.get(po.supplierId) || {
      name: po.supplierName || po.supplierId,
      count: 0,
      amountIdr: 0,
    };
    prev.count += 1;
    prev.amountIdr += val;
    supplierMap.set(po.supplierId, prev);
  }

  const catMap = new Map<string, { name: string; count: number; amountIdr: number }>();
  let totalStockVal = 0;
  for (const p of products) {
    if (p.isService) continue;
    const qty = getTotalProductStock(p);
    const val = qty * convertToIdr(p.buyPrice, p.currency, usdToIdrRate);
    totalStockVal += val;
    const key = p.catalogCategoryId || p.categoryId || (p.categoryName || '').trim().toLowerCase() || 'other';
    const prev = catMap.get(key) || {
      name: p.categoryName || p.categoryId || 'Lainnya',
      count: 0,
      amountIdr: 0,
    };
    prev.count += 1;
    prev.amountIdr += val;
    catMap.set(key, prev);
  }

  const toRanked = (
    map: Map<string, { name: string; count: number; amountIdr: number }>,
    total: number
  ): ExecutiveRankItem[] =>
    Array.from(map.entries())
      .map(([id, item]) => ({
        id,
        name: item.name,
        count: item.count,
        amountIdr: item.amountIdr,
        sharePercent: total > 0 ? Math.round((item.amountIdr / total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.amountIdr - a.amountIdr)
      .slice(0, 5);

  return {
    topCustomers: toRanked(customerMap, totalSoIdr),
    topSuppliers: toRanked(supplierMap, totalPoIdr),
    stockByCategory: toRanked(catMap, totalStockVal),
  };
}

export const UNVERIFIED_PARTNER_MAX_TX_IDR = 10_000_000;

export function getPartnerVerificationStatus(partner?: {
  verificationStatus?: PartnerVerificationStatus;
}): PartnerVerificationStatus {
  if (!partner || !partner.verificationStatus) return 'Verified';
  return partner.verificationStatus;
}

export function resolveSupplierTermDays(
  scheme: SupplierPaymentScheme | undefined,
  requestedDays: number
): number {
  if (scheme === 'CBD' || scheme === 'COD') return 0;
  return Math.max(1, Math.min(365, Math.round(requestedDays || 30)));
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

export function isSafeDocumentUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('blob:')) {
    return true;
  }
  return (
    trimmed.startsWith('data:application/pdf;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  );
}

// =========================================================================
// Enterprise Level-Up Pure Logic Helpers
// =========================================================================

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

export interface VatLineDetail {
  id: string;
  docNumber: string;
  taxInvoiceNumber?: string;
  date: string;
  counterpartyName: string;
  type: 'PPN_KELUARAN' | 'PPN_MASUKAN' | 'RETUR_PENJUALAN' | 'RETUR_PEMBELIAN';
  dppIdr: number;
  vatIdr: number;
}

export interface VatReconciliationSummary {
  periodMonthKey: string;
  ppnKeluaranGrossIdr: number;
  ppnMasukanGrossIdr: number;
  salesReturnVatIdr: number;
  purchaseReturnVatIdr: number;
  netPpnKeluaranIdr: number;
  netPpnMasukanIdr: number;
  netVatPayableIdr: number;
  statusLabel: 'Kurang Bayar' | 'Lebih Bayar' | 'Nihil';
  details: VatLineDetail[];
}

export function computeVatReconciliation(
  invoices: AccountingInvoice[],
  goodsReturns: GoodsReturn[],
  defaultUsdToIdrRate: number,
  periodMonthKey: string = 'ALL',
  options?: {
    isPkp?: boolean;
    taxRatePercent?: number;
    orders?: Array<{ id: string; number?: string; subtotal?: number; taxAmount?: number }>;
  }
): VatReconciliationSummary {
  const rateFallback = defaultUsdToIdrRate > 0 ? defaultUsdToIdrRate : 16200;
  const isPkp = options?.isPkp ?? true;
  const matchesPeriod = (iso?: string): boolean => {
    if (!periodMonthKey || periodMonthKey === 'ALL') return true;
    return (iso || '').slice(0, 7) === periodMonthKey;
  };

  let ppnKeluaranGrossIdr = 0;
  let ppnMasukanGrossIdr = 0;
  let salesReturnVatIdr = 0;
  let purchaseReturnVatIdr = 0;
  const details: VatLineDetail[] = [];

  invoices.forEach((inv) => {
    const docDate = (inv.issueDate || inv.createdAt || '').slice(0, 10);
    if (!matchesPeriod(docDate)) return;
    const totalIdr = convertToIdr(inv.totalAmount, inv.currency, inv.exchangeRate || rateFallback);
    
    let vatIdr = 0;
    let dppIdr = totalIdr;
    if (isPkp) {
      const linkedOrder = options?.orders?.find(
        (o) => o.id === inv.referenceOrderId || o.number === inv.referenceOrderNumber
      );
      if (linkedOrder?.subtotal !== undefined && linkedOrder?.taxAmount !== undefined) {
        const ordSubIdr = convertToIdr(linkedOrder.subtotal, inv.currency, inv.exchangeRate || rateFallback);
        const ordTaxIdr = convertToIdr(linkedOrder.taxAmount, inv.currency, inv.exchangeRate || rateFallback);
        dppIdr = ordSubIdr;
        vatIdr = ordTaxIdr;
      } else {
        const rate = options?.taxRatePercent ?? 11;
        const factor = 1 + rate / 100;
        dppIdr = Math.round(totalIdr / factor);
        vatIdr = totalIdr - dppIdr;
      }
    }

    if (inv.ledgerType === 'AR') {
      ppnKeluaranGrossIdr += vatIdr;
      details.push({
        id: inv.id,
        docNumber: inv.invoiceNumber,
        taxInvoiceNumber: inv.taxInvoiceNumber,
        date: docDate,
        counterpartyName: inv.counterpartyName || '-',
        type: 'PPN_KELUARAN',
        dppIdr,
        vatIdr,
      });
    } else {
      ppnMasukanGrossIdr += vatIdr;
      details.push({
        id: inv.id,
        docNumber: inv.invoiceNumber,
        taxInvoiceNumber: inv.taxInvoiceNumber,
        date: docDate,
        counterpartyName: inv.counterpartyName || '-',
        type: 'PPN_MASUKAN',
        dppIdr,
        vatIdr,
      });
    }
  });

  goodsReturns
    .filter((r) => r.status === 'Completed' && matchesPeriod(r.returnDate))
    .forEach((ret) => {
      const dppIdr = convertToIdr(ret.subtotal, ret.currency, rateFallback);
      const vatIdr = convertToIdr(ret.taxAmount, ret.currency, rateFallback);
      if (ret.returnType === 'SALES_RETURN') {
        salesReturnVatIdr += vatIdr;
        details.push({
          id: ret.id,
          docNumber: ret.returnNumber,
          date: ret.returnDate,
          counterpartyName: ret.counterpartyName,
          type: 'RETUR_PENJUALAN',
          dppIdr: -dppIdr,
          vatIdr: -vatIdr,
        });
      } else {
        purchaseReturnVatIdr += vatIdr;
        details.push({
          id: ret.id,
          docNumber: ret.returnNumber,
          date: ret.returnDate,
          counterpartyName: ret.counterpartyName,
          type: 'RETUR_PEMBELIAN',
          dppIdr: -dppIdr,
          vatIdr: -vatIdr,
        });
      }
    });

  const netPpnKeluaranIdr = Math.max(0, ppnKeluaranGrossIdr - salesReturnVatIdr);
  const netPpnMasukanIdr = Math.max(0, ppnMasukanGrossIdr - purchaseReturnVatIdr);
  const netVatPayableIdr = netPpnKeluaranIdr - netPpnMasukanIdr;

  const statusLabel: VatReconciliationSummary['statusLabel'] =
    netVatPayableIdr > 0 ? 'Kurang Bayar' : netVatPayableIdr < 0 ? 'Lebih Bayar' : 'Nihil';

  details.sort((a, b) => b.date.localeCompare(a.date));

  return {
    periodMonthKey,
    ppnKeluaranGrossIdr,
    ppnMasukanGrossIdr,
    salesReturnVatIdr,
    purchaseReturnVatIdr,
    netPpnKeluaranIdr,
    netPpnMasukanIdr,
    netVatPayableIdr,
    statusLabel,
    details,
  };
}

export function isDateInClosedPeriod(
  isoDate: string,
  periodClosings: AccountingPeriodLock[],
  accountingPeriods?: AccountingPeriod[]
): {
  locked: boolean;
  periodKey: string;
  lockRecord?: AccountingPeriodLock;
  postingPeriod?: AccountingPeriod;
  status?: PostingPeriodStatus;
} {
  const datePart = (isoDate || '').slice(0, 10);
  const periodKey = datePart.slice(0, 7);
  if (datePart.length === 10 && accountingPeriods && accountingPeriods.length > 0) {
    const matchedPeriod = accountingPeriods.find(
      (p) =>
        (p.status === 'Locked' || p.status === 'Closed') &&
        datePart >= p.startDate &&
        datePart <= p.endDate
    );
    if (matchedPeriod) {
      return {
        locked: true,
        periodKey: matchedPeriod.periodCode || periodKey,
        postingPeriod: matchedPeriod,
        status: matchedPeriod.status,
      };
    }
  }
  if (!periodKey || periodKey.length !== 7) {
    return { locked: false, periodKey: '' };
  }
  const found = periodClosings.find((p) => p.periodKey === periodKey && p.locked);
  return {
    locked: Boolean(found),
    periodKey,
    lockRecord: found,
    status: found ? 'Locked' : undefined,
  };
}

export interface BudgetVsActualRow {
  periodKey: string;
  monthLabel: string;
  targetRevenueIdr: number;
  actualRevenueIdr: number;
  revenueAttainmentPercent: number;
  maxCogsIdr: number;
  actualCogsIdr: number;
  cogsVarianceIdr: number;
  maxOpexIdr: number;
  actualOpexIdr: number;
  opexVarianceIdr: number;
  targetNetIncomeIdr: number;
  actualNetIncomeIdr: number;
  netIncomeVarianceIdr: number;
  notes?: string;
}

export function computeBudgetVsActual(
  budgets: MonthlyBudget[],
  monthlySummary: MonthlyPerformanceSummary,
  lang: 'id' | 'en' = 'id'
): BudgetVsActualRow[] {
  const actualMap = new Map(monthlySummary.months.map((m) => [m.monthKey, m]));
  return [...budgets]
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
    .map((b) => {
      const actual = actualMap.get(b.periodKey);
      const actualRevenueIdr = actual?.revenueIdr ?? 0;
      const actualCogsIdr = actual?.cogsIdr ?? 0;
      const actualOpexIdr = actual?.operatingExpensesIdr ?? 0;
      const actualNetIncomeIdr = actual?.netIncomeIdr ?? 0;
      const targetNetIncomeIdr = b.targetRevenueIdr - b.maxCogsIdr - b.maxOpexIdr;
      const revenueAttainmentPercent =
        b.targetRevenueIdr > 0 ? (actualRevenueIdr / b.targetRevenueIdr) * 100 : 0;

      return {
        periodKey: b.periodKey,
        monthLabel: formatMonthKeyLabel(b.periodKey, lang),
        targetRevenueIdr: b.targetRevenueIdr,
        actualRevenueIdr,
        revenueAttainmentPercent,
        maxCogsIdr: b.maxCogsIdr,
        actualCogsIdr,
        cogsVarianceIdr: b.maxCogsIdr - actualCogsIdr,
        maxOpexIdr: b.maxOpexIdr,
        actualOpexIdr,
        opexVarianceIdr: b.maxOpexIdr - actualOpexIdr,
        targetNetIncomeIdr,
        actualNetIncomeIdr,
        netIncomeVarianceIdr: actualNetIncomeIdr - targetNetIncomeIdr,
        notes: b.notes,
      };
    });
}

export interface BatchAlertsSummary {
  expired: InventoryBatch[];
  expiringSoon: InventoryBatch[];
  warrantyExpiringSoon: InventoryBatch[];
}

export function computeBatchAlerts(
  batches: InventoryBatch[],
  referenceDate: Date = new Date(),
  windowDays: number = 60
): BatchAlertsSummary {
  const refDay = referenceDate.toISOString().slice(0, 10);
  const windowLimit = new Date(referenceDate.getTime() + windowDays * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const activeBatches = batches.filter((b) => b.qty > 0 && b.status !== 'Depleted');
  const expired: InventoryBatch[] = [];
  const expiringSoon: InventoryBatch[] = [];
  const warrantyExpiringSoon: InventoryBatch[] = [];

  activeBatches.forEach((b) => {
    if (b.status === 'Expired' || (b.expiryDate && b.expiryDate <= refDay)) {
      expired.push(b);
    } else if (b.expiryDate && b.expiryDate > refDay && b.expiryDate <= windowLimit) {
      expiringSoon.push(b);
    }

    if (b.warrantyUntil && b.warrantyUntil >= refDay && b.warrantyUntil <= windowLimit) {
      warrantyExpiringSoon.push(b);
    }
  });

  return { expired, expiringSoon, warrantyExpiringSoon };
}

export interface SmartReminderDraft {
  id: string;
  category: 'AR_OVERDUE' | 'PO_APPROVAL' | 'LOW_STOCK' | 'BATCH_EXPIRY';
  severity: 'critical' | 'warning' | 'info';
  recipientName: string;
  phone?: string;
  email?: string;
  subject: string;
  message: string;
  whatsappUrl?: string;
  mailtoUrl?: string;
  targetModule: AppModule;
}

function sanitizePhoneForWhatsApp(phone?: string): string | undefined {
  if (!phone) return undefined;
  let digits = phone.replace(/[^\d]/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  return digits.length >= 8 ? digits : undefined;
}

export function buildReminderDrafts(params: {
  invoices: AccountingInvoice[];
  purchaseOrders: PurchaseOrder[];
  products: Product[];
  batches: InventoryBatch[];
  customers: Customer[];
  suppliers?: Supplier[];
  lang?: 'id' | 'en';
  companyName?: string;
  referenceDate?: Date;
}): SmartReminderDraft[] {
  const {
    invoices,
    purchaseOrders,
    products,
    batches,
    customers,
    suppliers = [],
    lang = 'id',
    companyName = 'PT Domestiq Hub Indonesia',
    referenceDate = new Date(),
  } = params;
  const drafts: SmartReminderDraft[] = [];
  const refTime = referenceDate.getTime();
  const threeDaysAheadMs = refTime + 3 * 86_400_000;

  invoices
    .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
    .forEach((inv) => {
      const dueMs = new Date(inv.dueDate).getTime();
      if (!Number.isFinite(dueMs) || dueMs > threeDaysAheadMs) return;
      const isOverdue = dueMs < refTime;
      const cus = customers.find((c) => c.id === inv.counterpartyId);
      const phone = cus?.picFinancePhone || cus?.phone;
      const email = cus?.email;
      const recipientName = cus?.picFinanceName || cus?.name || inv.counterpartyName || 'Finance PIC';
      const dueFormatted = formatCurrency(inv.balanceDue, inv.currency);
      const subject =
        lang === 'en'
          ? `[Payment Reminder] Invoice ${inv.invoiceNumber} — ${companyName}`
          : `[Pengingat Tagihan] Invoice ${inv.invoiceNumber} — ${companyName}`;
      const message =
        lang === 'en'
          ? `Dear ${recipientName} (${inv.counterpartyName || ''}),\nThis is a polite reminder regarding Invoice ${inv.invoiceNumber} (Ref ${inv.referenceOrderNumber || '-'}) with outstanding balance ${dueFormatted}, due date ${inv.dueDate}. Please let us know once transfer is scheduled.\nThank you, Finance Team - ${companyName}.`
          : `Yth. Bapak/Ibu ${recipientName} (${inv.counterpartyName || ''}),\nKami mengingatkan tagihan ${inv.invoiceNumber} (Ref ${inv.referenceOrderNumber || '-'}) dengan sisa saldo ${dueFormatted} (jatuh tempo ${inv.dueDate}). Mohon konfirmasi apabila pembayaran telah dijadwalkan.\nTerima kasih, Tim Finance - ${companyName}.`;

      const waNum = sanitizePhoneForWhatsApp(phone);
      drafts.push({
        id: `rem_ar_${inv.id}`,
        category: 'AR_OVERDUE',
        severity: isOverdue ? 'critical' : 'warning',
        recipientName,
        phone,
        email,
        subject,
        message,
        whatsappUrl: waNum ? `https://wa.me/${waNum}?text=${encodeURIComponent(message)}` : undefined,
        mailtoUrl: email
          ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
          : undefined,
        targetModule: 'accounting',
      });
    });

  purchaseOrders
    .filter((po) => po.status === 'Submitted')
    .forEach((po) => {
      const totalFormatted = formatCurrency(po.totalAmount, po.currency);
      const tierLabel = po.approvalTierRequired === 'Direktur' ? 'Direktur' : 'Manager / Direktur';
      const subject =
        lang === 'en'
          ? `PO Approval Needed: ${po.poNumber} (${totalFormatted})`
          : `Persetujuan PO Dibutuhkan: ${po.poNumber} (${totalFormatted})`;
      const message =
        lang === 'en'
          ? `Approval Request (${tierLabel}): ${po.poNumber} for supplier ${po.supplierName || '-'} worth ${totalFormatted} is waiting for review in ${companyName} ERP.`
          : `Permintaan Approval (${tierLabel}): ${po.poNumber} untuk supplier ${po.supplierName || '-'} senilai ${totalFormatted} menunggu persetujuan Anda di sistem ERP ${companyName}.`;

      drafts.push({
        id: `rem_po_${po.id}`,
        category: 'PO_APPROVAL',
        severity: po.approvalTierRequired === 'Direktur' ? 'critical' : 'warning',
        recipientName: tierLabel,
        subject,
        message,
        targetModule: 'purchasing',
      });
    });

  products.filter(isLowStockProduct).forEach((prd) => {
    const total = getTotalProductStock(prd);
    const subject =
      lang === 'en'
        ? `Low Stock Reorder Alert: ${prd.sku} (${prd.name})`
        : `Peringatan Stok Minimum: ${prd.sku} (${prd.name})`;
    const message =
      lang === 'en'
        ? `Stock alert: ${prd.name} (${prd.sku}) has ${total} ${prd.uomCode} remaining across warehouses (min threshold: ${prd.minStock} ${prd.uomCode}). Please initiate PO / RFQ.`
        : `Peringatan Stok Minimum: ${prd.name} (${prd.sku}) tersisa ${total} ${prd.uomCode} (batas min: ${prd.minStock} ${prd.uomCode}). Mohon segera buat RFQ / PO restock.`;
    const defaultSup = suppliers[0];
    drafts.push({
      id: `rem_stk_${prd.id}`,
      category: 'LOW_STOCK',
      severity: 'critical',
      recipientName: 'Tim Purchasing & Gudang',
      email: defaultSup?.email,
      subject,
      message,
      targetModule: 'inventory',
    });
  });

  const batchAlerts = computeBatchAlerts(batches, referenceDate, 60);
  [...batchAlerts.expired, ...batchAlerts.expiringSoon].forEach((b) => {
    const isExpired = batchAlerts.expired.some((x) => x.id === b.id);
    const subject =
      lang === 'en'
        ? `${isExpired ? 'EXPIRED' : 'Expiring Soon'} Batch ${b.batchNumber} (${b.productSku || b.productId})`
        : `${isExpired ? 'KEDALUWARSA' : 'Mendekati Expired'} Batch ${b.batchNumber} (${b.productSku || b.productId})`;
    const message =
      lang === 'en'
        ? `Batch ${b.batchNumber} of ${b.productName || b.productId} (${b.qty} unit at ${b.warehouseName || b.warehouseId}) ${isExpired ? 'is EXPIRED' : 'expires on'} ${b.expiryDate || '-'}. Please quarantine or prioritize FEFO issue.`
        : `Batch ${b.batchNumber} untuk ${b.productName || b.productId} (${b.qty} unit di ${b.warehouseName || b.warehouseId}) ${isExpired ? 'telah KEDALUWARSA pada' : 'akan expired pada'} ${b.expiryDate || '-'}. Segera lakukan karantina atau FEFO.`;

    drafts.push({
      id: `rem_bat_${b.id}`,
      category: 'BATCH_EXPIRY',
      severity: isExpired ? 'critical' : 'warning',
      recipientName: `Gudang ${b.warehouseName || b.warehouseId}`,
      subject,
      message,
      targetModule: 'inventory',
    });
  });

  return drafts;
}

export function sanitizeAuthProfileFields(input: {
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
}): {
  emailLower: string;
  displayName: string;
  photoURL: string;
} {
  const emailLower = (input.email || '').trim().toLowerCase();
  const fallbackName = emailLower.includes('@')
    ? emailLower.split('@')[0]
    : 'User Domestiq';
  const rawName = sanitizeString(input.displayName || '', 120);
  const displayName = rawName.length >= 1 ? rawName : fallbackName.slice(0, 120) || 'User Domestiq';
  const rawPhoto = (input.photoURL || '').trim();
  const photoURL = rawPhoto.length <= 512 ? rawPhoto : '';
  return { emailLower, displayName, photoURL };
}

export function formatSupabaseAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return 'Gagal memverifikasi sesi login.';
  const lower = raw.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi salah. Periksa kembali kredensial Anda.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email Anda belum dikonfirmasi. Silakan cek kotak masuk email atau hubungi Direktur.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Email ini sudah terdaftar. Silakan masuk menggunakan tab Login.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan otentikasi. Tunggu beberapa saat lalu coba lagi.';
  }
  if (
    lower.includes('could not find the table') ||
    lower.includes('schema cache') ||
    lower.includes('pgrst205') ||
    (lower.includes('relation') && lower.includes('does not exist'))
  ) {
    return 'Tabel database ERP belum dibuat di Supabase (schema cache kosong). Jalankan file supabase/migrations/20261128000001_init_erp_schema.sql satu kali di Supabase Dashboard → SQL Editor, lalu muat ulang halaman ini.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Akses data ditolak oleh Row Level Security (RLS) Supabase. Pastikan profil & role Anda aktif.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('fetcherror')) {
    return 'Koneksi ke server Supabase terputus. Periksa koneksi internet Anda lalu coba lagi.';
  }
  return raw;
}

export const DEFAULT_SUPPLIER_CATEGORIES = ['IT', 'Safety/MRO', 'Packaging', 'ATK'] as const;

export function isCompanyPkp(settings?: Pick<CompanySettings, 'isPkp'>): boolean {
  return settings?.isPkp === true;
}

export function getEffectiveTaxRatePercent(
  settings?: Pick<CompanySettings, 'isPkp' | 'taxRatePercent'>
): number {
  if (!isCompanyPkp(settings)) return 0;
  const raw = Number(settings?.taxRatePercent ?? 11);
  return Number.isFinite(raw) && raw >= 0 ? Math.min(100, raw) : 11;
}

export function normalizeSupplierCategories(
  categories?: string[],
  extra?: string[]
): string[] {
  const merged = [
    ...(categories && categories.length > 0 ? categories : DEFAULT_SUPPLIER_CATEGORIES),
    ...(extra || []),
  ];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of merged) {
    const trimmed = (item || '').trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      cleaned.push(trimmed);
    }
  }
  return cleaned.length > 0 ? cleaned : [...DEFAULT_SUPPLIER_CATEGORIES];
}

export function isServiceOrderItem(
  item: { isService?: boolean; productId?: string },
  products: Product[]
): boolean {
  if (item.isService) return true;
  if (!item.productId) return false;
  return Boolean(products.find((p) => p.id === item.productId)?.isService);
}

export function splitOrderSubtotalByService(
  items: Array<{ productId?: string; isService?: boolean; lineTotal?: number; qty?: number; unitPrice?: number }>,
  products: Product[]
): { stockSubtotal: number; serviceSubtotal: number } {
  let stockSubtotal = 0;
  let serviceSubtotal = 0;
  for (const item of items) {
    const lineVal =
      typeof item.lineTotal === 'number'
        ? item.lineTotal
        : Math.round(Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.unitPrice) || 0) * 100) / 100;
    if (isServiceOrderItem(item, products)) {
      serviceSubtotal += lineVal;
    } else {
      stockSubtotal += lineVal;
    }
  }
  return {
    stockSubtotal: Math.round(stockSubtotal * 100) / 100,
    serviceSubtotal: Math.round(serviceSubtotal * 100) / 100,
  };
}
export function computeBalancedIdrSplit(
  subtotalOrigin: number,
  totalOrigin: number,
  currency: CurrencyCode,
  usdToIdrRate: number,
  stockSubtotalOrigin?: number,
  serviceSubtotalOrigin?: number
): {
  subtotalIdr: number;
  taxIdr: number;
  totalIdr: number;
  stockSubtotalIdr: number;
  serviceSubtotalIdr: number;
} {
  const totalIdr = convertToIdr(totalOrigin, currency, usdToIdrRate);
  let subtotalIdr = convertToIdr(subtotalOrigin, currency, usdToIdrRate);
  if (subtotalIdr > totalIdr) {
    subtotalIdr = totalIdr;
  }
  const taxIdr = Math.max(0, totalIdr - subtotalIdr);

  if (stockSubtotalOrigin === undefined && serviceSubtotalOrigin === undefined) {
    return {
      subtotalIdr,
      taxIdr,
      totalIdr,
      stockSubtotalIdr: subtotalIdr,
      serviceSubtotalIdr: 0,
    };
  }

  let stockSubtotalIdr = convertToIdr(stockSubtotalOrigin ?? 0, currency, usdToIdrRate);
  let serviceSubtotalIdr = convertToIdr(serviceSubtotalOrigin ?? 0, currency, usdToIdrRate);
  if (stockSubtotalIdr + serviceSubtotalIdr !== subtotalIdr) {
    if (serviceSubtotalIdr > 0 && stockSubtotalIdr === 0) {
      serviceSubtotalIdr = subtotalIdr;
    } else if (stockSubtotalIdr > 0 && serviceSubtotalIdr === 0) {
      stockSubtotalIdr = subtotalIdr;
    } else {
      stockSubtotalIdr = Math.max(0, subtotalIdr - serviceSubtotalIdr);
    }
  }
  return {
    subtotalIdr,
    taxIdr,
    totalIdr,
    stockSubtotalIdr,
    serviceSubtotalIdr,
  };
}

// ============================================================================
// SAP BUSINESS ONE DOCUMENT FLOW & 3-WAY MATCHING ENGINE (TAHAP 1)
// ============================================================================

export interface SapValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SapThreeWayValidationResult extends SapValidationResult {
  matchStatus: SapThreeWayMatchStatus;
  totalInvoiceableQty: number;
  calculatedSubtotal: number;
}

export interface OpenOrderLineSummary {
  itemIndex: number;
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  isService: boolean;
  orderedQty: number;
  fulfilledNetQty: number;
  remainingOpenQty: number;
  unitPrice: number;
}

export interface InvoiceableGrpoLine {
  goodsReceiptId: string;
  grpoNumber: string;
  goodsReceiptItemId: string;
  purchaseOrderId: string;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService: boolean;
  receivedQty: number;
  returnedQty: number;
  invoicedQty: number;
  remainingInvoiceableQty: number;
  lockedUnitPrice: number;
}

export interface InvoiceableDoLine {
  deliveryOrderId: string;
  doNumber: string;
  deliveryOrderItemId: string;
  salesOrderId: string;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService: boolean;
  deliveredQty: number;
  returnedQty: number;
  invoicedQty: number;
  remainingInvoiceableQty: number;
  lockedUnitPrice: number;
}

export function canTransitionSapDocumentStatus(
  from: SapDocumentStatus,
  to: SapDocumentStatus
): boolean {
  const transitions: Record<SapDocumentStatus, SapDocumentStatus[]> = {
    Draft: ['Open', 'Partially Delivered', 'Partially Received', 'Closed', 'Cancelled'],
    Open: ['Partially Delivered', 'Partially Received', 'Closed', 'Cancelled'],
    'Partially Delivered': ['Partially Delivered', 'Closed', 'Cancelled'],
    'Partially Received': ['Partially Received', 'Closed', 'Cancelled'],
    Closed: [],
    Cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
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

export function applyGrpoStockDelta(products: Product[], grpo: GoodsReceipt): Product[] {
  if (!grpo.warehouseId) return products;
  const whId = grpo.warehouseId;
  const deltaByProd = new Map<string, number>();

  for (const item of grpo.items || []) {
    if (item.isService || !item.productId) continue;
    const qty = Math.max(0, Number(item.receivedQty) || 0);
    if (qty > 0) {
      deltaByProd.set(item.productId, (deltaByProd.get(item.productId) || 0) + qty);
    }
  }

  return products.map((p) => {
    if (p.isService) return p;
    const delta = deltaByProd.get(p.id);
    if (!delta) return p;
    const current = Number(p.warehouseStocks?.[whId] || 0);
    return {
      ...p,
      warehouseStocks: {
        ...p.warehouseStocks,
        [whId]: Math.round((current + delta) * 100) / 100,
      },
    };
  });
}

export function applyDeliveryOrderStockDelta(
  products: Product[],
  deliveryOrder: DeliveryOrder
): Product[] {
  if (!deliveryOrder.warehouseId) return products;
  const whId = deliveryOrder.warehouseId;
  const deltaByProd = new Map<string, number>();

  for (const item of deliveryOrder.items || []) {
    if (item.isService || !item.productId) continue;
    const qty = Math.max(0, Number(item.deliveredQty) || 0);
    if (qty > 0) {
      deltaByProd.set(item.productId, (deltaByProd.get(item.productId) || 0) + qty);
    }
  }

  return products.map((p) => {
    if (p.isService) return p;
    const delta = deltaByProd.get(p.id);
    if (!delta) return p;
    const current = Number(p.warehouseStocks?.[whId] || 0);
    return {
      ...p,
      warehouseStocks: {
        ...p.warehouseStocks,
        [whId]: Math.max(0, Math.round((current - delta) * 100) / 100),
      },
    };
  });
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

export function validateDocumentReturnPosting(params: {
  docReturn: DocumentReturn;
  goodsReceipts?: GoodsReceipt[];
  deliveryOrders?: DeliveryOrder[];
  products?: Product[];
}): SapValidationResult {
  const {
    docReturn,
    goodsReceipts = [],
    deliveryOrders = [],
    products = [],
  } = params;
  const errors: string[] = [];

  if (docReturn.isPosted || (docReturn.status !== 'Draft' && docReturn.status !== 'Open')) {
    errors.push(`Dokumen ${docReturn.returnNumber} sudah diposting atau dibatalkan.`);
  }

  if (docReturn.returnType === 'GOODS_RETURN' || docReturn.returnType === 'SALES_RETURN') {
    if (!docReturn.items || docReturn.items.length === 0) {
      errors.push('Dokumen retur fisik wajib memiliki minimal 1 baris item.');
    }

    for (const item of docReturn.items || []) {
      const qty = Number(item.qty) || 0;
      if (qty <= 0) {
        errors.push(`Kuantitas retur ${item.productName} harus lebih dari 0.`);
        continue;
      }

      if (docReturn.returnType === 'GOODS_RETURN' && item.goodsReceiptItemId) {
        const grItem = goodsReceipts
          .flatMap((g) => g.items)
          .find((gi) => gi.id === item.goodsReceiptItemId);
        if (!grItem) {
          errors.push(`Baris GRPO sumber untuk ${item.productName} tidak ditemukan.`);
        } else {
          const maxReturnable = Math.max(
            0,
            grItem.receivedQty - grItem.invoicedQty - grItem.returnedQty
          );
          if (qty > maxReturnable + 0.0001) {
            errors.push(
              `Retur ${item.productName} (${qty}) melebihi sisa barang GRPO yang belum ditagih (${maxReturnable}).`
            );
          }
        }

        if (docReturn.affectsStock && !item.isService && item.productId && docReturn.warehouseId) {
          const prod = products.find((p) => p.id === item.productId);
          const available = Number(prod?.warehouseStocks?.[docReturn.warehouseId] || 0);
          if (available + 0.0001 < qty) {
            errors.push(
              `Stok gudang tidak cukup untuk retur vendor ${item.productName} (tersedia: ${available}, retur: ${qty}).`
            );
          }
        }
      }

      if (docReturn.returnType === 'SALES_RETURN' && item.deliveryOrderItemId) {
        const doItem = deliveryOrders
          .flatMap((d) => d.items)
          .find((di) => di.id === item.deliveryOrderItemId);
        if (!doItem) {
          errors.push(`Baris DO sumber untuk ${item.productName} tidak ditemukan.`);
        } else {
          const maxReturnable = Math.max(
            0,
            doItem.deliveredQty - doItem.invoicedQty - doItem.returnedQty
          );
          if (qty > maxReturnable + 0.0001) {
            errors.push(
              `Retur penjualan ${item.productName} (${qty}) melebihi sisa barang DO yang belum ditagih (${maxReturnable}).`
            );
          }
        }
      }
    }
  } else if (
    (docReturn.returnType === 'AP_CREDIT_MEMO' || docReturn.returnType === 'AP_DEBIT_MEMO') &&
    !docReturn.apInvoiceId
  ) {
    errors.push('AP Credit/Debit Memo wajib terhubung ke A/P Invoice.');
  } else if (
    (docReturn.returnType === 'AR_CREDIT_MEMO' || docReturn.returnType === 'AR_DEBIT_MEMO') &&
    !docReturn.arInvoiceId
  ) {
    errors.push('AR Credit/Debit Memo wajib terhubung ke A/R Invoice.');
  }

  return { valid: errors.length === 0, errors };
}

// ============================================================================
// SAP BUSINESS ONE AUTOMATED ACCOUNTING & POSTING PERIODS (TAHAP 2)
// ============================================================================

export function canTransitionPostingPeriodStatus(
  from: PostingPeriodStatus,
  to: PostingPeriodStatus
): boolean {
  if (from === 'Closed') return to === 'Closed';
  if (from === 'Locked') return to === 'Open' || to === 'Closed' || to === 'Locked';
  return to === 'Open' || to === 'Locked' || to === 'Closed';
}

export function validatePostingPeriodRange(params: {
  periodCode: string;
  startDate: string;
  endDate: string;
  existingPeriods: AccountingPeriod[];
  excludeId?: string;
}): SapValidationResult {
  const { periodCode, startDate, endDate, existingPeriods, excludeId } = params;
  const errors: string[] = [];
  const code = periodCode.trim();

  if (!code || code.length < 4) {
    errors.push('Kode periode wajib diisi (contoh: 2026-12).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    errors.push('Format tanggal mulai dan tanggal akhir periode harus YYYY-MM-DD.');
  } else if (startDate > endDate) {
    errors.push('Tanggal mulai periode tidak boleh melebihi tanggal akhir.');
  }

  for (const p of existingPeriods) {
    if (excludeId && p.id === excludeId) continue;
    if (p.periodCode.toLowerCase() === code.toLowerCase()) {
      errors.push(`Kode periode ${code} sudah terdaftar.`);
      break;
    }
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
      p.startDate <= endDate &&
      p.endDate >= startDate
    ) {
      errors.push(
        `Rentang tanggal ${startDate} s/d ${endDate} bertabrakan dengan periode ${p.periodCode} (${p.startDate} s/d ${p.endDate}).`
      );
      break;
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface ResolvedGlAccountSet {
  inventory: { accountId: string; accountCode: string; accountName: string };
  grni: { accountId: string; accountCode: string; accountName: string };
  cogs: { accountId: string; accountCode: string; accountName: string };
  revenue: { accountId: string; accountCode: string; accountName: string };
  ar: { accountId: string; accountCode: string; accountName: string };
  ap: { accountId: string; accountCode: string; accountName: string };
  ppnMasukan: { accountId: string; accountCode: string; accountName: string };
  ppnKeluaran: { accountId: string; accountCode: string; accountName: string };
  realizedFxGain: { accountId: string; accountCode: string; accountName: string };
  realizedFxLoss: { accountId: string; accountCode: string; accountName: string };
  unrealizedFxGain: { accountId: string; accountCode: string; accountName: string };
  unrealizedFxLoss: { accountId: string; accountCode: string; accountName: string };
  expenseFallback: { accountId: string; accountCode: string; accountName: string };
}

function pickCoaEntry(
  accounts: ChartAccount[],
  preferredId: string | null | undefined,
  fallbackCodes: string[],
  defaultId: string,
  defaultName: string
): { accountId: string; accountCode: string; accountName: string } {
  if (preferredId) {
    const found = accounts.find((a) => a.id === preferredId);
    if (found) {
      return { accountId: found.id, accountCode: found.code, accountName: found.name };
    }
  }
  for (const code of fallbackCodes) {
    const byCode = accounts.find((a) => a.code === code);
    if (byCode) {
      return { accountId: byCode.id, accountCode: byCode.code, accountName: byCode.name };
    }
  }
  return {
    accountId: defaultId,
    accountCode: fallbackCodes[0] || '-',
    accountName: defaultName,
  };
}

export function resolveGlAccountMapping(
  accounts: ChartAccount[],
  determination?: GlAccountDetermination | null
): ResolvedGlAccountSet {
  return {
    inventory: pickCoaEntry(accounts, determination?.inventoryAccountId, ['1301'], 'coa_1301', 'Persediaan Barang Dagang'),
    grni: pickCoaEntry(accounts, determination?.grniAccountId, ['2102', '2101'], 'coa_2102', 'Hutang Penerimaan Belum Ditagih (GRNI)'),
    cogs: pickCoaEntry(accounts, determination?.cogsAccountId, ['5101'], 'coa_5101', 'Harga Pokok Penjualan (HPP)'),
    revenue: pickCoaEntry(accounts, determination?.revenueAccountId, ['4101'], 'coa_4101', 'Penjualan Barang Dagang'),
    ar: pickCoaEntry(accounts, determination?.arAccountId, ['1201'], 'coa_1201', 'Piutang Usaha (AR)'),
    ap: pickCoaEntry(accounts, determination?.apAccountId, ['2101'], 'coa_2101', 'Hutang Usaha (AP)'),
    ppnMasukan: pickCoaEntry(accounts, determination?.ppnMasukanAccountId, ['1401'], 'coa_1401', 'PPN Masukan'),
    ppnKeluaran: pickCoaEntry(accounts, determination?.ppnKeluaranAccountId, ['2201'], 'coa_2201', 'PPN Keluaran'),
    realizedFxGain: pickCoaEntry(accounts, determination?.realizedFxGainAccountId, ['7101'], 'coa_7101', 'Laba Selisih Kurs Terealisasi'),
    realizedFxLoss: pickCoaEntry(accounts, determination?.realizedFxLossAccountId, ['7201', '6104'], 'coa_7201', 'Rugi Selisih Kurs Terealisasi'),
    unrealizedFxGain: pickCoaEntry(accounts, determination?.unrealizedFxGainAccountId, ['7102', '7101'], 'coa_7102', 'Selisih Kurs Belum Terealisasi'),
    unrealizedFxLoss: pickCoaEntry(accounts, determination?.unrealizedFxLossAccountId, ['7201', '6104'], 'coa_7201', 'Rugi Selisih Kurs Terealisasi'),
    expenseFallback: pickCoaEntry(accounts, null, ['6104', '5101'], 'coa_6104', 'Beban Operasional & Bank'),
  };
}

export function buildAutoJournalPreviewForGrpo(params: {
  grpo: GoodsReceipt;
  poNumber?: string;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { grpo, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const fx = grpo.currency === 'IDR' ? 1 : Math.max(1, Number(grpo.exchangeRate) || 16250);
  const inventoryIdr = Math.round(
    (grpo.items || [])
      .filter((it) => !it.isService)
      .reduce((s, it) => s + (Number(it.receivedQty) || 0) * (Number(it.unitPrice) || 0) * fx, 0) * 100
  ) / 100;

  if (inventoryIdr <= 0) return [];
  return [
    {
      ...gl.inventory,
      debitIdr: inventoryIdr,
      creditIdr: 0,
      memo: `Masuk Persediaan GRPO ${grpo.grpoNumber}`,
    },
    {
      ...gl.grni,
      debitIdr: 0,
      creditIdr: inventoryIdr,
      memo: `Akrual GRNI menunggu A/P Invoice (${params.poNumber || grpo.purchaseOrderNumber})`,
    },
  ];
}

export function buildAutoJournalPreviewForApInvoice(params: {
  apInvoice: ApInvoice;
  goodsReceipts: GoodsReceipt[];
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { apInvoice, goodsReceipts, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const invFx = apInvoice.currency === 'IDR' ? 1 : Math.max(1, Number(apInvoice.exchangeRate) || 16250);

  const grByItemId = new Map<string, { gr: GoodsReceipt; itemUnitPrice: number }>();
  for (const gr of goodsReceipts) {
    for (const gi of gr.items || []) {
      grByItemId.set(gi.id, { gr, itemUnitPrice: Number(gi.unitPrice) || 0 });
    }
  }

  let grniClearIdr = 0;
  let serviceExpIdr = 0;
  for (const line of apInvoice.items || []) {
    const qty = Number(line.qty) || 0;
    const matched = grByItemId.get(line.goodsReceiptItemId);
    const grFx =
      matched && matched.gr.currency !== 'IDR'
        ? Math.max(1, Number(matched.gr.exchangeRate) || invFx)
        : matched?.gr.currency === 'IDR'
          ? 1
          : invFx;
    if (line.isService) {
      serviceExpIdr += Math.round(qty * (Number(line.unitPrice) || 0) * invFx * 100) / 100;
    } else {
      const unitPrice = matched ? matched.itemUnitPrice : Number(line.unitPrice) || 0;
      grniClearIdr += Math.round(qty * unitPrice * grFx * 100) / 100;
    }
  }

  const ppnIdr = Math.round((Number(apInvoice.taxAmount) || 0) * invFx * 100) / 100;
  const apTotalIdr = Math.round((Number(apInvoice.totalAmount) || 0) * invFx * 100) / 100;
  if (apTotalIdr <= 0) return [];

  const lines: JournalLine[] = [];
  if (grniClearIdr > 0) {
    lines.push({
      ...gl.grni,
      debitIdr: grniClearIdr,
      creditIdr: 0,
      memo: `Clearing GRNI oleh ${apInvoice.invoiceNumber}`,
    });
  }
  if (serviceExpIdr > 0) {
    lines.push({
      ...gl.expenseFallback,
      debitIdr: serviceExpIdr,
      creditIdr: 0,
      memo: `Biaya jasa ${apInvoice.invoiceNumber}`,
    });
  }
  if (ppnIdr > 0) {
    lines.push({
      ...gl.ppnMasukan,
      debitIdr: ppnIdr,
      creditIdr: 0,
      memo: `PPN Masukan ${apInvoice.invoiceNumber}`,
    });
  }

  const fxDiffIdr = Math.round((apTotalIdr - (grniClearIdr + serviceExpIdr + ppnIdr)) * 100) / 100;
  if (Math.abs(fxDiffIdr) > 0.05) {
    if (fxDiffIdr > 0) {
      lines.push({
        ...gl.realizedFxLoss,
        debitIdr: fxDiffIdr,
        creditIdr: 0,
        memo: `Selisih kurs GRPO vs A/P ${apInvoice.invoiceNumber}`,
      });
    } else {
      lines.push({
        ...gl.realizedFxGain,
        debitIdr: 0,
        creditIdr: Math.abs(fxDiffIdr),
        memo: `Laba selisih kurs GRPO vs A/P ${apInvoice.invoiceNumber}`,
      });
    }
  }

  lines.push({
    ...gl.ap,
    debitIdr: 0,
    creditIdr: apTotalIdr,
    memo: `Hutang Usaha ${apInvoice.supplierName}`,
  });

  return lines;
}

export function buildAutoJournalPreviewForDo(params: {
  deliveryOrder: DeliveryOrder;
  products: Product[];
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { deliveryOrder, products, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const productById = new Map(products.map((p) => [p.id, p]));

  const cogsIdr = Math.round(
    (deliveryOrder.items || [])
      .filter((it) => !it.isService && Boolean(it.productId))
      .reduce((sum, it) => {
        if (it.cogsLocked && (Number(it.totalCogsIdr) || 0) > 0) {
          return sum + Number(it.totalCogsIdr);
        }
        const prod = it.productId ? productById.get(it.productId) : undefined;
        const unitCost =
          prod && (Number(prod.movingAvgCostIdr) || 0) > 0
            ? Number(prod.movingAvgCostIdr)
            : prod && prod.buyPrice > 0
              ? prod.buyPrice
              : Number(it.unitPrice) || 0;
        return sum + (Number(it.deliveredQty) || 0) * unitCost;
      }, 0) * 100
  ) / 100;

  if (cogsIdr <= 0) return [];
  return [
    {
      ...gl.cogs,
      debitIdr: cogsIdr,
      creditIdr: 0,
      memo: `HPP Pengiriman ${deliveryOrder.doNumber}`,
    },
    {
      ...gl.inventory,
      debitIdr: 0,
      creditIdr: cogsIdr,
      memo: `Pengurangan Persediaan DO ${deliveryOrder.doNumber}`,
    },
  ];
}

export function buildAutoJournalPreviewForArInvoice(params: {
  arInvoice: ArInvoice;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { arInvoice, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const fx = arInvoice.currency === 'IDR' ? 1 : Math.max(1, Number(arInvoice.exchangeRate) || 16250);
  const arTotalIdr = Math.round((Number(arInvoice.totalAmount) || 0) * fx * 100) / 100;
  const ppnIdr = Math.round((Number(arInvoice.taxAmount) || 0) * fx * 100) / 100;
  const revIdr = Math.max(0, Math.round((arTotalIdr - ppnIdr) * 100) / 100);

  if (arTotalIdr <= 0) return [];
  const lines: JournalLine[] = [
    {
      ...gl.ar,
      debitIdr: arTotalIdr,
      creditIdr: 0,
      memo: `Piutang Usaha ${arInvoice.customerName}`,
    },
  ];
  if (revIdr > 0) {
    lines.push({
      ...gl.revenue,
      debitIdr: 0,
      creditIdr: revIdr,
      memo: `Pendapatan Penjualan ${arInvoice.invoiceNumber}`,
    });
  }
  if (ppnIdr > 0) {
    lines.push({
      ...gl.ppnKeluaran,
      debitIdr: 0,
      creditIdr: ppnIdr,
      memo: `PPN Keluaran ${arInvoice.invoiceNumber}`,
    });
  }
  return lines;
}

// ============================================================================
// SAP BUSINESS ONE INVENTORY VALUATION (FIFO / MOVING AVG) & LANDED COST (TAHAP 3)
// ============================================================================

export interface LandedCostAllocationInputItem {
  goodsReceiptItemId?: string | null;
  productId?: string | null;
  sku: string;
  productName: string;
  warehouseId?: string | null;
  qty: number;
  baseUnitCostIdr: number;
  unitWeightKg?: number;
  existingLandedCostIdr?: number;
  isService?: boolean;
}

export function allocateLandedCostProportionally(params: {
  landedCostId?: string;
  items: LandedCostAllocationInputItem[];
  totalLandedCostIdr: number;
  method: LandedCostAllocationMethod;
}): {
  allocations: LandedCostAllocation[];
  totalAllocatedIdr: number;
} {
  const landedCostId = params.landedCostId || 'lc_preview';
  const totalCostIdr = Math.round(Math.max(0, Number(params.totalLandedCostIdr) || 0) * 100) / 100;
  const physicalItems = params.items.filter((it) => !it.isService && (Number(it.qty) || 0) > 0);

  if (physicalItems.length === 0 || totalCostIdr <= 0) {
    return { allocations: [], totalAllocatedIdr: 0 };
  }

  const enriched = physicalItems.map((it) => {
    const qty = Math.max(0, Number(it.qty) || 0);
    const baseUnitCostIdr = Math.max(0, Number(it.baseUnitCostIdr) || 0);
    const baseValueIdr = Math.round(qty * baseUnitCostIdr * 100) / 100;
    const unitWeightKg = Math.max(0.0001, Number(it.unitWeightKg) || 1);
    const weightKg = Math.round(qty * unitWeightKg * 10000) / 10000;
    const basisValue =
      params.method === 'WEIGHT'
        ? weightKg
        : params.method === 'QTY'
          ? qty
          : Math.max(baseValueIdr, 1);
    return {
      it,
      qty,
      baseUnitCostIdr,
      baseValueIdr,
      weightKg,
      basisValue,
    };
  });

  const totalBasis = enriched.reduce((sum, row) => sum + row.basisValue, 0);
  if (totalBasis <= 0) {
    return { allocations: [], totalAllocatedIdr: 0 };
  }

  let runningAllocated = 0;
  const allocations: LandedCostAllocation[] = enriched.map((row, idx) => {
    const ratio = Math.round((row.basisValue / totalBasis) * 1_000_000) / 1_000_000;
    const allocatedCostIdr =
      idx === enriched.length - 1
        ? Math.round((totalCostIdr - runningAllocated) * 100) / 100
        : Math.round(totalCostIdr * (row.basisValue / totalBasis) * 100) / 100;
    runningAllocated = Math.round((runningAllocated + allocatedCostIdr) * 100) / 100;

    const priorLandedPerUnit =
      row.qty > 0 ? Math.max(0, Number(row.it.existingLandedCostIdr) || 0) / row.qty : 0;
    const allocatedUnitCostIdr = Math.round((allocatedCostIdr / row.qty) * 100) / 100;
    const newUnitCostIdr =
      Math.round((row.baseUnitCostIdr + priorLandedPerUnit + allocatedUnitCostIdr) * 100) / 100;

    return {
      id: `lca_${landedCostId}_${idx + 1}`,
      landedCostId,
      goodsReceiptItemId: row.it.goodsReceiptItemId ?? null,
      productId: row.it.productId ?? null,
      sku: row.it.sku,
      productName: row.it.productName,
      warehouseId: row.it.warehouseId ?? null,
      qty: row.qty,
      baseValueIdr: row.baseValueIdr,
      weightKg: row.weightKg,
      allocationBasisValue: row.basisValue,
      allocationRatio: ratio,
      allocatedCostIdr,
      allocatedUnitCostIdr,
      newUnitCostIdr,
    };
  });

  return {
    allocations,
    totalAllocatedIdr: Math.round(allocations.reduce((s, a) => s + a.allocatedCostIdr, 0) * 100) / 100,
  };
}

export function createCostLayerFromGrpoItem(params: {
  id: string;
  product: Product;
  warehouseId: string;
  warehouseName?: string;
  goodsReceiptId?: string | null;
  goodsReceiptItemId?: string | null;
  sourceDocumentNumber: string;
  layerDate: string;
  qty: number;
  baseUnitCostIdr: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
}): InventoryCostLayer {
  const now = params.createdAt || new Date().toISOString();
  const unitCostIdr = Math.round(Math.max(0, params.baseUnitCostIdr) * 100) / 100;
  const qty = Math.max(0, Number(params.qty) || 0);
  return {
    id: params.id,
    productId: params.product.id,
    productSku: params.product.sku,
    productName: params.product.name,
    warehouseId: params.warehouseId,
    warehouseName: params.warehouseName,
    goodsReceiptId: params.goodsReceiptId ?? null,
    goodsReceiptItemId: params.goodsReceiptItemId ?? null,
    sourceType: 'GRPO',
    sourceDocumentNumber: params.sourceDocumentNumber,
    layerDate: params.layerDate,
    valuationMethod: params.product.valuationMethod || 'MOVING_AVERAGE',
    initialQty: qty,
    remainingQty: qty,
    baseUnitCostIdr: unitCostIdr,
    landedUnitCostIdr: 0,
    unitCostIdr,
    totalCostIdr: Math.round(qty * unitCostIdr * 100) / 100,
    batchNumber: params.batchNumber,
    serialNumber: params.serialNumber,
    expiryDate: params.expiryDate,
    notes: params.notes,
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export function recalculateProductMovingAvgCostIdr(params: {
  product: Product;
  costLayers: InventoryCostLayer[];
  usdToIdrRate: number;
  warehouseId?: string;
}): number {
  const { product, costLayers, usdToIdrRate, warehouseId } = params;
  const active = costLayers.filter(
    (l) =>
      l.productId === product.id &&
      (!warehouseId || warehouseId === 'ALL' || l.warehouseId === warehouseId) &&
      l.remainingQty > 0
  );
  const qty = active.reduce((s, l) => s + l.remainingQty, 0);
  const val = active.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
  if (qty > 0) {
    return Math.round((val / qty) * 100) / 100;
  }
  return (
    Number(product.movingAvgCostIdr) ||
    convertToIdr(product.buyPrice, product.currency, usdToIdrRate)
  );
}

export function applyLandedCostToLayers(params: {
  layers: InventoryCostLayer[];
  allocations: LandedCostAllocation[];
  goodsReceiptId: string;
  landedCostNumber: string;
  updatedAt?: string;
}): {
  updatedLayers: InventoryCostLayer[];
  inventoryCapitalizedIdr: number;
  cogsAdjustedIdr: number;
} {
  const { layers, allocations, goodsReceiptId, landedCostNumber } = params;
  const now = params.updatedAt || new Date().toISOString();
  let inventoryCapitalizedIdr = 0;
  let totalAllocatedIdr = 0;

  const nextLayers = layers.map((layer) => ({ ...layer }));

  for (const alloc of allocations) {
    totalAllocatedIdr += alloc.allocatedCostIdr;
    const matchedLayer =
      nextLayers.find(
        (l) =>
          (alloc.goodsReceiptItemId && l.goodsReceiptItemId === alloc.goodsReceiptItemId) ||
          (l.goodsReceiptId === goodsReceiptId &&
            alloc.productId &&
            l.productId === alloc.productId)
      ) ||
      nextLayers.find(
        (l) =>
          alloc.productId &&
          l.productId === alloc.productId &&
          (!alloc.warehouseId || l.warehouseId === alloc.warehouseId)
      );

    if (matchedLayer) {
      const remRatio =
        matchedLayer.initialQty > 0
          ? Math.min(1, Math.max(0, matchedLayer.remainingQty / matchedLayer.initialQty))
          : 1;
      const invPart = Math.round(alloc.allocatedCostIdr * remRatio * 100) / 100;
      inventoryCapitalizedIdr = Math.round((inventoryCapitalizedIdr + invPart) * 100) / 100;

      const addUnit = alloc.allocatedUnitCostIdr;
      matchedLayer.landedUnitCostIdr =
        Math.round((matchedLayer.landedUnitCostIdr + addUnit) * 100) / 100;
      matchedLayer.unitCostIdr =
        Math.round((matchedLayer.unitCostIdr + addUnit) * 100) / 100;
      matchedLayer.totalCostIdr =
        Math.round(matchedLayer.remainingQty * matchedLayer.unitCostIdr * 100) / 100;
      matchedLayer.notes = `${matchedLayer.notes ? `${matchedLayer.notes} | ` : ''}+${landedCostNumber}`;
      matchedLayer.updatedAt = now;
    } else {
      inventoryCapitalizedIdr =
        Math.round((inventoryCapitalizedIdr + alloc.allocatedCostIdr) * 100) / 100;
    }
  }

  const cogsAdjustedIdr = Math.max(
    0,
    Math.round((totalAllocatedIdr - inventoryCapitalizedIdr) * 100) / 100
  );

  return {
    updatedLayers: nextLayers,
    inventoryCapitalizedIdr,
    cogsAdjustedIdr,
  };
}

export function consumeInventoryCostLayers(params: {
  layers: InventoryCostLayer[];
  productId: string;
  warehouseId: string;
  qty: number;
  valuationMethod?: InventoryValuationMethod;
  fallbackUnitCostIdr: number;
  preferredBatchNumber?: string;
  updatedAt?: string;
}): {
  updatedLayers: InventoryCostLayer[];
  unitCogsIdr: number;
  totalCogsIdr: number;
  layersConsumed: number;
  resolvedBatchNumber: string;
  resolvedSerialNumber: string;
} {
  const {
    layers,
    productId,
    warehouseId,
    qty,
    valuationMethod = 'MOVING_AVERAGE',
    fallbackUnitCostIdr,
    preferredBatchNumber,
  } = params;
  const now = params.updatedAt || new Date().toISOString();
  let needed = Math.max(0, Number(qty) || 0);

  if (needed <= 0) {
    return {
      updatedLayers: layers,
      unitCogsIdr: fallbackUnitCostIdr,
      totalCogsIdr: 0,
      layersConsumed: 0,
      resolvedBatchNumber: '',
      resolvedSerialNumber: '',
    };
  }

  const nextLayers = layers.map((l) => ({ ...l }));
  const eligible = nextLayers
    .filter(
      (l) => l.productId === productId && l.warehouseId === warehouseId && l.remainingQty > 0
    )
    .sort((a, b) => {
      if (preferredBatchNumber) {
        const aMatch = a.batchNumber === preferredBatchNumber ? 0 : 1;
        const bMatch = b.batchNumber === preferredBatchNumber ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
      }
      const dateCmp = (a.layerDate || '').localeCompare(b.layerDate || '');
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (createdCmp !== 0) return createdCmp;
      return a.id.localeCompare(b.id);
    });

  const whRemainingQty = eligible.reduce((s, l) => s + l.remainingQty, 0);
  const whRemainingVal = eligible.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
  const movingAvgUnitIdr =
    valuationMethod === 'MOVING_AVERAGE' && whRemainingQty > 0
      ? Math.round((whRemainingVal / whRemainingQty) * 100) / 100
      : 0;

  let consumedQty = 0;
  let totalCogsIdr = 0;
  let layersConsumed = 0;
  let firstBatch = '';
  let firstSerial = '';

  for (const layer of eligible) {
    if (needed <= 0.0001) break;
    const take = Math.min(needed, layer.remainingQty);
    if (take <= 0) continue;

    layer.remainingQty = Math.round(Math.max(0, layer.remainingQty - take) * 100) / 100;
    layer.totalCostIdr = Math.round(layer.remainingQty * layer.unitCostIdr * 100) / 100;
    layer.updatedAt = now;

    const unitCost =
      valuationMethod === 'MOVING_AVERAGE' && movingAvgUnitIdr > 0
        ? movingAvgUnitIdr
        : layer.unitCostIdr || fallbackUnitCostIdr;

    totalCogsIdr = Math.round((totalCogsIdr + take * unitCost) * 100) / 100;
    consumedQty += take;
    needed -= take;
    layersConsumed += 1;

    if (!firstBatch && layer.batchNumber) firstBatch = layer.batchNumber;
    if (!firstSerial && layer.serialNumber) firstSerial = layer.serialNumber;
  }

  if (needed > 0.0001) {
    totalCogsIdr = Math.round((totalCogsIdr + needed * fallbackUnitCostIdr) * 100) / 100;
    consumedQty += needed;
  }

  const unitCogsIdr =
    consumedQty > 0 ? Math.round((totalCogsIdr / consumedQty) * 100) / 100 : fallbackUnitCostIdr;

  return {
    updatedLayers: nextLayers,
    unitCogsIdr,
    totalCogsIdr,
    layersConsumed,
    resolvedBatchNumber: preferredBatchNumber || firstBatch,
    resolvedSerialNumber: firstSerial,
  };
}

export interface ProductWarehouseValuationSummary {
  productId: string;
  sku: string;
  productName: string;
  valuationMethod: InventoryValuationMethod;
  onHandQty: number;
  layeredQty: number;
  movingAvgUnitCostIdr: number;
  fifoNextUnitCostIdr: number;
  totalLandedCostIdr: number;
  totalInventoryValueIdr: number;
  activeLayersCount: number;
}

export function computeProductValuationSummary(params: {
  products: Product[];
  costLayers: InventoryCostLayer[];
  usdToIdrRate: number;
  warehouseId?: string;
}): ProductWarehouseValuationSummary[] {
  const { products, costLayers, usdToIdrRate, warehouseId } = params;
  const physicalProducts = products.filter((p) => !p.isService);

  return physicalProducts.map((prod) => {
    const onHandQty =
      !warehouseId || warehouseId === 'ALL'
        ? getTotalProductStock(prod)
        : Number(prod.warehouseStocks?.[warehouseId] ?? 0);

    const activeLayers = costLayers
      .filter(
        (l) =>
          l.productId === prod.id &&
          (!warehouseId || warehouseId === 'ALL' || l.warehouseId === warehouseId) &&
          l.remainingQty > 0
      )
      .sort((a, b) => (a.layerDate || '').localeCompare(b.layerDate || ''));

    const layeredQty = activeLayers.reduce((s, l) => s + l.remainingQty, 0);
    const layeredVal = activeLayers.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
    const totalLanded = activeLayers.reduce(
      (s, l) => s + l.remainingQty * (Number(l.landedUnitCostIdr) || 0),
      0
    );

    const baseUnitIdr = convertToIdr(prod.buyPrice, prod.currency, usdToIdrRate);
    const fallbackUnitIdr =
      (Number(prod.movingAvgCostIdr) || 0) > 0 ? Number(prod.movingAvgCostIdr) : baseUnitIdr;

    const movingAvgUnitCostIdr =
      layeredQty > 0 ? Math.round((layeredVal / layeredQty) * 100) / 100 : fallbackUnitIdr;
    const fifoNextUnitCostIdr =
      activeLayers.length > 0 ? activeLayers[0].unitCostIdr : fallbackUnitIdr;

    const unlayeredQty = Math.max(0, onHandQty - layeredQty);
    const valuationMethod: InventoryValuationMethod = prod.valuationMethod || 'MOVING_AVERAGE';
    const totalInventoryValueIdr =
      layeredQty > 0
        ? Math.round((layeredVal + unlayeredQty * fallbackUnitIdr) * 100) / 100
        : Math.round(onHandQty * fallbackUnitIdr * 100) / 100;

    return {
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      valuationMethod,
      onHandQty,
      layeredQty,
      movingAvgUnitCostIdr,
      fifoNextUnitCostIdr,
      totalLandedCostIdr: Math.round(totalLanded * 100) / 100,
      totalInventoryValueIdr,
      activeLayersCount: activeLayers.length,
    };
  });
}

export interface StockCardRow {
  id: string;
  date: string;
  documentNumber: string;
  eventType: 'GOODS_RECEIPT' | 'GOODS_ISSUE' | 'TRANSFER' | 'STOCK_OPNAME' | 'LANDED_COST';
  warehouseName: string;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  qtyIn: number;
  qtyOut: number;
  runningQty: number;
  unitCostIdr: number;
  valueDeltaIdr: number;
  runningValueIdr: number;
  notes?: string;
}

export function buildProductStockCard(params: {
  product: Product;
  warehouseId?: string;
  movements: StockMovement[];
  costLayers: InventoryCostLayer[];
  landedCosts: LandedCost[];
  warehouses: Warehouse[];
  usdToIdrRate: number;
}): {
  rows: StockCardRow[];
  openingQty: number;
  openingValueIdr: number;
  closingQty: number;
  closingValueIdr: number;
  currentAvgUnitCostIdr: number;
} {
  const { product, warehouseId = 'ALL', movements, landedCosts, warehouses, usdToIdrRate } = params;
  const whById = new Map(warehouses.map((w) => [w.id, w.name]));
  const baseUnitIdr = convertToIdr(product.buyPrice, product.currency, usdToIdrRate);
  const currentOnHand =
    warehouseId === 'ALL'
      ? getTotalProductStock(product)
      : Number(product.warehouseStocks?.[warehouseId] ?? 0);

  type RawEvent = {
    id: string;
    sortDate: string;
    date: string;
    documentNumber: string;
    eventType: StockCardRow['eventType'];
    warehouseName: string;
    batchNumber?: string;
    serialNumber?: string;
    expiryDate?: string;
    qtyDelta: number;
    unitCostIdr: number;
    valueDeltaIdr: number;
    notes?: string;
  };

  const events: RawEvent[] = [];

  for (const m of movements) {
    if (m.productId !== product.id) continue;
    const isSourceMatch = warehouseId === 'ALL' || m.warehouseId === warehouseId;
    const isTargetMatch =
      m.type === 'TRANSFER' && (warehouseId === 'ALL' || m.targetWarehouseId === warehouseId);

    if (m.type === 'TRANSFER') {
      if (warehouseId === 'ALL') {
        events.push({
          id: m.id,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || whById.get(m.warehouseId) || '-'} → ${m.targetWarehouseName || (m.targetWarehouseId ? whById.get(m.targetWarehouseId) : '-') || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: 0,
          unitCostIdr: m.unitCostIdr || baseUnitIdr,
          valueDeltaIdr: 0,
          notes: m.notes,
        });
      } else if (isSourceMatch) {
        const q = Math.abs(m.quantityDelta);
        const uc =
          m.unitCostIdr ||
          (m.unitCost ? convertToIdr(m.unitCost, product.currency, usdToIdrRate) : baseUnitIdr);
        events.push({
          id: `${m.id}_out`,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || '-'} → ${m.targetWarehouseName || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: -q,
          unitCostIdr: uc,
          valueDeltaIdr: -Math.round(q * uc * 100) / 100,
          notes: m.notes,
        });
      } else if (isTargetMatch) {
        const q = Math.abs(m.quantityDelta);
        const uc =
          m.unitCostIdr ||
          (m.unitCost ? convertToIdr(m.unitCost, product.currency, usdToIdrRate) : baseUnitIdr);
        events.push({
          id: `${m.id}_in`,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || '-'} → ${m.targetWarehouseName || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: q,
          unitCostIdr: uc,
          valueDeltaIdr: Math.round(q * uc * 100) / 100,
          notes: m.notes,
        });
      }
      continue;
    }

    if (!isSourceMatch) continue;
    const rawUnit =
      m.unitCostIdr && m.unitCostIdr > 0
        ? m.unitCostIdr
        : m.unitCost && m.unitCost > 0
          ? convertToIdr(m.unitCost, m.unitCost < 1000 && product.currency === 'USD' ? 'USD' : 'IDR', usdToIdrRate)
          : baseUnitIdr;
    const valDelta =
      m.totalCostIdr && m.totalCostIdr > 0
        ? m.quantityDelta >= 0
          ? m.totalCostIdr
          : -m.totalCostIdr
        : Math.round(m.quantityDelta * rawUnit * 100) / 100;

    events.push({
      id: m.id,
      sortDate: m.createdAt,
      date: m.createdAt.slice(0, 10),
      documentNumber: m.referenceNumber || m.movementNumber,
      eventType: m.type,
      warehouseName: m.warehouseName || whById.get(m.warehouseId) || '-',
      batchNumber: m.batchNumber,
      serialNumber: m.serialNumber,
      expiryDate: m.expiryDate,
      qtyDelta: m.quantityDelta,
      unitCostIdr: rawUnit,
      valueDeltaIdr: valDelta,
      notes: m.notes,
    });
  }

  for (const lc of landedCosts) {
    if (!lc.isPosted || lc.status !== 'Posted') continue;
    for (const alloc of lc.allocations || []) {
      if (alloc.productId !== product.id) continue;
      if (warehouseId !== 'ALL' && alloc.warehouseId && alloc.warehouseId !== warehouseId) continue;
      events.push({
        id: `lc_${lc.id}_${alloc.id}`,
        sortDate: lc.postedAt || `${lc.postingDate}T12:00:00.000Z`,
        date: lc.postingDate,
        documentNumber: lc.landedCostNumber,
        eventType: 'LANDED_COST',
        warehouseName: (alloc.warehouseId && whById.get(alloc.warehouseId)) || 'Multi-Gudang',
        qtyDelta: 0,
        unitCostIdr: alloc.allocatedUnitCostIdr,
        valueDeltaIdr: alloc.allocatedCostIdr,
        notes: `Alokasi Landed Cost (${lc.allocationMethod}) dari ${lc.goodsReceiptNumber}: +${formatCurrency(alloc.allocatedUnitCostIdr, 'IDR')}/unit`,
      });
    }
  }

  events.sort((a, b) => a.sortDate.localeCompare(b.sortDate));

  const netMovedQty = events.reduce((s, e) => s + e.qtyDelta, 0);
  const openingQty = Math.max(0, Math.round((currentOnHand - netMovedQty) * 100) / 100);
  const openingValueIdr = Math.round(openingQty * baseUnitIdr * 100) / 100;

  let runningQty = openingQty;
  let runningValueIdr = openingValueIdr;
  const rows: StockCardRow[] = [];

  for (const ev of events) {
    runningQty = Math.round((runningQty + ev.qtyDelta) * 100) / 100;
    runningValueIdr = Math.max(0, Math.round((runningValueIdr + ev.valueDeltaIdr) * 100) / 100);
    rows.push({
      id: ev.id,
      date: ev.date,
      documentNumber: ev.documentNumber,
      eventType: ev.eventType,
      warehouseName: ev.warehouseName,
      batchNumber: ev.batchNumber,
      serialNumber: ev.serialNumber,
      expiryDate: ev.expiryDate,
      qtyIn: ev.qtyDelta > 0 ? ev.qtyDelta : 0,
      qtyOut: ev.qtyDelta < 0 ? Math.abs(ev.qtyDelta) : 0,
      runningQty,
      unitCostIdr: ev.unitCostIdr,
      valueDeltaIdr: ev.valueDeltaIdr,
      runningValueIdr,
      notes: ev.notes,
    });
  }

  const closingQty = runningQty;
  const closingValueIdr = runningValueIdr;
  const currentAvgUnitCostIdr =
    closingQty > 0
      ? Math.round((closingValueIdr / closingQty) * 100) / 100
      : (Number(product.movingAvgCostIdr) || baseUnitIdr);

  return {
    rows,
    openingQty,
    openingValueIdr,
    closingQty,
    closingValueIdr,
    currentAvgUnitCostIdr,
  };
}

export function buildAutoJournalPreviewForLandedCost(params: {
  landedCost: LandedCost;
  inventoryCapitalizedIdr?: number;
  cogsAdjustedIdr?: number;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { landedCost, chartOfAccounts, determination } = params;
  const totalIdr = Math.round(Math.max(0, landedCost.totalLandedCostIdr) * 100) / 100;
  if (totalIdr <= 0) return [];

  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const invPart =
    params.inventoryCapitalizedIdr !== undefined
      ? Math.min(totalIdr, Math.max(0, Math.round(params.inventoryCapitalizedIdr * 100) / 100))
      : totalIdr;
  const cogsPart = Math.max(0, Math.round((totalIdr - invPart) * 100) / 100);

  const creditAccount =
    landedCost.creditAccountType === 'CASH_BANK'
      ? pickCoaEntry(
          chartOfAccounts,
          determination?.defaultCashBankAccountId,
          ['1102', '1103', '1101'],
          'coa_1102',
          'Bank Mandiri Korporat'
        )
      : landedCost.creditAccountType === 'GRNI'
        ? gl.grni
        : gl.ap;

  const lines: JournalLine[] = [];
  if (invPart > 0) {
    lines.push({
      ...gl.inventory,
      debitIdr: invPart,
      creditIdr: 0,
      memo: `Kapitalisasi Landed Cost ${landedCost.landedCostNumber} ke Persediaan`,
    });
  }
  if (cogsPart > 0) {
    lines.push({
      ...gl.cogs,
      debitIdr: cogsPart,
      creditIdr: 0,
      memo: `Penyesuaian HPP porsi stok terjual (${landedCost.landedCostNumber})`,
    });
  }
  lines.push({
    ...creditAccount,
    debitIdr: 0,
    creditIdr: totalIdr,
    memo: `Biaya Landed Cost ${landedCost.vendorName || 'Forwarder / Bea Cukai'} (${landedCost.goodsReceiptNumber})`,
  });

  return lines;
}

// =========================================================================
// TAHAP 4: INTERNAL CONTROL, FIELD-LEVEL AUDIT TRAIL & APPROVAL WORKFLOW
// =========================================================================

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

export interface FormattedAuditDiffItem {
  field: string;
  oldValue: string;
  newValue: string;
}

export interface FormattedAuditTimelineEntry {
  id: string;
  action: string;
  module: string;
  tableName?: string;
  recordId?: string;
  actorEmail: string;
  actorRole: string;
  createdAt: string;
  summary: string;
  diffs: FormattedAuditDiffItem[];
}

function formatAuditScalar(val: unknown): string {
  if (val === null || val === undefined) return '∅ (Kosong)';
  if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
  if (typeof val === 'number') {
    return Number.isInteger(val) ? val.toLocaleString('id-ID') : String(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, 120) : '""';
  }
  if (Array.isArray(val)) return `[${val.length} item]`;
  try {
    return JSON.stringify(val).slice(0, 120);
  } catch {
    return String(val);
  }
}

export function computeChangedFieldsDiff(
  beforeObj: Record<string, unknown> | undefined | null,
  afterObj: Record<string, unknown> | undefined | null,
  keysToTrack?: string[]
): Record<string, AuditChangedFieldValue> {
  const result: Record<string, AuditChangedFieldValue> = {};
  if (!afterObj) return result;
  const ignored = new Set(['updatedAt', 'updated_at', 'createdAt', 'created_at', 'readBy']);
  const keys =
    keysToTrack && keysToTrack.length > 0
      ? keysToTrack
      : Array.from(new Set([...Object.keys(beforeObj || {}), ...Object.keys(afterObj)]));

  for (const key of keys) {
    if (ignored.has(key)) continue;
    const oldVal = beforeObj ? beforeObj[key] : null;
    const newVal = afterObj[key];
    if (JSON.stringify(oldVal ?? null) !== JSON.stringify(newVal ?? null)) {
      result[key] = {
        old_value: oldVal ?? null,
        new_value: newVal ?? null,
      };
    }
  }
  return result;
}

export function formatFieldLevelAuditEntries(
  auditLogs: AuditLog[],
  identifiers: Array<string | undefined | null>
): FormattedAuditTimelineEntry[] {
  const cleanIds = new Set(
    identifiers
      .map((s) => (s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (cleanIds.size === 0) return [];

  return auditLogs
    .filter((log) => {
      const candidates = [log.targetId, log.recordId, log.targetLabel]
        .map((c) => (c || '').trim().toLowerCase())
        .filter(Boolean);
      return candidates.some((c) => cleanIds.has(c));
    })
    .map((log) => {
      const diffs: FormattedAuditDiffItem[] = [];
      if (log.changedFields && typeof log.changedFields === 'object') {
        for (const [field, change] of Object.entries(log.changedFields)) {
          if (!change || typeof change !== 'object') continue;
          diffs.push({
            field,
            oldValue: formatAuditScalar(change.old_value),
            newValue: formatAuditScalar(change.new_value),
          });
        }
      }

      let summary = (log.details || '').trim();
      const diffIdx = summary.indexOf(' ||DIFF:');
      if (diffIdx !== -1) {
        const rawJson = summary.slice(diffIdx + ' ||DIFF:'.length).trim();
        summary = summary.slice(0, diffIdx).trim();
        if (diffs.length === 0) {
          try {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                if (item && typeof item.field === 'string') {
                  diffs.push({
                    field: item.field,
                    oldValue: String(item.before ?? '-'),
                    newValue: String(item.after ?? '-'),
                  });
                }
              }
            }
          } catch {
            // Keep plain summary
          }
        }
      }

      return {
        id: log.id,
        action: log.action,
        module: log.module,
        tableName: log.tableName,
        recordId: log.recordId,
        actorEmail: log.actorEmail || log.actorId || 'System',
        actorRole: log.actorRole || 'System',
        createdAt: log.createdAt,
        summary: summary || log.action,
        diffs,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function formatApprovalTriggerReasonLabel(reason: ApprovalTriggerReason): string {
  switch (reason) {
    case 'CREDIT_LIMIT_EXCEEDED':
      return 'Melebihi Credit Limit Pelanggan';
    case 'OVERDUE_RECEIVABLE':
      return 'Pelanggan Memiliki Piutang Jatuh Tempo';
    case 'DISCOUNT_LIMIT_EXCEEDED':
      return 'Diskon Item Melebihi Batas Role';
    case 'PO_AMOUNT_THRESHOLD':
      return 'Nilai PO Melebihi Batas Otoritas Manager';
    default:
      return String(reason);
  }
}

const PROTECTED_IMMUTABLE_STATUSES = new Set([
  'Posted',
  'Closed',
  'Partially Received',
  'Fully Received',
  'Partially Delivered',
  'Fully Delivered',
  'Invoiced',
  'Partially Paid',
  'Paid',
  'PAID',
  'PARTIAL',
  'Completed',
]);

export function canDeleteDocumentSafely(params: {
  docLabel: string;
  status?: string;
  isPosted?: boolean;
  paidAmount?: number;
  fulfilledQtyTotal?: number;
}): { allowed: boolean; reason?: string } {
  const { docLabel, status = '', isPosted = false, paidAmount = 0, fulfilledQtyTotal = 0 } = params;
  if (isPosted || PROTECTED_IMMUTABLE_STATUSES.has(status) || paidAmount > 0 || fulfilledQtyTotal > 0) {
    return {
      allowed: false,
      reason: `Dokumen ${docLabel} (status: ${status || 'Posted'}) dilindungi kontrol internal SAP dan tidak dapat dihapus permanen. Gunakan Reversal, Void Jurnal, Credit/Debit Memo, atau Retur Barang.`,
    };
  }
  return { allowed: true };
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
    const minSafetyStock = Math.max(0, Number(prod.minStock) || 0);
    const maxStock = Math.max(0, Number(prod.maxStock) || 0);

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
    } else if (projectedAvailableStock <= Math.max(2, Math.round(minSafetyStock * 0.2 * 100) / 100)) {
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


