import { canAccessModule } from './rbac';
import { getTotalProductStock, isServiceOrderItem } from './erpLogic';
import { MAX_TREND_PERCENT_CAP } from './executiveSummary';
import type {
  AccountingInvoice,
  AppModule,
  CompanySettings,
  Customer,
  ErpState,
  Product,
  PurchaseOrder,
  SalesOrder,
  Supplier,
  UserRole,
} from './types';

export type GlobalSearchEntityType =
  | 'purchase_order'
  | 'sales_order'
  | 'sales_quotation'
  | 'vendor_rfq'
  | 'invoice'
  | 'product'
  | 'supplier'
  | 'customer'
  | 'journal_entry';

export interface GlobalSearchResultItem {
  id: string;
  entityType: GlobalSearchEntityType;
  module: AppModule;
  title: string;
  subtitle: string;
  status?: string;
  badgeLabel: string;
}

function supplierSubtitleInfo(sup: Supplier): string {
  return sup.contactPerson || sup.phone || sup.email || '-';
}

export function buildGlobalSearchResults(
  state: ErpState,
  rawQuery: string,
  role?: UserRole,
  limit = 24
): GlobalSearchResultItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const results: GlobalSearchResultItem[] = [];
  const canSee = (mod: AppModule) => !role || canAccessModule(role, mod);

  if (canSee('purchasing')) {
    for (const po of state.purchaseOrders) {
      if (
        po.poNumber.toLowerCase().includes(q) ||
        (po.supplierName || '').toLowerCase().includes(q) ||
        (po.notes || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: po.id,
          entityType: 'purchase_order',
          module: 'purchasing',
          title: po.poNumber,
          subtitle: `${po.supplierName || 'Vendor'} · ${(po.createdAt || '').slice(0, 10)}`,
          status: po.status,
          badgeLabel: 'PO',
        });
      }
    }
    for (const rfq of state.vendorRfqs) {
      if (
        rfq.rfqNumber.toLowerCase().includes(q) ||
        rfq.title.toLowerCase().includes(q) ||
        (rfq.notes || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: rfq.id,
          entityType: 'vendor_rfq',
          module: 'purchasing',
          title: rfq.rfqNumber,
          subtitle: `${rfq.title} · Deadline ${rfq.deadlineDate}`,
          status: rfq.status,
          badgeLabel: 'RFQ',
        });
      }
    }
  }

  if (canSee('sales')) {
    for (const so of state.salesOrders) {
      if (
        so.soNumber.toLowerCase().includes(q) ||
        (so.customerName || '').toLowerCase().includes(q) ||
        (so.invoiceNumber || '').toLowerCase().includes(q) ||
        (so.notes || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: so.id,
          entityType: 'sales_order',
          module: 'sales',
          title: so.soNumber,
          subtitle: `${so.customerName || 'Customer'} · ${(so.createdAt || '').slice(0, 10)}`,
          status: so.status,
          badgeLabel: 'SO',
        });
      }
    }
    for (const qt of state.salesQuotations) {
      if (
        qt.quotationNumber.toLowerCase().includes(q) ||
        (qt.customerName || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: qt.id,
          entityType: 'sales_quotation',
          module: 'sales',
          title: qt.quotationNumber,
          subtitle: `${qt.customerName || 'Customer'} · Berlaku s/d ${qt.validUntil}`,
          status: qt.status,
          badgeLabel: 'QT',
        });
      }
    }
  }

  if (canSee('accounting')) {
    for (const inv of state.invoices) {
      if (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.counterpartyName || '').toLowerCase().includes(q) ||
        (inv.referenceOrderNumber || '').toLowerCase().includes(q) ||
        (inv.taxInvoiceNumber || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: inv.id,
          entityType: 'invoice',
          module: 'accounting',
          title: inv.invoiceNumber,
          subtitle: `${inv.ledgerType} · ${inv.counterpartyName || 'Partner'} · Due ${inv.dueDate}`,
          status: inv.status,
          badgeLabel: inv.ledgerType === 'AR' ? 'INV AR' : 'INV AP',
        });
      }
    }
    for (const je of state.journalEntries) {
      if (
        je.entryNumber.toLowerCase().includes(q) ||
        je.description.toLowerCase().includes(q) ||
        (je.referenceNumber || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: je.id,
          entityType: 'journal_entry',
          module: 'accounting',
          title: je.entryNumber,
          subtitle: `${je.entryDate} · ${je.description}`,
          status: je.status,
          badgeLabel: 'GL',
        });
      }
    }
  }

  if (canSee('master')) {
    for (const p of state.products) {
      if (
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: p.id,
          entityType: 'product',
          module: 'master',
          title: `${p.sku} — ${p.name}`,
          subtitle: `${p.categoryName || 'Produk'} · Satuan ${p.uomCode}`,
          status: p.active ? 'Aktif' : 'Nonaktif',
          badgeLabel: 'SKU',
        });
      }
    }
    for (const sup of state.suppliers) {
      if (
        sup.code.toLowerCase().includes(q) ||
        sup.name.toLowerCase().includes(q) ||
        (sup.npwp || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: sup.id,
          entityType: 'supplier',
          module: 'master',
          title: `${sup.code} — ${sup.name}`,
          subtitle: `${sup.vendorCategory || 'Supplier'} · ${supplierSubtitleInfo(sup)}`,
          status: sup.verificationStatus,
          badgeLabel: 'SUP',
        });
      }
    }
    for (const cust of state.customers) {
      if (
        cust.code.toLowerCase().includes(q) ||
        cust.name.toLowerCase().includes(q) ||
        (cust.npwp || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: cust.id,
          entityType: 'customer',
          module: 'master',
          title: `${cust.code} — ${cust.name}`,
          subtitle: `${cust.paymentScheme || 'TOP'} · ${cust.contactPerson || cust.phone || '-'}`,
          status: cust.verificationStatus,
          badgeLabel: 'CUST',
        });
      }
    }
  }

  return results.slice(0, limit);
}

// ============================================================================
// STOCK RESERVATION & AVAILABLE-TO-PROMISE (ATP)
// ============================================================================

export function computeStockReservationMap(
  salesOrders: SalesOrder[],
  products: Product[]
): Record<string, number> {
  const reserved: Record<string, number> = {};
  for (const so of salesOrders) {
    if (so.status !== 'Confirmed' && so.status !== 'Partially Delivered') continue;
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

export function computeWarehouseStockReservationMap(
  salesOrders: SalesOrder[],
  products: Product[],
  excludeSoId?: string
): Record<string, number> {
  const reserved: Record<string, number> = {};
  for (const so of salesOrders) {
    if (excludeSoId && so.id === excludeSoId) continue;
    if (so.status !== 'Confirmed' && so.status !== 'Partially Delivered') continue;
    if (!so.warehouseId) continue;
    for (const item of so.items) {
      if (!item.productId || isServiceOrderItem(item, products)) continue;
      const openQty = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
      if (openQty > 0) {
        const key = `${so.warehouseId}::${item.productId}`;
        reserved[key] = (reserved[key] || 0) + openQty;
      }
    }
  }
  return reserved;
}

export function getProductStockBreakdown(
  productId: string,
  state: Pick<ErpState, 'products' | 'salesOrders'>,
  warehouseId?: string,
  excludeSoId?: string
): { onHand: number; reserved: number; available: number } {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod || prod.isService) {
    return { onHand: 0, reserved: 0, available: 0 };
  }
  if (warehouseId) {
    const onHand = prod.warehouseStocks?.[warehouseId] ?? 0;
    const whMap = computeWarehouseStockReservationMap(state.salesOrders, state.products, excludeSoId);
    const reserved = whMap[`${warehouseId}::${productId}`] || 0;
    return {
      onHand,
      reserved,
      available: Math.max(0, onHand - reserved),
    };
  }
  const onHand = getTotalProductStock(prod);
  const reservedMap = computeStockReservationMap(state.salesOrders, state.products);
  const reserved = reservedMap[productId] || 0;
  return {
    onHand,
    reserved,
    available: Math.max(0, onHand - reserved),
  };
}

// ============================================================================
// PAGINATION & PERIOD FILTER HELPERS
// ============================================================================

export interface PaginationResult<T> {
  items: T[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize: number
): PaginationResult<T> {
  const safeSize = Math.max(1, Math.floor(pageSize || 25));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * safeSize;
  const endIndex = Math.min(totalItems, startIndex + safeSize);
  return {
    items: items.slice(startIndex, endIndex),
    totalItems,
    totalPages,
    currentPage,
    pageSize: safeSize,
    startIndex,
    endIndex,
  };
}

export type TablePeriodPreset = 'all' | 'month' | '30d' | '90d';

export function filterByPeriodPreset(
  isoDate: string | undefined,
  preset: TablePeriodPreset,
  now: Date = new Date()
): boolean {
  if (preset === 'all') return true;
  if (!isoDate) return false;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  if (preset === 'month') {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return d >= monthStart && d <= todayEnd;
  }
  const days = preset === '30d' ? 30 : 90;
  const cutoff = new Date(todayEnd);
  cutoff.setDate(cutoff.getDate() - days);
  return d >= cutoff && d <= todayEnd;
}

export function computeTrendDeltaPercent(
  current: number,
  previous: number
): { percent: number | null; direction: 'up' | 'down' | 'flat' } {
  if (!Number.isFinite(previous) || previous === 0 || !Number.isFinite(current)) {
    if (!Number.isFinite(current) || current === 0) {
      return { percent: null, direction: 'flat' };
    }
    return { percent: null, direction: current > 0 ? 'up' : 'down' };
  }
  const rawPct = Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
  const pct = Math.max(-MAX_TREND_PERCENT_CAP, Math.min(MAX_TREND_PERCENT_CAP, rawPct));
  if (pct > 0.4) return { percent: pct, direction: 'up' };
  if (pct < -0.4) return { percent: pct, direction: 'down' };
  return { percent: 0, direction: 'flat' };
}

// ============================================================================
// BANK STATEMENT CSV PARSER & AR/AP AUTO-MATCHING
// ============================================================================

export interface BankStatementRow {
  id: string;
  date: string;
  description: string;
  direction: 'CR' | 'DB';
  amount: number;
  referenceHint?: string;
}

export interface BankInvoiceMatch {
  bankRow: BankStatementRow;
  matchedInvoice: AccountingInvoice | null;
  matchConfidence: 'exact_ref' | 'exact_amount' | 'unmatched';
  suggestedLedgerType: 'AR' | 'AP';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseNumericCell(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.,-]/g, '');
  if (!cleaned) return 0;
  // Support 1.250.000,50 or 1,250,000.50 or plain 1250000
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized: string;
  if (lastComma > lastDot && lastComma >= cleaned.length - 3) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = cleaned.replace(/,/g, '');
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseBankStatementCsv(csvText: string): BankStatementRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());

  const idxDate = headers.findIndex((h) => h.includes('tgl') || h.includes('date') || h.includes('tanggal'));
  const idxDesc = headers.findIndex(
    (h) => h.includes('ket') || h.includes('desc') || h.includes('uraian') || h.includes('remark')
  );
  const idxType = headers.findIndex((h) => h === 'type' || h === 'db/cr' || h === 'cr/db' || h.includes('mutasi'));
  const idxAmount = headers.findIndex(
    (h) => h === 'amount' || h === 'nominal' || h === 'jumlah' || h === 'nilai'
  );
  const idxCredit = headers.findIndex((h) => h.includes('credit') || h.includes('kredit') || h === 'cr');
  const idxDebit = headers.findIndex((h) => h.includes('debit') || h.includes('debet') || h === 'db');

  const rows: BankStatementRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    const dateVal = (idxDate >= 0 ? cols[idxDate] : cols[0]) || new Date().toISOString().slice(0, 10);
    const descVal = (idxDesc >= 0 ? cols[idxDesc] : cols[1]) || '';

    let direction: 'CR' | 'DB' = 'CR';
    let amount = 0;

    if (idxCredit >= 0 || idxDebit >= 0) {
      const cr = idxCredit >= 0 ? parseNumericCell(cols[idxCredit]) : 0;
      const db = idxDebit >= 0 ? parseNumericCell(cols[idxDebit]) : 0;
      if (cr > 0) {
        direction = 'CR';
        amount = cr;
      } else if (db > 0) {
        direction = 'DB';
        amount = db;
      }
    }

    if (amount === 0 && idxAmount >= 0) {
      const rawAmt = parseNumericCell(cols[idxAmount]);
      amount = Math.abs(rawAmt);
      const typeCell = idxType >= 0 ? (cols[idxType] || '').toUpperCase() : '';
      if (typeCell.includes('DB') || typeCell.includes('DEBIT') || rawAmt < 0) {
        direction = 'DB';
      } else {
        direction = 'CR';
      }
    }

    if (amount <= 0) continue;

    const refMatch = descVal.match(/INV-[A-Z]+-\d{4}-\d+/i);
    rows.push({
      id: `bank-row-${i}`,
      date: dateVal,
      description: descVal,
      direction,
      amount: Math.round(amount * 100) / 100,
      referenceHint: refMatch ? refMatch[0].toUpperCase() : undefined,
    });
  }

  return rows;
}

export function matchBankTransactionsToInvoices(
  bankRows: BankStatementRow[],
  invoices: AccountingInvoice[]
): BankInvoiceMatch[] {
  const openInvoices = invoices.filter((inv) => inv.status !== 'PAID' && inv.balanceDue > 0);
  const usedIds = new Set<string>();

  return bankRows.map((bankRow) => {
    const suggestedLedgerType: 'AR' | 'AP' = bankRow.direction === 'CR' ? 'AR' : 'AP';
    const candidates = openInvoices.filter(
      (inv) => inv.ledgerType === suggestedLedgerType && !usedIds.has(inv.id)
    );

    // 1. Match by explicit invoice number in bank description
    if (bankRow.referenceHint) {
      const refInv = candidates.find(
        (inv) => inv.invoiceNumber.toUpperCase() === bankRow.referenceHint
      );
      if (refInv) {
        usedIds.add(refInv.id);
        return {
          bankRow,
          matchedInvoice: refInv,
          matchConfidence: 'exact_ref',
          suggestedLedgerType,
        };
      }
    }

    // 2. Match by exact balanceDue amount (within 1 IDR rounding tolerance)
    const exactAmtInv = candidates.find(
      (inv) => Math.abs(inv.balanceDue - bankRow.amount) <= 1
    );
    if (exactAmtInv) {
      usedIds.add(exactAmtInv.id);
      return {
        bankRow,
        matchedInvoice: exactAmtInv,
        matchConfidence: 'exact_amount',
        suggestedLedgerType,
      };
    }

    return {
      bankRow,
      matchedInvoice: null,
      matchConfidence: 'unmatched',
      suggestedLedgerType,
    };
  });
}

// ============================================================================
// E-FAKTUR / CORETAX CSV EXPORT & PPH 22 / PPH 23 SUMMARY
// ============================================================================

export function buildEfakturCsvExport(
  invoices: AccountingInvoice[],
  customers: Customer[],
  suppliers: Supplier[],
  settings: Pick<CompanySettings, 'companyName' | 'npwp' | 'taxRatePercent' | 'isPkp'>
): { headers: string[]; rows: (string | number)[][] } {
  const taxRate = settings.isPkp ? Number(settings.taxRatePercent ?? 11) : 0;
  const headers = [
    'Jenis_Faktur',
    'No_Invoice',
    'Nomor_Faktur_Pajak',
    'Tanggal_Faktur',
    'NPWP_Lawan_Transaksi',
    'Nama_Lawan_Transaksi',
    'Alamat_Lawan_Transaksi',
    'DPP_IDR',
    'PPN_IDR',
    'Total_Tagihan_IDR',
    'Status_Pembayaran',
  ];

  const rows: (string | number)[][] = invoices.map((inv) => {
    const rate = inv.currency === 'USD' ? inv.exchangeRate || 16250 : 1;
    const totalIdr = Math.round(inv.totalAmount * rate);
    const dppIdr = taxRate > 0 ? Math.round(totalIdr / (1 + taxRate / 100)) : totalIdr;
    const ppnIdr = Math.max(0, totalIdr - dppIdr);

    const partner =
      inv.ledgerType === 'AR'
        ? customers.find((c) => c.id === inv.counterpartyId)
        : suppliers.find((s) => s.id === inv.counterpartyId);

    return [
      inv.ledgerType === 'AR' ? 'FK_KELUARAN' : 'FM_MASUKAN',
      inv.invoiceNumber,
      inv.taxInvoiceNumber || '',
      inv.issueDate || inv.createdAt.slice(0, 10),
      partner?.npwp || '00.000.000.0-000.000',
      inv.counterpartyName || partner?.name || '-',
      partner?.address || '-',
      dppIdr,
      ppnIdr,
      totalIdr,
      inv.status,
    ];
  });

  return { headers, rows };
}

export interface PphSummary {
  servicePurchaseTotalIdr: number;
  serviceSalesTotalIdr: number;
  estimatedPph23PayableIdr: number;
  estimatedPph23CreditIdr: number;
}

export function computePph23Summary(
  purchaseOrders: PurchaseOrder[],
  salesOrders: SalesOrder[],
  products: Product[],
  defaultExchangeRate = 16250,
  pph23RatePercent = 2
): PphSummary {
  let servicePurchaseTotalIdr = 0;
  for (const po of purchaseOrders) {
    if (po.status === 'Cancelled' || po.status === 'Draft') continue;
    const fx = po.currency === 'USD' ? po.exchangeRate || defaultExchangeRate : 1;
    for (const item of po.items) {
      if (isServiceOrderItem(item, products)) {
        servicePurchaseTotalIdr += Number(item.lineTotal || item.qty * item.unitPrice) * fx;
      }
    }
  }

  let serviceSalesTotalIdr = 0;
  for (const so of salesOrders) {
    if (so.status === 'Draft') continue;
    const fx = so.currency === 'USD' ? defaultExchangeRate : 1;
    for (const item of so.items) {
      if (isServiceOrderItem(item, products)) {
        serviceSalesTotalIdr += Number(item.lineTotal || item.qty * item.unitPrice) * fx;
      }
    }
  }

  return {
    servicePurchaseTotalIdr: Math.round(servicePurchaseTotalIdr),
    serviceSalesTotalIdr: Math.round(serviceSalesTotalIdr),
    estimatedPph23PayableIdr: Math.round((servicePurchaseTotalIdr * pph23RatePercent) / 100),
    estimatedPph23CreditIdr: Math.round((serviceSalesTotalIdr * pph23RatePercent) / 100),
  };
}

// ============================================================================
// AUDIT LOG BEFORE vs AFTER DIFFS
// ============================================================================

export interface AuditDiffEntry {
  field: string;
  before: string;
  after: string;
}

const AUDIT_DIFF_MARKER = ' ||DIFF:';

export function computeAuditDiffEntries(
  beforeObj: Record<string, unknown> | undefined | null,
  afterObj: Record<string, unknown> | undefined | null,
  fieldLabels: Record<string, string>
): AuditDiffEntry[] {
  if (!beforeObj || !afterObj) return [];
  const diffs: AuditDiffEntry[] = [];
  for (const [key, label] of Object.entries(fieldLabels)) {
    const rawBefore = beforeObj[key];
    const rawAfter = afterObj[key];
    const normBefore = rawBefore === undefined || rawBefore === null ? '-' : String(rawBefore);
    const normAfter = rawAfter === undefined || rawAfter === null ? '-' : String(rawAfter);
    if (normBefore !== normAfter) {
      diffs.push({
        field: label,
        before: normBefore.slice(0, 80),
        after: normAfter.slice(0, 80),
      });
    }
  }
  return diffs;
}

export function formatAuditDiffDetails(summary: string, diffs: AuditDiffEntry[]): string {
  if (!diffs || diffs.length === 0) return summary;
  return `${summary}${AUDIT_DIFF_MARKER}${JSON.stringify(diffs)}`;
}

export function parseAuditDiffDetails(details?: string): {
  summary: string;
  diffs: AuditDiffEntry[];
} {
  if (!details) return { summary: '-', diffs: [] };
  const idx = details.indexOf(AUDIT_DIFF_MARKER);
  if (idx === -1) return { summary: details, diffs: [] };
  const summary = details.slice(0, idx).trim();
  const rawJson = details.slice(idx + AUDIT_DIFF_MARKER.length).trim();
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed)) {
      return {
        summary,
        diffs: parsed.filter(
          (d): d is AuditDiffEntry =>
            d && typeof d.field === 'string' && typeof d.before === 'string' && typeof d.after === 'string'
        ),
      };
    }
  } catch {
    // Fallback cleanly to plain summary text
  }
  return { summary: details, diffs: [] };
}

// ============================================================================
// MASTER DATA BULK CSV IMPORTER
// ============================================================================

export interface ProductImportRow {
  sku: string;
  name: string;
  categoryName: string;
  uomCode: string;
  buyPrice: number;
  sellPrice: number;
  minStock: number;
  isService: boolean;
  stockPolicy?: 'STOCKED' | 'NON_STOCK';
  leadTimeDays?: number;
}

export interface SupplierImportRow {
  code: string;
  name: string;
  vendorCategory: string;
  npwp: string;
  contactPerson: string;
  phone: string;
  email: string;
  paymentScheme: 'CBD' | 'COD' | 'TOP';
  paymentTermDays: number;
}

export function parseMasterImportCsv(
  csvText: string,
  kind: 'products' | 'suppliers'
): {
  products: ProductImportRow[];
  suppliers: SupplierImportRow[];
  errors: string[];
} {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return {
      products: [],
      suppliers: [],
      errors: ['File CSV minimal harus memiliki 1 baris header dan 1 baris data.'],
    };
  }

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const errors: string[] = [];

  if (kind === 'products') {
    const products: ProductImportRow[] = [];
    const idxSku = headers.findIndex((h) => h.includes('sku') || h.includes('kode'));
    const idxName = headers.findIndex((h) => h.includes('name') || h.includes('nama'));
    const idxCat = headers.findIndex((h) => h.includes('cat') || h.includes('kategori'));
    const idxUom = headers.findIndex((h) => h.includes('uom') || h.includes('satuan'));
    const idxBuy = headers.findIndex((h) => h.includes('buy') || h.includes('beli'));
    const idxSell = headers.findIndex((h) => h.includes('sell') || h.includes('jual'));
    const idxMin = headers.findIndex((h) => h.includes('min') || h.includes('stok'));
    const idxSvc = headers.findIndex((h) => h.includes('service') || h.includes('jasa'));
    const idxPolicy = headers.findIndex(
      (h) => h.includes('policy') || h.includes('kebijakan') || h.includes('indent')
    );
    const idxLeadTime = headers.findIndex((h) => h.includes('lead') || h.includes('lt'));

    for (let i = 1; i < lines.length; i += 1) {
      const cols = splitCsvLine(lines[i], delimiter);
      const sku = (idxSku >= 0 ? cols[idxSku] : cols[0] || '').trim().toUpperCase();
      const name = (idxName >= 0 ? cols[idxName] : cols[1] || '').trim();
      if (!sku || !name) {
        errors.push(`Baris ${i + 1}: SKU dan Nama Produk wajib diisi.`);
        continue;
      }
      const isService = ['true', '1', 'ya', 'yes', 'jasa'].includes(
        ((idxSvc >= 0 ? cols[idxSvc] : '') || '').toLowerCase()
      );
      const policyRaw = ((idxPolicy >= 0 ? cols[idxPolicy] : '') || '').toLowerCase();
      const isNonStockPolicy =
        isService ||
        ['non_stock', 'non-stock', 'nonstok', 'indent', 'tidak', 'no', 'by order', 'by_order'].some(
          (tok) => policyRaw.includes(tok)
        );
      const parsedLead = idxLeadTime >= 0 ? parseNumericCell(cols[idxLeadTime]) : NaN;
      products.push({
        sku,
        name,
        categoryName: (idxCat >= 0 ? cols[idxCat] : '')?.trim() || 'Umum',
        uomCode: (idxUom >= 0 ? cols[idxUom] : '')?.trim().toUpperCase() || 'PCS',
        buyPrice: Math.max(0, parseNumericCell(idxBuy >= 0 ? cols[idxBuy] : '0')),
        sellPrice: Math.max(0, parseNumericCell(idxSell >= 0 ? cols[idxSell] : '0')),
        minStock: isNonStockPolicy
          ? 0
          : Math.max(0, parseNumericCell(idxMin >= 0 ? cols[idxMin] : '0')),
        isService,
        stockPolicy: isNonStockPolicy ? 'NON_STOCK' : 'STOCKED',
        ...(Number.isFinite(parsedLead) && idxLeadTime >= 0
          ? { leadTimeDays: Math.max(0, Math.round(parsedLead)) }
          : {}),
      });
    }
    return { products, suppliers: [], errors };
  }

  const suppliers: SupplierImportRow[] = [];
  const idxCode = headers.findIndex((h) => h.includes('code') || h.includes('kode'));
  const idxName = headers.findIndex((h) => h.includes('name') || h.includes('nama'));
  const idxCat = headers.findIndex((h) => h.includes('cat') || h.includes('kategori'));
  const idxNpwp = headers.findIndex((h) => h.includes('npwp'));
  const idxPic = headers.findIndex((h) => h.includes('pic') || h.includes('contact') || h.includes('kontak'));
  const idxPhone = headers.findIndex((h) => h.includes('phone') || h.includes('hp') || h.includes('telp'));
  const idxEmail = headers.findIndex((h) => h.includes('email'));
  const idxTerm = headers.findIndex((h) => h.includes('term') || h.includes('hari'));
  const idxScheme = headers.findIndex((h) => h.includes('scheme') || h.includes('skema'));

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    const code = (idxCode >= 0 ? cols[idxCode] : cols[0] || '').trim().toUpperCase();
    const name = (idxName >= 0 ? cols[idxName] : cols[1] || '').trim();
    if (!code || !name) {
      errors.push(`Baris ${i + 1}: Kode Supplier dan Nama wajib diisi.`);
      continue;
    }
    const rawScheme = ((idxScheme >= 0 ? cols[idxScheme] : '') || 'TOP').trim().toUpperCase();
    const paymentScheme: 'CBD' | 'COD' | 'TOP' =
      rawScheme === 'CBD' ? 'CBD' : rawScheme === 'COD' ? 'COD' : 'TOP';
    suppliers.push({
      code,
      name,
      vendorCategory: (idxCat >= 0 ? cols[idxCat] : '')?.trim() || 'Safety/MRO',
      npwp: (idxNpwp >= 0 ? cols[idxNpwp] : '')?.trim() || '',
      contactPerson: (idxPic >= 0 ? cols[idxPic] : '')?.trim() || '',
      phone: (idxPhone >= 0 ? cols[idxPhone] : '')?.trim() || '',
      email: (idxEmail >= 0 ? cols[idxEmail] : '')?.trim() || '',
      paymentScheme,
      paymentTermDays: Math.max(0, Math.round(parseNumericCell(idxTerm >= 0 ? cols[idxTerm] : '30'))),
    });
  }
  return { products: [], suppliers, errors };
}

export interface PoInvoiceSummary {
  poTotalAmount: number;
  invoicedTotalAmount: number;
  remainingAmount: number;
  linkedInvoices: AccountingInvoice[];
  isFullyInvoiced: boolean;
}

export function computePoInvoicedSummary(
  po: Pick<PurchaseOrder, 'id' | 'poNumber' | 'totalAmount' | 'currency' | 'exchangeRate'>,
  invoices: AccountingInvoice[],
  defaultExchangeRate = 16250
): PoInvoiceSummary {
  const poFx = po.currency === 'USD' ? po.exchangeRate || defaultExchangeRate : 1;
  const linkedInvoices = invoices.filter(
    (inv) =>
      inv.ledgerType === 'AP' &&
      (inv.referenceOrderId === po.id || inv.referenceOrderNumber === po.poNumber)
  );

  let invoicedTotalInPoCurr = 0;
  for (const inv of linkedInvoices) {
    if (inv.currency === po.currency) {
      invoicedTotalInPoCurr += Number(inv.totalAmount || 0);
    } else {
      const invFx = inv.currency === 'USD' ? inv.exchangeRate || defaultExchangeRate : 1;
      const invIdr = Number(inv.totalAmount || 0) * invFx;
      invoicedTotalInPoCurr += po.currency === 'USD' ? invIdr / poFx : invIdr;
    }
  }

  const poTotalAmount = Math.round(Number(po.totalAmount || 0) * 100) / 100;
  const invoicedTotalAmount = Math.round(invoicedTotalInPoCurr * 100) / 100;
  const remainingAmount = Math.max(0, Math.round((poTotalAmount - invoicedTotalAmount) * 100) / 100);

  return {
    poTotalAmount,
    invoicedTotalAmount,
    remainingAmount,
    linkedInvoices,
    isFullyInvoiced: remainingAmount <= 0.01,
  };
}

