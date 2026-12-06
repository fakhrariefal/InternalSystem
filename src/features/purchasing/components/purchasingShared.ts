import type { ThreeWayMatchStatus } from '../../../models/erpLogic';
import type { GoodsReturn, PoStatus } from '../../../models/types';

export type DraftPoRow = {
  productId: string;
  qty: number;
  unitPrice: number;
  isService?: boolean;
  isManualService?: boolean;
  productName?: string;
  sku?: string;
  uomCode?: string;
};

export interface PurchaseConfirmItemDeletePayload {
  title: string;
  description: string;
  detail: string;
  onConfirm: () => Promise<void>;
}

export function getPoStatusTone(
  status: PoStatus
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'Approved by Manager':
    case 'Ordered':
      return 'info';
    case 'Partially Received':
    case 'Submitted':
      return 'warning';
    case 'Fully Received':
    case 'Closed':
      return 'success';
    case 'Cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getMatchTone(
  status: ThreeWayMatchStatus
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'MATCHED':
      return 'success';
    case 'PARTIAL_GR':
      return 'info';
    case 'VARIANCE':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getReturnTone(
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

export function qPrice(
  unitPrices: Record<string, number>,
  productId: string,
  fallback: number
): number {
  return unitPrices[productId] !== undefined ? Number(unitPrices[productId]) : fallback;
}
