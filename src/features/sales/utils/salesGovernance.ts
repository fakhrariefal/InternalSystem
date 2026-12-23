import type { SalesQuotaConfig } from '../../../models/enterpriseProTypes';
import type { AccountingInvoice, Customer, SalesOrder, UserRole } from '../../../models/types';

export interface CreditLockEvaluation {
  customerId: string;
  customerName: string;
  creditLimitIdr: number;
  openArIdr: number;
  overdueArIdr: number;
  newOrderIdr: number;
  projectedExposureIdr: number;
  utilizationPct: number;
  exceedsLimit: boolean;
  hasOverdueLock: boolean;
  blocked: boolean;
  reasons: string[];
}

export function evaluateCustomerCreditLock(params: {
  customer: Customer;
  invoices: AccountingInvoice[];
  newOrderValueIdr: number;
  exchangeRateUsdIdr: number;
  asOfDate?: string;
}): CreditLockEvaluation {
  const { customer, invoices, newOrderValueIdr, exchangeRateUsdIdr } = params;
  const today = (params.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);

  let openArIdr = 0;
  let overdueArIdr = 0;
  for (const inv of invoices) {
    if (inv.ledgerType !== 'AR' || inv.counterpartyId !== customer.id) continue;
    if (inv.status === 'PAID' || inv.balanceDue <= 0) continue;
    const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
    const balIdr = Math.round(inv.balanceDue * fx);
    openArIdr += balIdr;
    if (inv.dueDate && inv.dueDate < today) {
      overdueArIdr += balIdr;
    }
  }

  const creditLimitIdr = Math.max(0, Number(customer.creditLimit) || 0);
  const newOrderIdr = Math.max(0, Math.round(Number(newOrderValueIdr) || 0));
  const projectedExposureIdr = openArIdr + newOrderIdr;
  const exceedsLimit = creditLimitIdr > 0 && projectedExposureIdr > creditLimitIdr;
  const hasOverdueLock = overdueArIdr > 0;
  const utilizationPct =
    creditLimitIdr > 0 ? Number(((projectedExposureIdr / creditLimitIdr) * 100).toFixed(1)) : 0;

  const reasons: string[] = [];
  if (hasOverdueLock) {
    reasons.push(`Terdapat faktur jatuh tempo sebesar Rp ${overdueArIdr.toLocaleString('id-ID')}.`);
  }
  if (exceedsLimit) {
    reasons.push(
      `Eksposur Rp ${projectedExposureIdr.toLocaleString('id-ID')} melampaui plafon Rp ${creditLimitIdr.toLocaleString('id-ID')}.`
    );
  }

  return {
    customerId: customer.id,
    customerName: customer.name,
    creditLimitIdr,
    openArIdr,
    overdueArIdr,
    newOrderIdr,
    projectedExposureIdr,
    utilizationPct,
    exceedsLimit,
    hasOverdueLock,
    blocked: exceedsLimit || hasOverdueLock,
    reasons,
  };
}

export interface DiscountMatrixCheck {
  role: string;
  discountPct: number;
  maxAllowedPct: number;
  requiresApproval: boolean;
  approverRole: 'None' | 'Sales Manager' | 'Direktur';
}

export function evaluateDiscountApprovalMatrix(
  role: UserRole | string | undefined,
  discountPct: number
): DiscountMatrixCheck {
  const cleanPct = Math.max(0, Number(discountPct) || 0);
  const isDirector = role === 'Direktur';
  const isManager = role === 'Manager' || role === 'Admin';
  const maxAllowedPct = isDirector ? 100 : isManager ? 10 : 5;

  if (isDirector || cleanPct <= maxAllowedPct) {
    return {
      role: String(role || 'Sales'),
      discountPct: cleanPct,
      maxAllowedPct,
      requiresApproval: false,
      approverRole: 'None',
    };
  }

  return {
    role: String(role || 'Sales'),
    discountPct: cleanPct,
    maxAllowedPct,
    requiresApproval: true,
    approverRole: cleanPct > 10 ? 'Direktur' : 'Sales Manager',
  };
}

export interface SalesCommissionRow {
  quotaId: string;
  userId: string;
  userName: string;
  periodKey: string;
  targetRevenueIdr: number;
  paidRevenueIdr: number;
  achievementPct: number;
  commissionRatePercent: number;
  commissionEarnedIdr: number;
  paidInvoicesCount: number;
}

/**
 * Computes paid-basis sales commissions: only counts PAID AR invoices tied to the user's SOs.
 */
export function computePaidBasisSalesCommissions(params: {
  quotas: SalesQuotaConfig[];
  salesOrders: SalesOrder[];
  invoices: AccountingInvoice[];
  exchangeRateUsdIdr: number;
}): SalesCommissionRow[] {
  const { quotas, salesOrders, invoices, exchangeRateUsdIdr } = params;
  const soOwnerById = new Map<string, string>();
  for (const so of salesOrders) {
    if (so.createdBy) soOwnerById.set(so.id, so.createdBy);
  }

  return quotas.map((q) => {
    let paidRevenueIdr = 0;
    let paidInvoicesCount = 0;

    for (const inv of invoices) {
      if (inv.ledgerType !== 'AR' || inv.status !== 'PAID') continue;
      const issuePeriod = (inv.issueDate || '').slice(0, 7);
      if (q.periodKey && issuePeriod && issuePeriod !== q.periodKey) continue;
      const ownerUid = inv.referenceOrderId ? soOwnerById.get(inv.referenceOrderId) : undefined;
      if (ownerUid !== q.userId && inv.createdBy !== q.userId) continue;
      const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
      paidRevenueIdr += Math.round(inv.totalAmount * fx);
      paidInvoicesCount += 1;
    }

    const achievementPct =
      q.targetRevenueIdr > 0
        ? Number(((paidRevenueIdr / q.targetRevenueIdr) * 100).toFixed(1))
        : 0;
    const commissionEarnedIdr = Math.round((paidRevenueIdr * q.commissionRatePercent) / 100);

    return {
      quotaId: q.id,
      userId: q.userId,
      userName: q.userName,
      periodKey: q.periodKey,
      targetRevenueIdr: q.targetRevenueIdr,
      paidRevenueIdr,
      achievementPct,
      commissionRatePercent: q.commissionRatePercent,
      commissionEarnedIdr,
      paidInvoicesCount,
    };
  });
}
