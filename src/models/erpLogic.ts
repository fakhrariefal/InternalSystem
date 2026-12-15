import {
  BLUEPRINT_CONSTRAINTS,
  type AccountingInvoice,
  type AppModule,
  type ApprovalTriggerReason,
  type AuditChangedFieldValue,
  type AuditLog,
  type CurrencyCode,
  type Customer,
  type DeliveryOrder,
  type DocumentReturn,
  type GoodsReceipt,
  type InventoryBatch,
  type Product,
  type PurchaseOrder,
  type SalesOrder,
  type SapDocumentStatus,
  type Supplier,
} from './types';
import {
  convertToIdr,
  formatCurrency,
  isServiceOrderItem,
  type SapValidationResult,
} from './erpShared';
import { computeBatchAlerts, getTotalProductStock, isLowStockProduct } from '../features/inventory/utils/inventoryCalculations';

// Re-export shared primitives & domain calculation engines so existing imports from erpLogic keep working seamlessly
export * from './erpShared';
export * from '../features/accounting/utils/accountingCalculations';
export * from '../features/inventory/utils/inventoryCalculations';
export * from '../features/sales/utils/salesCalculations';
export * from '../features/purchasing/utils/purchasingCalculations';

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
