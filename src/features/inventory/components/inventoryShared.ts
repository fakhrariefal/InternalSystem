import type { InventoryBatchStatus } from '../../../models/types';

export function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export interface InventoryConfirmDeletePayload {
  title: string;
  description: string;
  detail: string;
  onConfirm: () => Promise<unknown>;
}

export interface BatchModalState {
  open: boolean;
  isNew: boolean;
  id?: string;
  productId: string;
  warehouseId: string;
  batchNumber: string;
  serialNumber: string;
  qty: string;
  warrantyUntil: string;
  expiryDate: string;
  status: InventoryBatchStatus;
  notes: string;
}
