import { convertToIdr, isPoOverdue } from './erpLogic';
import { canAccessModule, canDecideApproval, hasPermission, normalizeUserRole } from './rbac';
import type {
  AccountingInvoice,
  ApprovalRequest,
  ErpState,
  PurchaseOrder,
  UserRole,
} from './types';

export type ActionCenterItemKind = 'approval' | 'overdue_po' | 'overdue_invoice';
export type ActionCenterUrgency = 'critical' | 'warning';

export interface ActionCenterItem {
  id: string;
  kind: ActionCenterItemKind;
  urgency: ActionCenterUrgency;
  documentType: 'PURCHASE_ORDER' | 'SALES_ORDER' | 'INVOICE';
  documentId: string;
  documentNumber: string;
  titleId: string;
  titleEn: string;
  subtitleId: string;
  subtitleEn: string;
  counterpartyName: string;
  amountIdr: number;
  originalAmount: number;
  currency: 'IDR' | 'USD';
  dueOrRequestedDate: string;
  daysOverdue: number;
  requiredApproverRole?: 'Manager' | 'Direktur';
  canApproveReject: boolean;
  canReceivePo: boolean;
  canRecordPayment: boolean;
  approvalRequest?: ApprovalRequest;
  purchaseOrder?: PurchaseOrder;
  invoice?: AccountingInvoice;
}

export interface ActionCenterSummary {
  total: number;
  critical: number;
  approvals: number;
  overduePos: number;
  overdueInvoices: number;
  totalExposureIdr: number;
}

function diffCalendarDays(earlierYmd: string, laterYmd: string): number {
  const a = (earlierYmd || '').slice(0, 10);
  const b = (laterYmd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return 0;
  const msA = Date.parse(`${a}T00:00:00Z`);
  const msB = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return 0;
  return Math.max(0, Math.floor((msB - msA) / 86_400_000));
}

export function buildActionCenterItems(
  state: Pick<
    ErpState,
    'approvalRequests' | 'purchaseOrders' | 'invoices' | 'settings'
  >,
  role: UserRole | string | undefined,
  referenceDate: Date = new Date()
): ActionCenterItem[] {
  const normalizedRole = normalizeUserRole(role);
  if (!role || !canAccessModule(normalizedRole, 'action_center')) {
    return [];
  }

  const rate = state.settings?.defaultExchangeRateUsdIdr || 16250;
  const todayStr = referenceDate.toISOString().slice(0, 10);
  const items: ActionCenterItem[] = [];
  const coveredPoIds = new Set<string>();

  // 1. Approval Requests (role-scoped via canDecideApproval)
  for (const req of state.approvalRequests || []) {
    if (req.status !== 'Pending') continue;
    if (!canDecideApproval(normalizedRole, req.requiredApproverRole)) continue;

    if (req.documentType === 'PURCHASE_ORDER') {
      coveredPoIds.add(req.documentId);
    }

    const isCritical =
      req.requiredApproverRole === 'Direktur' ||
      req.triggerReasons.includes('OVERDUE_RECEIVABLE') ||
      req.triggerReasons.includes('CREDIT_LIMIT_EXCEEDED');

    items.push({
      id: `apr_${req.id}`,
      kind: 'approval',
      urgency: isCritical ? 'critical' : 'warning',
      documentType: req.documentType,
      documentId: req.documentId,
      documentNumber: req.documentNumber,
      titleId: `Approval ${req.documentType === 'PURCHASE_ORDER' ? 'PO' : 'SO'} ${req.documentNumber}`,
      titleEn: `${req.documentType === 'PURCHASE_ORDER' ? 'PO' : 'SO'} Approval ${req.documentNumber}`,
      subtitleId: req.triggerSummary || `Menunggu otorisasi ${req.requiredApproverRole}`,
      subtitleEn: req.triggerSummary || `Awaiting ${req.requiredApproverRole} authorization`,
      counterpartyName: req.counterpartyName,
      amountIdr: req.documentAmountIdr,
      originalAmount: req.documentAmount,
      currency: req.currency,
      dueOrRequestedDate: (req.requestedAt || '').slice(0, 10),
      daysOverdue: diffCalendarDays((req.requestedAt || '').slice(0, 10), todayStr),
      requiredApproverRole: req.requiredApproverRole,
      canApproveReject: true,
      canReceivePo: false,
      canRecordPayment: false,
      approvalRequest: req,
    });
  }

  // Fallback for legacy Submitted POs not yet linked to approval_requests
  for (const po of state.purchaseOrders || []) {
    if (po.status !== 'Submitted' || coveredPoIds.has(po.id)) continue;
    const reqTier = po.approvalTierRequired || 'Manager';
    if (!canDecideApproval(normalizedRole, reqTier)) continue;

    const amountIdr = convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate);
    items.push({
      id: `po_sub_${po.id}`,
      kind: 'approval',
      urgency: reqTier === 'Direktur' ? 'critical' : 'warning',
      documentType: 'PURCHASE_ORDER',
      documentId: po.id,
      documentNumber: po.poNumber,
      titleId: `Approval PO ${po.poNumber}`,
      titleEn: `PO Approval ${po.poNumber}`,
      subtitleId: `PO diajukan oleh ${po.createdByName || 'Purchasing'} (${reqTier})`,
      subtitleEn: `PO submitted by ${po.createdByName || 'Purchasing'} (${reqTier})`,
      counterpartyName: po.supplierName || po.supplierId,
      amountIdr,
      originalAmount: po.totalAmount,
      currency: po.currency,
      dueOrRequestedDate: (po.createdAt || '').slice(0, 10),
      daysOverdue: diffCalendarDays((po.createdAt || '').slice(0, 10), todayStr),
      requiredApproverRole: reqTier,
      canApproveReject: false,
      canReceivePo: false,
      canRecordPayment: false,
      purchaseOrder: po,
    });
  }

  // 2. Overdue Purchase Orders
  const canSeeOverduePo =
    normalizedRole === 'Direktur' ||
    normalizedRole === 'Manager' ||
    normalizedRole === 'Purchasing' ||
    normalizedRole === 'Warehouse' ||
    normalizedRole === 'Viewer';

  if (canSeeOverduePo) {
    for (const po of state.purchaseOrders || []) {
      if (!isPoOverdue(po, referenceDate)) continue;
      const days = diffCalendarDays(po.expectedDate || '', todayStr);
      const amountIdr = convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate);
      const isReceivable =
        hasPermission(normalizedRole, 'po:receive') &&
        (po.status === 'Approved by Manager' ||
          po.status === 'Ordered' ||
          po.status === 'Partially Received');

      items.push({
        id: `po_od_${po.id}`,
        kind: 'overdue_po',
        urgency: days >= 7 ? 'critical' : 'warning',
        documentType: 'PURCHASE_ORDER',
        documentId: po.id,
        documentNumber: po.poNumber,
        titleId: `PO Terlambat ${po.poNumber}`,
        titleEn: `Overdue PO ${po.poNumber}`,
        subtitleId: `ETA ${po.expectedDate || '-'} (terlambat ${days} hari) • Status: ${po.status}`,
        subtitleEn: `ETA ${po.expectedDate || '-'} (${days}d overdue) • Status: ${po.status}`,
        counterpartyName: po.supplierName || po.supplierId,
        amountIdr,
        originalAmount: po.totalAmount,
        currency: po.currency,
        dueOrRequestedDate: (po.expectedDate || '').slice(0, 10),
        daysOverdue: days,
        canApproveReject: false,
        canReceivePo: isReceivable,
        canRecordPayment: false,
        purchaseOrder: po,
      });
    }
  }

  // 3. Overdue Invoices (AP & AR scoped by role)
  const canSeeAllInvoices =
    normalizedRole === 'Direktur' ||
    normalizedRole === 'Manager' ||
    normalizedRole === 'Finance' ||
    normalizedRole === 'Viewer';
  const canSeeArOnly = normalizedRole === 'Sales';

  if (canSeeAllInvoices || canSeeArOnly) {
    for (const inv of state.invoices || []) {
      if (inv.balanceDue <= 0) continue;
      if (canSeeArOnly && inv.ledgerType !== 'AR') continue;
      const dueStr = (inv.dueDate || '').slice(0, 10);
      const isPastDue = Boolean(dueStr && dueStr < todayStr) || inv.status === 'OVERDUE';
      if (!isPastDue) continue;

      const days = dueStr ? diffCalendarDays(dueStr, todayStr) : 1;
      const amountIdr = convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate);
      const canPay = hasPermission(normalizedRole, 'accounting:write') && inv.balanceDue > 0;

      items.push({
        id: `inv_od_${inv.id}`,
        kind: 'overdue_invoice',
        urgency: days >= 14 ? 'critical' : 'warning',
        documentType: 'INVOICE',
        documentId: inv.id,
        documentNumber: inv.invoiceNumber,
        titleId: `Invoice ${inv.ledgerType} Jatuh Tempo ${inv.invoiceNumber}`,
        titleEn: `Overdue ${inv.ledgerType} Invoice ${inv.invoiceNumber}`,
        subtitleId: `Jatuh tempo ${dueStr || '-'} (${days} hari) • ${inv.ledgerType === 'AR' ? 'Tagih Piutang' : 'Bayar Hutang'}`,
        subtitleEn: `Due ${dueStr || '-'} (${days}d overdue) • ${inv.ledgerType === 'AR' ? 'Collect Receivable' : 'Settle Payable'}`,
        counterpartyName: inv.counterpartyName || inv.counterpartyId,
        amountIdr,
        originalAmount: inv.balanceDue,
        currency: inv.currency,
        dueOrRequestedDate: dueStr,
        daysOverdue: days,
        canApproveReject: false,
        canReceivePo: false,
        canRecordPayment: canPay,
        invoice: inv,
      });
    }
  }

  const urgencyRank: Record<ActionCenterUrgency, number> = { critical: 0, warning: 1 };
  return items.sort((a, b) => {
    const urg = urgencyRank[a.urgency] - urgencyRank[b.urgency];
    if (urg !== 0) return urg;
    if (b.daysOverdue !== a.daysOverdue) return b.daysOverdue - a.daysOverdue;
    return b.amountIdr - a.amountIdr;
  });
}

export function summarizeActionCenterItems(items: ActionCenterItem[]): ActionCenterSummary {
  return items.reduce<ActionCenterSummary>(
    (acc, item) => {
      acc.total += 1;
      if (item.urgency === 'critical') acc.critical += 1;
      if (item.kind === 'approval') acc.approvals += 1;
      else if (item.kind === 'overdue_po') acc.overduePos += 1;
      else if (item.kind === 'overdue_invoice') acc.overdueInvoices += 1;
      acc.totalExposureIdr += item.amountIdr;
      return acc;
    },
    {
      total: 0,
      critical: 0,
      approvals: 0,
      overduePos: 0,
      overdueInvoices: 0,
      totalExposureIdr: 0,
    }
  );
}
