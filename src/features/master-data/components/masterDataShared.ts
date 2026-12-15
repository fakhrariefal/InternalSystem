import type {
  BuyerPaymentScheme,
  PartnerVerificationStatus,
  SupplierPaymentScheme,
  TaxPkpStatus,
} from '../../../models/types';

export const TAX_PKP_OPTIONS: TaxPkpStatus[] = ['PKP', 'Non-PKP'];
export const SUPPLIER_PAYMENT_SCHEMES: SupplierPaymentScheme[] = ['CBD', 'COD', 'TOP'];
export const BUYER_PAYMENT_SCHEMES: BuyerPaymentScheme[] = ['CBD', 'TOP 14 Hari', 'TOP 30 Hari'];

export function getVerificationTone(
  status: PartnerVerificationStatus
): 'warning' | 'success' | 'danger' {
  switch (status) {
    case 'Verified':
      return 'success';
    case 'Blacklisted':
      return 'danger';
    default:
      return 'warning';
  }
}

export function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export interface ConfirmDeletePayload {
  title: string;
  description: string;
  detail: string;
  onConfirm: () => Promise<void>;
}

export interface PaginationSummary {
  totalItems: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
}

export interface MasterBulkSelection {
  selectedIds: Set<string>;
  selectedCount: number;
  isSelected: (id: string) => boolean;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
  toggleOne: (id: string) => void;
  toggleAllVisible: () => void;
  clearSelection: () => void;
}
