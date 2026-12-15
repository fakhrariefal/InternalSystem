import { convertToIdr } from './erpLogic';
import type {
  AccountingInvoice,
  DeliveryOrder,
  ErpState,
  GoodsReceipt,
  PurchaseOrder,
  SalesOrder,
  SalesQuotation,
} from './types';

export interface WarehouseDashboardSummary {
  todayStr: string;
  todayReceipts: GoodsReceipt[];
  todayDeliveries: DeliveryOrder[];
  readyToReceivePos: PurchaseOrder[];
  readyToShipSos: SalesOrder[];
  todayReceiptQty: number;
  todayDeliveryQty: number;
}

export interface FinanceInvoiceFocusRow {
  invoice: AccountingInvoice;
  amountIdr: number;
  dueDateStr: string;
  daysDelta: number;
  isOverdue: boolean;
}

export interface FinanceDashboardSummary {
  todayStr: string;
  overdueInvoices: FinanceInvoiceFocusRow[];
  dueSoonInvoices: FinanceInvoiceFocusRow[];
  overdueArIdr: number;
  overdueApIdr: number;
  dueSoonArIdr: number;
  dueSoonApIdr: number;
}

export interface SalesPipelineStageSummary {
  status: SalesOrder['status'];
  count: number;
  totalIdr: number;
}

export interface SalesDashboardSummary {
  stages: SalesPipelineStageSummary[];
  totalPipelineIdr: number;
  activePipelineCount: number;
  activeQuotations: SalesQuotation[];
  activeQuotationTotalIdr: number;
  pendingApprovalSos: SalesOrder[];
}

function diffDays(earlierYmd: string, laterYmd: string): number {
  const a = (earlierYmd || '').slice(0, 10);
  const b = (laterYmd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return 0;
  return Math.floor((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function buildWarehouseDashboardSummary(
  state: Pick<
    ErpState,
    'goodsReceipts' | 'deliveryOrders' | 'purchaseOrders' | 'salesOrders'
  >,
  referenceDate: Date = new Date()
): WarehouseDashboardSummary {
  const todayStr = referenceDate.toISOString().slice(0, 10);

  const todayReceipts = (state.goodsReceipts || []).filter(
    (gr) => (gr.receiptDate || gr.createdAt || '').slice(0, 10) === todayStr
  );
  const todayDeliveries = (state.deliveryOrders || []).filter(
    (d) => (d.deliveryDate || d.createdAt || '').slice(0, 10) === todayStr
  );

  const todayReceiptQty = todayReceipts.reduce(
    (sum, gr) => sum + gr.items.reduce((s, it) => s + (Number(it.receivedQty) || 0), 0),
    0
  );
  const todayDeliveryQty = todayDeliveries.reduce(
    (sum, d) => sum + d.items.reduce((s, it) => s + (Number(it.deliveredQty) || 0), 0),
    0
  );

  const readyToReceivePos = (state.purchaseOrders || [])
    .filter(
      (po) =>
        po.status === 'Approved by Manager' ||
        po.status === 'Ordered' ||
        po.status === 'Partially Received'
    )
    .slice()
    .sort((a, b) => (a.expectedDate || '9999-12-31').localeCompare(b.expectedDate || '9999-12-31'));

  const readyToShipSos = (state.salesOrders || [])
    .filter((so) => so.status === 'Confirmed' || so.status === 'Partially Delivered')
    .slice()
    .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'));

  return {
    todayStr,
    todayReceipts,
    todayDeliveries,
    readyToReceivePos,
    readyToShipSos,
    todayReceiptQty,
    todayDeliveryQty,
  };
}

export function buildFinanceDashboardSummary(
  state: Pick<ErpState, 'invoices' | 'settings'>,
  referenceDate: Date = new Date(),
  dueSoonWindowDays: number = 7
): FinanceDashboardSummary {
  const rate = state.settings?.defaultExchangeRateUsdIdr || 16250;
  const todayStr = referenceDate.toISOString().slice(0, 10);

  const overdueInvoices: FinanceInvoiceFocusRow[] = [];
  const dueSoonInvoices: FinanceInvoiceFocusRow[] = [];

  for (const inv of state.invoices || []) {
    if (inv.balanceDue <= 0) continue;
    const dueDateStr = (inv.dueDate || '').slice(0, 10);
    const amountIdr = convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate);
    const delta = dueDateStr ? diffDays(dueDateStr, todayStr) : 0; // >0 means past due
    const isOverdue = inv.status === 'OVERDUE' || Boolean(dueDateStr && dueDateStr < todayStr);

    if (isOverdue) {
      overdueInvoices.push({
        invoice: inv,
        amountIdr,
        dueDateStr,
        daysDelta: Math.max(1, delta),
        isOverdue: true,
      });
    } else if (dueDateStr && delta <= 0 && Math.abs(delta) <= dueSoonWindowDays) {
      dueSoonInvoices.push({
        invoice: inv,
        amountIdr,
        dueDateStr,
        daysDelta: Math.abs(delta),
        isOverdue: false,
      });
    }
  }

  overdueInvoices.sort((a, b) => b.daysDelta - a.daysDelta || b.amountIdr - a.amountIdr);
  dueSoonInvoices.sort((a, b) => a.daysDelta - b.daysDelta || b.amountIdr - a.amountIdr);

  return {
    todayStr,
    overdueInvoices,
    dueSoonInvoices,
    overdueArIdr: overdueInvoices
      .filter((r) => r.invoice.ledgerType === 'AR')
      .reduce((s, r) => s + r.amountIdr, 0),
    overdueApIdr: overdueInvoices
      .filter((r) => r.invoice.ledgerType === 'AP')
      .reduce((s, r) => s + r.amountIdr, 0),
    dueSoonArIdr: dueSoonInvoices
      .filter((r) => r.invoice.ledgerType === 'AR')
      .reduce((s, r) => s + r.amountIdr, 0),
    dueSoonApIdr: dueSoonInvoices
      .filter((r) => r.invoice.ledgerType === 'AP')
      .reduce((s, r) => s + r.amountIdr, 0),
  };
}

export function buildSalesDashboardSummary(
  state: Pick<ErpState, 'salesOrders' | 'salesQuotations' | 'settings'>
): SalesDashboardSummary {
  const rate = state.settings?.defaultExchangeRateUsdIdr || 16250;
  const stageOrder: SalesOrder['status'][] = [
    'Draft',
    'Confirmed',
    'Partially Delivered',
    'Fully Delivered',
  ];

  const stages: SalesPipelineStageSummary[] = stageOrder.map((status) => {
    const matched = (state.salesOrders || []).filter((so) => so.status === status);
    return {
      status,
      count: matched.length,
      totalIdr: matched.reduce((s, so) => s + convertToIdr(so.totalAmount, so.currency, rate), 0),
    };
  });

  const totalPipelineIdr = stages.reduce((s, st) => s + st.totalIdr, 0);
  const activePipelineCount = stages.reduce((s, st) => s + st.count, 0);

  const quotationRank: Record<SalesQuotation['status'], number> = {
    Accepted: 0,
    Sent: 1,
    Draft: 2,
    Converted: 3,
    Rejected: 4,
    Expired: 5,
  };

  const activeQuotations = (state.salesQuotations || [])
    .filter((q) => q.status === 'Draft' || q.status === 'Sent' || q.status === 'Accepted')
    .slice()
    .sort((a, b) => quotationRank[a.status] - quotationRank[b.status]);

  const activeQuotationTotalIdr = activeQuotations.reduce(
    (s, q) => s + convertToIdr(q.totalAmount, q.currency, rate),
    0
  );

  const pendingApprovalSos = (state.salesOrders || []).filter(
    (so) => so.approvalStatus === 'Pending Approval'
  );

  return {
    stages,
    totalPipelineIdr,
    activePipelineCount,
    activeQuotations,
    activeQuotationTotalIdr,
    pendingApprovalSos,
  };
}
