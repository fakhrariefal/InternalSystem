import type { GoodsReturn, QuotationStatus, SoStatus } from '../../../models/types';

export type DraftOrderRow = {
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

export interface SalesConfirmItemDeletePayload {
  title: string;
  description: string;
  detail: string;
  onConfirm: () => Promise<void>;
}

export function getSoTone(
  status: SoStatus
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'Confirmed':
    case 'Partially Delivered':
      return 'info';
    case 'Fully Delivered':
    case 'Invoiced':
    case 'Closed':
      return 'success';
    case 'Cancelled':
      return 'danger';
    case 'Draft':
    case 'Open':
    default:
      return 'neutral';
  }
}

export function getQuotationTone(
  status: QuotationStatus
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'Converted' || status === 'Accepted') return 'success';
  if (status === 'Rejected' || status === 'Expired') return 'danger';
  if (status === 'Sent') return 'info';
  return 'neutral';
}

export function getSalesReturnTone(
  status: GoodsReturn['status']
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'Completed') return 'success';
  if (status === 'Cancelled') return 'danger';
  return 'warning';
}

export function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}
