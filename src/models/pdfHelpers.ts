import type {
  BalanceSheetSummary,
  IncomeStatementSummary,
} from '../features/accounting/utils/accountingCalculations';
import { formatCurrency } from './erpShared';
import type {
  InventoryBatch,
  OrderItem,
  Product,
  StockMovement,
} from './types';

export const DEFAULT_COMPANY_LOGO_PATH = '/assets/aistudio/image_21c89ab0.png';

export type PdfHeaderStyle = 'clean' | 'classic';

export interface DocumentWatermark {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}

export type PrintTableRowKind = 'item' | 'section' | 'subtotal' | 'grand';

export function resolveCompanyLogoSrc(logoUrl?: string): string {
  const clean = (logoUrl || '').trim();
  if (!clean || clean.startsWith('/src/assets/')) {
    return DEFAULT_COMPANY_LOGO_PATH;
  }
  return clean;
}

export function sanitizePdfFilename(raw: string, fallback: string = 'Dokumen-DomestiqHub'): string {
  const base = (raw || '')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/-{2,}/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/^[-_.]+|[-_.]+$/g, '');
  const finalBase = base || fallback;
  return `${finalBase}.pdf`;
}

export function resolveDocumentWatermark(
  docType: string,
  status?: string
): DocumentWatermark | null {
  const raw = (status || '').trim().toUpperCase();
  if (!raw) return null;

  if (raw === 'DRAFT') {
    return { label: 'DRAFT', tone: 'neutral' };
  }
  if (raw === 'CANCELLED' || raw === 'VOID' || raw === 'BLACKLISTED') {
    return {
      label: raw === 'VOID' ? 'VOID / BATAL' : raw === 'BLACKLISTED' ? 'NON-AKTIF' : 'DIBATALKAN',
      tone: 'danger',
    };
  }
  if (raw === 'REJECTED') {
    return { label: 'DITOLAK', tone: 'danger' };
  }
  if (raw === 'EXPIRED') {
    return { label: 'KADALUARSA', tone: 'warning' };
  }
  if (raw === 'PAID' || docType === 'KWITANSI') {
    return { label: 'LUNAS', tone: 'success' };
  }
  if (raw === 'OVERDUE') {
    return { label: 'JATUH TEMPO', tone: 'danger' };
  }
  return null;
}

export function sanitizePdfTextForBuiltinFont(text: string): string {
  if (!text) return '';
  return text
    .replace(/±/g, '+/-')
    .replace(/°/g, ' deg')
    .replace(/µ/g, 'u')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/×/g, 'x')
    .replace(/Ω/g, 'Ohm')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≈/g, '~')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '-')
    .replace(/[✓✔]/g, 'OK')
    .replace(/→/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

export function computeShipmentWeightSummary(
  items: Pick<OrderItem, 'productId' | 'qty' | 'fulfilledQty'>[],
  products: Pick<Product, 'id' | 'unitWeightKg'>[] = [],
  movement?: Pick<StockMovement, 'productId' | 'quantityDelta'>
): { totalKg: number; hasWeights: boolean } {
  const weightMap = new Map<string, number>();
  for (const p of products) {
    const w = Number(p.unitWeightKg);
    if (Number.isFinite(w) && w > 0) {
      weightMap.set(p.id, w);
    }
  }
  if (weightMap.size === 0) {
    return { totalKg: 0, hasWeights: false };
  }

  if (movement) {
    const w = weightMap.get(movement.productId) || 0;
    const totalKg = Math.round(Math.abs(movement.quantityDelta || 0) * w * 100) / 100;
    return { totalKg, hasWeights: w > 0 };
  }

  let totalKg = 0;
  let hasWeights = false;
  for (const item of items) {
    const w = weightMap.get(item.productId) || 0;
    if (w > 0) {
      hasWeights = true;
      const shippedQty = item.fulfilledQty > 0 ? item.fulfilledQty : item.qty;
      totalKg += shippedQty * w;
    }
  }
  return { totalKg: Math.round(totalKg * 100) / 100, hasWeights };
}

export function resolveLineBatchSummary(
  productId: string,
  warehouseId: string,
  batches: InventoryBatch[] = [],
  movement?: StockMovement
): string {
  if (movement && movement.productId === productId) {
    const parts = [
      movement.batchNumber ? `Batch: ${movement.batchNumber}` : '',
      movement.serialNumber ? `SN: ${movement.serialNumber}` : '',
      movement.expiryDate ? `Exp: ${movement.expiryDate.slice(0, 10)}` : '',
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(' | ');
  }

  const matched = batches.filter(
    (b) =>
      b.productId === productId &&
      (!warehouseId || b.warehouseId === warehouseId) &&
      b.status === 'Active' &&
      b.qty > 0
  );
  if (matched.length === 0) return '-';
  return matched
    .slice(0, 2)
    .map((b) => {
      const segs = [b.batchNumber];
      if (b.serialNumber) segs.push(`SN:${b.serialNumber}`);
      if (b.expiryDate) segs.push(`Exp:${b.expiryDate.slice(0, 10)}`);
      return segs.filter(Boolean).join(' ');
    })
    .join(', ');
}

export function formatOrderItemNameWithDiscount(item: Pick<OrderItem, 'productName' | 'discountPercent' | 'listPrice'>): string {
  const disc = Number(item.discountPercent) || 0;
  if (disc > 0) {
    return `${item.productName} (Disc ${disc}%)`;
  }
  return item.productName;
}

export function formatPercentShare(amount: number, totalBase: number): string {
  if (!totalBase || Math.abs(totalBase) < 0.0001) return '0.0%';
  return `${((amount / totalBase) * 100).toFixed(1)}%`;
}

export interface StyledStatementRowsResult {
  rows: string[][];
  rowKinds: PrintTableRowKind[];
}

export function buildIncomeStatementReportRows(
  summary: IncomeStatementSummary
): StyledStatementRowsResult {
  const revBase = summary.totalRevenueIdr;
  const rows: string[][] = [];
  const rowKinds: PrintTableRowKind[] = [];

  const push = (row: string[], kind: PrintTableRowKind) => {
    rows.push(row);
    rowKinds.push(kind);
  };

  push(['PENDAPATAN USAHA', '', '', ''], 'section');
  if (summary.revenues.length === 0) {
    push(['-', 'Belum ada pendapatan tercatat pada periode ini', formatCurrency(0, 'IDR'), '0.0%'], 'item');
  } else {
    for (const r of summary.revenues) {
      push([r.code, r.name, formatCurrency(r.amountIdr, 'IDR'), formatPercentShare(r.amountIdr, revBase)], 'item');
    }
  }
  push(['', 'Total Pendapatan Usaha', formatCurrency(summary.totalRevenueIdr, 'IDR'), formatPercentShare(summary.totalRevenueIdr, revBase)], 'subtotal');

  push(['HARGA POKOK PENJUALAN (HPP)', '', '', ''], 'section');
  if (summary.cogs.length === 0) {
    push(['-', 'Belum ada HPP tercatat pada periode ini', formatCurrency(0, 'IDR'), '0.0%'], 'item');
  } else {
    for (const r of summary.cogs) {
      push([r.code, r.name, formatCurrency(r.amountIdr, 'IDR'), formatPercentShare(r.amountIdr, revBase)], 'item');
    }
  }
  push(['', 'Laba Kotor (Gross Profit)', formatCurrency(summary.grossProfitIdr, 'IDR'), formatPercentShare(summary.grossProfitIdr, revBase)], 'subtotal');

  push(['BEBAN OPERASIONAL', '', '', ''], 'section');
  if (summary.expenses.length === 0) {
    push(['-', 'Belum ada beban operasional pada periode ini', formatCurrency(0, 'IDR'), '0.0%'], 'item');
  } else {
    for (const r of summary.expenses) {
      push([r.code, r.name, formatCurrency(r.amountIdr, 'IDR'), formatPercentShare(r.amountIdr, revBase)], 'item');
    }
  }
  push(['', 'Total Beban Operasional', formatCurrency(summary.totalExpensesIdr, 'IDR'), formatPercentShare(summary.totalExpensesIdr, revBase)], 'subtotal');

  push(['', 'LABA BERSIH PERIODE BERJALAN', formatCurrency(summary.netIncomeIdr, 'IDR'), formatPercentShare(summary.netIncomeIdr, revBase)], 'grand');

  return { rows, rowKinds };
}

export function buildBalanceSheetReportRows(
  bs: BalanceSheetSummary
): StyledStatementRowsResult {
  const rows: string[][] = [];
  const rowKinds: PrintTableRowKind[] = [];

  const push = (row: string[], kind: PrintTableRowKind) => {
    rows.push(row);
    rowKinds.push(kind);
  };

  push(['ASET (ASSETS)', '', '', ''], 'section');
  for (const a of bs.assets) {
    push([a.code, `  ${a.name}`, 'Aset', formatCurrency(a.amountIdr, 'IDR')], 'item');
  }
  push(['', 'TOTAL ASET', '', formatCurrency(bs.totalAssetsIdr, 'IDR')], 'subtotal');

  push(['KEWAJIBAN (LIABILITIES)', '', '', ''], 'section');
  for (const l of bs.liabilities) {
    push([l.code, `  ${l.name}`, 'Kewajiban', formatCurrency(l.amountIdr, 'IDR')], 'item');
  }
  push(['', 'Total Kewajiban', '', formatCurrency(bs.totalLiabilitiesIdr, 'IDR')], 'subtotal');

  push(['EKUITAS (EQUITY)', '', '', ''], 'section');
  for (const e of bs.equities) {
    push([e.code, `  ${e.name}`, 'Ekuitas', formatCurrency(e.amountIdr, 'IDR')], 'item');
  }
  push(['3999', '  Laba / Rugi Periode Berjalan', 'Ekuitas', formatCurrency(bs.currentPeriodEarningsIdr, 'IDR')], 'item');
  push(['', 'Total Ekuitas', '', formatCurrency(bs.totalEquityIdr, 'IDR')], 'subtotal');

  push(
    ['', 'TOTAL KEWAJIBAN & EKUITAS', '', formatCurrency(bs.totalLiabilitiesIdr + bs.totalEquityIdr, 'IDR')],
    'grand'
  );

  return { rows, rowKinds };
}
