import type {
  CompanySettings,
  CurrencyCode,
  OrderItem,
  PartnerVerificationStatus,
  Product,
  SapThreeWayMatchStatus,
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

export const UNVERIFIED_PARTNER_MAX_TX_IDR = 10_000_000;

export function getPartnerVerificationStatus(partner?: {
  verificationStatus?: PartnerVerificationStatus;
}): PartnerVerificationStatus {
  if (!partner || !partner.verificationStatus) return 'Verified';
  return partner.verificationStatus;
}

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

export function isServiceOrderItem(
  item: { isService?: boolean; productId?: string },
  products: Product[]
): boolean {
  if (item.isService) return true;
  if (!item.productId) return false;
  return Boolean(products.find((p) => p.id === item.productId)?.isService);
}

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
