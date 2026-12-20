import { convertToIdr } from '../../../models/erpShared';
import type {
  AppModule,
  AppNotification,
  AuditLog,
  CurrencyCode,
  Product,
  PurchaseOrder,
  SalesOrder,
} from '../../../models/types';

export interface RecentOrderRow {
  id: string;
  code: string;
  orderType: 'PO' | 'SO';
  partnerName: string;
  amountIdr: number;
  originalAmount: number;
  currency: CurrencyCode;
  status: string;
  createdAt: string;
  targetModule: 'purchasing' | 'sales';
  entityType: 'purchase_order' | 'sales_order';
}

export type ActivitySeverity = 'info' | 'warning' | 'critical' | 'success';

export interface ActivityFeedItem {
  id: string;
  title: string;
  subtitle?: string;
  timestamp: string;
  severity: ActivitySeverity;
  targetModule?: AppModule;
  source: 'notification' | 'stock' | 'overdue_po' | 'audit';
}

export function buildRecentOrdersList(params: {
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  usdToIdrRate: number;
  canAccessPurchasing?: boolean;
  canAccessSales?: boolean;
  limit?: number;
}): RecentOrderRow[] {
  const {
    purchaseOrders,
    salesOrders,
    usdToIdrRate,
    canAccessPurchasing = true,
    canAccessSales = true,
    limit = 5,
  } = params;

  const rows: RecentOrderRow[] = [];

  if (canAccessSales) {
    for (const so of salesOrders) {
      rows.push({
        id: so.id,
        code: so.soNumber,
        orderType: 'SO',
        partnerName: so.customerName || 'Customer',
        amountIdr: convertToIdr(so.totalAmount || 0, so.currency, usdToIdrRate),
        originalAmount: so.totalAmount || 0,
        currency: so.currency,
        status: so.status,
        createdAt: so.createdAt || so.updatedAt || '',
        targetModule: 'sales',
        entityType: 'sales_order',
      });
    }
  }

  if (canAccessPurchasing) {
    for (const po of purchaseOrders) {
      rows.push({
        id: po.id,
        code: po.poNumber,
        orderType: 'PO',
        partnerName: po.supplierName || 'Supplier',
        amountIdr: convertToIdr(po.totalAmount || 0, po.currency, po.exchangeRate || usdToIdrRate),
        originalAmount: po.totalAmount || 0,
        currency: po.currency,
        status: po.status,
        createdAt: po.createdAt || po.updatedAt || '',
        targetModule: 'purchasing',
        entityType: 'purchase_order',
      });
    }
  }

  return rows
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, Math.max(0, limit));
}

export function formatRelativeTime(
  isoDate: string | undefined,
  lang: 'id' | 'en' = 'id',
  nowMs: number = Date.now()
): string {
  if (!isoDate) return lang === 'en' ? 'Recently' : 'Baru-baru ini';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return isoDate.slice(0, 10);

  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 60) {
    return lang === 'en' ? 'Just now' : 'Baru saja';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'en' ? `${diffMin}m ago` : `${diffMin} mnt lalu`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return lang === 'en' ? `${diffHr}h ago` : `${diffHr} jam lalu`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) {
    return lang === 'en' ? `${diffDay}d ago` : `${diffDay} hr lalu`;
  }
  const d = new Date(ts);
  const monthNames =
    lang === 'en'
      ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d.getDate()} ${monthNames[d.getMonth()]}`;
}

export function buildDashboardActivityFeed(params: {
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  lowStockProducts: Product[];
  overduePos: PurchaseOrder[];
  canAccessModule: (mod: AppModule) => boolean;
  lang: 'id' | 'en';
  limit?: number;
}): ActivityFeedItem[] {
  const {
    notifications,
    auditLogs,
    lowStockProducts,
    overduePos,
    canAccessModule,
    lang,
    limit = 6,
  } = params;

  const items: ActivityFeedItem[] = [];

  for (const n of notifications) {
    if (n.linkModule && !canAccessModule(n.linkModule)) continue;
    items.push({
      id: `notif-${n.id}`,
      title: n.title,
      subtitle: n.message,
      timestamp: n.createdAt || '',
      severity: n.severity === 'critical' ? 'critical' : n.severity === 'warning' ? 'warning' : 'info',
      targetModule: n.linkModule,
      source: 'notification',
    });
  }

  for (const log of auditLogs.slice(0, 12)) {
    const mod = log.module as AppModule;
    const isKnownMod = [
      'dashboard',
      'master',
      'catalog',
      'purchasing',
      'mrp',
      'inventory',
      'sales',
      'accounting',
      'reports',
      'system',
    ].includes(mod);
    if (isKnownMod && !canAccessModule(mod)) continue;
    const label = log.targetLabel || log.details || log.action;
    const actionLower = (log.action || '').toLowerCase();
    const severity: ActivitySeverity =
      actionLower.includes('delete') || actionLower.includes('cancel') || actionLower.includes('reject')
        ? 'warning'
        : actionLower.includes('approve') || actionLower.includes('paid') || actionLower.includes('post')
          ? 'success'
          : 'info';
    items.push({
      id: `audit-${log.id}`,
      title: log.targetLabel ? `${log.action}: ${log.targetLabel}` : log.action,
      subtitle: log.details || label,
      timestamp: log.createdAt || '',
      severity,
      targetModule: isKnownMod ? mod : undefined,
      source: 'audit',
    });
  }

  // Sort chronological entries first
  items.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

  const pinnedAlerts: ActivityFeedItem[] = [];
  if (canAccessModule('inventory')) {
    for (const p of lowStockProducts.slice(0, 2)) {
      pinnedAlerts.push({
        id: `stock-${p.id}`,
        title: lang === 'en' ? `Low stock: ${p.name}` : `Stok menipis: ${p.name}`,
        subtitle: p.sku,
        timestamp: p.updatedAt || '',
        severity: 'critical',
        targetModule: 'inventory',
        source: 'stock',
      });
    }
  }
  if (canAccessModule('purchasing')) {
    for (const po of overduePos.slice(0, 1)) {
      pinnedAlerts.push({
        id: `overdue-po-${po.id}`,
        title: lang === 'en' ? `Overdue PO ${po.poNumber}` : `PO terlambat ${po.poNumber}`,
        subtitle: po.supplierName || '',
        timestamp: po.expectedDate || po.updatedAt || '',
        severity: 'warning',
        targetModule: 'purchasing',
        source: 'overdue_po',
      });
    }
  }

  // Keep operational alerts visible at top only if there are any, then newest logs/notifications
  const combined = [...pinnedAlerts, ...items];
  const seen = new Set<string>();
  const deduped: ActivityFeedItem[] = [];
  for (const item of combined) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

export function computeRelativeBarWidthPercent(value: number, maxValue: number): number {
  if (maxValue <= 0 || value <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((value / maxValue) * 100)));
}
