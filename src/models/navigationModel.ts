import { computeBatchAlerts, getTotalProductStock, isLowStockProduct } from '../features/inventory/utils/inventoryCalculations';
import { computeCrmPipelineSummary } from '../features/crm/utils/crmHelpers';
import { canAccessModule, canDecideApproval, hasPermission } from './rbac';
import type { AppModule, ErpState, UserRole } from './types';

export type NavGroupId = 'overview' | 'operations' | 'catalog_master' | 'finance_governance';

export interface NavGroupDefinition {
  id: NavGroupId;
  labelId: string;
  labelEn: string;
  modules: AppModule[];
}

export const NAV_GROUPS: NavGroupDefinition[] = [
  {
    id: 'overview',
    labelId: 'Ringkasan',
    labelEn: 'Overview',
    modules: ['dashboard', 'reports'],
  },
  {
    id: 'operations',
    labelId: 'Operasional & Rantai Pasok',
    labelEn: 'Operations & Supply Chain',
    modules: ['crm', 'sales', 'purchasing', 'mrp', 'inventory'],
  },
  {
    id: 'catalog_master',
    labelId: 'Katalog & Master',
    labelEn: 'Catalog & Master',
    modules: ['catalog', 'master'],
  },
  {
    id: 'finance_governance',
    labelId: 'Keuangan & Tata Kelola',
    labelEn: 'Finance & Governance',
    modules: ['accounting', 'hr', 'system'],
  },
];

export type QuickCreateKind =
  | 'create_lead'
  | 'create_po'
  | 'create_so'
  | 'create_quotation'
  | 'create_journal'
  | 'create_product';

export interface QuickCreateActionItem {
  kind: QuickCreateKind;
  targetModule: AppModule;
  labelId: string;
  labelEn: string;
  descriptionId: string;
  descriptionEn: string;
}

export function getQuickCreateActions(role: UserRole | string | undefined): QuickCreateActionItem[] {
  const actions: QuickCreateActionItem[] = [];

  if (canAccessModule(role, 'crm') && hasPermission(role, 'crm:write')) {
    actions.push({
      kind: 'create_lead',
      targetModule: 'crm',
      labelId: 'Tambah Prospek / Deal',
      labelEn: 'New Lead / Deal',
      descriptionId: 'Catat peluang penjualan baru ke pipeline CRM',
      descriptionEn: 'Add a new sales opportunity to CRM pipeline',
    });
  }

  if (canAccessModule(role, 'sales') && hasPermission(role, 'so:create')) {
    actions.push({
      kind: 'create_so',
      targetModule: 'sales',
      labelId: 'Buat Sales Order',
      labelEn: 'New Sales Order',
      descriptionId: 'Pesanan penjualan customer B2B',
      descriptionEn: 'B2B customer sales order',
    });
  }
  if (canAccessModule(role, 'sales') && hasPermission(role, 'quotation:write')) {
    actions.push({
      kind: 'create_quotation',
      targetModule: 'sales',
      labelId: 'Buat Quotation',
      labelEn: 'New Quotation',
      descriptionId: 'Penawaran harga ke buyer',
      descriptionEn: 'Customer price quotation',
    });
  }
  if (canAccessModule(role, 'purchasing') && hasPermission(role, 'po:create')) {
    actions.push({
      kind: 'create_po',
      targetModule: 'purchasing',
      labelId: 'Buat Purchase Order',
      labelEn: 'New Purchase Order',
      descriptionId: 'Order pengadaan ke supplier',
      descriptionEn: 'Supplier procurement order',
    });
  }
  if (canAccessModule(role, 'accounting') && hasPermission(role, 'accounting:write')) {
    actions.push({
      kind: 'create_journal',
      targetModule: 'accounting',
      labelId: 'Buat Jurnal Umum',
      labelEn: 'New Journal Entry',
      descriptionId: 'Catat jurnal akuntansi manual',
      descriptionEn: 'Manual general ledger journal',
    });
  }
  if (canAccessModule(role, 'master') && hasPermission(role, 'master:write')) {
    actions.push({
      kind: 'create_product',
      targetModule: 'master',
      labelId: 'Tambah Produk Master',
      labelEn: 'Add Master Product',
      descriptionId: 'SKU barang atau jasa baru',
      descriptionEn: 'New product or service SKU',
    });
  }

  return actions;
}

export function getMobilePrimaryTabsForRole(role: UserRole | string | undefined): AppModule[] {
  let candidates: AppModule[];
  switch (role) {
    case 'Warehouse':
      candidates = ['dashboard', 'inventory', 'purchasing', 'sales'];
      break;
    case 'Purchasing':
      candidates = ['dashboard', 'purchasing', 'inventory', 'mrp'];
      break;
    case 'Sales':
      candidates = ['dashboard', 'crm', 'sales', 'catalog'];
      break;
    case 'Finance':
      candidates = ['dashboard', 'accounting', 'reports', 'purchasing'];
      break;
    case 'Viewer':
      candidates = ['dashboard', 'inventory', 'sales', 'reports'];
      break;
    case 'Angel Investor':
      candidates = ['dashboard'];
      break;
    default:
      candidates = ['dashboard', 'purchasing', 'sales', 'accounting'];
      break;
  }

  return candidates.filter((mod) => canAccessModule(role, mod));
}

export type BadgeTone = 'info' | 'warning' | 'danger' | 'neutral';

export interface ModuleBadgeInfo {
  count: number;
  tone: BadgeTone;
  tooltipId: string;
  tooltipEn: string;
}

export interface SubMenuItemDef {
  /** Primary tab value stored in moduleTabs & shown in sidebar/tab bar */
  key: string;
  labelId: string;
  labelEn: string;
  /** Legacy or child view keys that roll up under this primary sub-menu */
  childKeys?: string[];
  /** Default child key to activate when clicked from sidebar */
  defaultTargetTab?: string;
}

export const MODULE_SUB_MENUS: Partial<Record<AppModule, SubMenuItemDef[]>> = {
  dashboard: [
    { key: 'overview', labelId: 'Ringkasan', labelEn: 'Overview' },
    {
      key: 'details',
      labelId: 'Perlu Perhatian',
      labelEn: 'Attention',
      childKeys: ['operations', 'analytics'],
    },
  ],
  reports: [
    {
      key: 'commercial',
      labelId: 'Penjualan & Beli',
      labelEn: 'Sales & Purchase',
      childKeys: ['sales', 'purchase'],
      defaultTargetTab: 'sales',
    },
    {
      key: 'inventory',
      labelId: 'Persediaan',
      labelEn: 'Inventory',
      childKeys: ['valuation', 'movement'],
      defaultTargetTab: 'valuation',
    },
    {
      key: 'finance',
      labelId: 'Keuangan & Pajak',
      labelEn: 'Finance & Tax',
      childKeys: ['income_statement', 'monthly_performance', 'aging', 'vat_reconciliation'],
      defaultTargetTab: 'income_statement',
    },
    {
      key: 'budget',
      labelId: 'Anggaran',
      labelEn: 'Budget',
      childKeys: ['budget_vs_actual'],
      defaultTargetTab: 'budget_vs_actual',
    },
  ],
  crm: [
    { key: 'pipeline', labelId: 'Pipeline', labelEn: 'Pipeline' },
    { key: 'inbox', labelId: 'RFQ Inbox', labelEn: 'RFQ Inbox' },
    { key: 'followups', labelId: 'Follow-Up', labelEn: 'Follow-Up' },
    { key: 'customers', labelId: 'Customer 360°', labelEn: 'Customer 360°' },
    { key: 'analytics', labelId: 'Analitik', labelEn: 'Analytics' },
  ],
  sales: [
    { key: 'orders', labelId: 'Sales Order', labelEn: 'Sales Orders' },
    { key: 'quotations', labelId: 'Quotation', labelEn: 'Quotations' },
    { key: 'contracts', labelId: 'Harga Kontrak', labelEn: 'Contract Pricing' },
    { key: 'returns', labelId: 'Retur', labelEn: 'Returns' },
    { key: 'governance', labelId: 'Tata Kelola', labelEn: 'Governance' },
  ],
  purchasing: [
    { key: 'orders', labelId: 'Purchase Order', labelEn: 'Purchase Orders' },
    { key: 'rfq', labelId: 'Vendor RFQ', labelEn: 'Vendor RFQ' },
    { key: 'returns', labelId: 'Retur', labelEn: 'Returns' },
    { key: 'requisitions', labelId: 'PR Internal', labelEn: 'Requisitions' },
    { key: 'vendor-score', labelId: 'Skor Supplier', labelEn: 'Vendor Score' },
  ],
  inventory: [
    {
      key: 'stock',
      labelId: 'Stok',
      labelEn: 'Stock',
      childKeys: ['batches'],
      defaultTargetTab: 'stock',
    },
    {
      key: 'io',
      labelId: 'Masuk / Keluar',
      labelEn: 'In / Out',
      childKeys: ['gr', 'gi', 'wms-do'],
      defaultTargetTab: 'gr',
    },
    {
      key: 'ops',
      labelId: 'Transfer & Opname',
      labelEn: 'Transfer & Opname',
      childKeys: ['transfer', 'opname', 'wms-bins'],
      defaultTargetTab: 'transfer',
    },
    {
      key: 'valuation',
      labelId: 'Kartu Stok & HPP',
      labelEn: 'Stock Card & COGS',
      childKeys: ['landed-cost'],
      defaultTargetTab: 'valuation',
    },
    { key: 'movements', labelId: 'Riwayat', labelEn: 'History' },
  ],
  master: [
    { key: 'products', labelId: 'Produk', labelEn: 'Products' },
    {
      key: 'partners',
      labelId: 'Relasi',
      labelEn: 'Partners',
      childKeys: ['suppliers', 'customers'],
      defaultTargetTab: 'suppliers',
    },
    { key: 'warehouses', labelId: 'Gudang', labelEn: 'Warehouses' },
    { key: 'refs', labelId: 'Referensi', labelEn: 'References' },
    { key: 'users', labelId: 'User & Role', labelEn: 'Users & Roles' },
  ],
  accounting: [
    {
      key: 'invoices',
      labelId: 'Hutang & Piutang',
      labelEn: 'AP & AR',
      childKeys: ['aging'],
      defaultTargetTab: 'invoices',
    },
    { key: 'journals', labelId: 'Jurnal', labelEn: 'Journals' },
    { key: 'ledger', labelId: 'Buku Besar', labelEn: 'General Ledger' },
    {
      key: 'statements',
      labelId: 'Laporan & Akun',
      labelEn: 'Statements & CoA',
      childKeys: ['coa'],
      defaultTargetTab: 'statements',
    },
    {
      key: 'closing',
      labelId: 'Tutup Buku',
      labelEn: 'Period Close',
      childKeys: ['tax-pro'],
      defaultTargetTab: 'closing',
    },
  ],
  hr: [
    { key: 'employees', labelId: 'Karyawan', labelEn: 'Employees' },
    { key: 'attendance', labelId: 'Absensi', labelEn: 'Attendance' },
    { key: 'leaves', labelId: 'Cuti & Izin', labelEn: 'Leave Requests' },
    { key: 'contracts', labelId: 'Kontrak & Divisi', labelEn: 'Contracts & Divisions' },
  ],
  system: [
    { key: 'approvals', labelId: 'Approval', labelEn: 'Approvals' },
    { key: 'notifications', labelId: 'Notifikasi', labelEn: 'Notifications' },
    { key: 'audit', labelId: 'Audit Log', labelEn: 'Audit Log' },
    { key: 'company', labelId: 'Pengaturan', labelEn: 'Settings' },
  ],
};

export function getDefaultModuleSubTab(module: AppModule): string | undefined {
  return MODULE_SUB_MENUS[module]?.[0]?.key;
}

export function resolvePrimarySubTab(
  module: AppModule,
  rawTabKey: string | undefined
): string | undefined {
  const items = MODULE_SUB_MENUS[module];
  if (!items || items.length === 0) return rawTabKey;
  if (!rawTabKey) return items[0].key;
  const direct = items.find((item) => item.key === rawTabKey);
  if (direct) return direct.key;
  const parent = items.find((item) => item.childKeys?.includes(rawTabKey));
  if (parent) return parent.key;
  return items[0].key;
}

export type BadgeStateInput = Pick<
  ErpState,
  'purchaseOrders' | 'salesOrders' | 'products' | 'approvalRequests'
> &
  Partial<
    Pick<
      ErpState,
      | 'invoices'
      | 'salesQuotations'
      | 'inventoryBatches'
      | 'crmLeads'
      | 'crmActivities'
      | 'notifications'
      | 'customers'
    >
  >;

export interface AccountingAttentionSummary {
  unpaidApCount: number;
  overdueApCount: number;
  unpaidArCount: number;
  overdueArCount: number;
  totalOpenCount: number;
  totalOverdueCount: number;
}

export function computeAccountingAttention(
  invoices: BadgeStateInput['invoices'] = [],
  referenceDate: Date = new Date()
): AccountingAttentionSummary {
  const todayKey = referenceDate.toISOString().slice(0, 10);
  let unpaidApCount = 0;
  let overdueApCount = 0;
  let unpaidArCount = 0;
  let overdueArCount = 0;

  for (const inv of invoices) {
    const balance = Number(inv.balanceDue ?? Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0)));
    const isOpen = inv.status !== 'PAID' && balance > 0;
    if (!isOpen) continue;
    const isOverdue =
      inv.status === 'OVERDUE' || Boolean(inv.dueDate && inv.dueDate.slice(0, 10) < todayKey);

    if (inv.ledgerType === 'AP') {
      unpaidApCount += 1;
      if (isOverdue) overdueApCount += 1;
    } else if (inv.ledgerType === 'AR') {
      unpaidArCount += 1;
      if (isOverdue) overdueArCount += 1;
    }
  }

  return {
    unpaidApCount,
    overdueApCount,
    unpaidArCount,
    overdueArCount,
    totalOpenCount: unpaidApCount + unpaidArCount,
    totalOverdueCount: overdueApCount + overdueArCount,
  };
}

export function getModuleBadges(
  state: BadgeStateInput,
  role: UserRole | string | undefined,
  referenceDate: Date = new Date()
): Partial<Record<AppModule, ModuleBadgeInfo>> {
  const badges: Partial<Record<AppModule, ModuleBadgeInfo>> = {};

  if (canAccessModule(role, 'crm')) {
    const todayKey = referenceDate.toISOString().slice(0, 10);
    const leads = state.crmLeads || [];
    const activities = state.crmActivities || [];
    const newRfqCount = leads.filter(
      (lead) => lead.source === 'CATALOG_RFQ' && lead.stage === 'NEW'
    ).length;
    const overdueFollowUpCount = activities.filter(
      (act) => !act.completed && act.followUpDate && act.followUpDate.slice(0, 10) < todayKey
    ).length;
    const dueTodayFollowUpCount = activities.filter(
      (act) => !act.completed && act.followUpDate && act.followUpDate.slice(0, 10) === todayKey
    ).length;
    const totalAttention = newRfqCount + overdueFollowUpCount + dueTodayFollowUpCount;
    if (totalAttention > 0) {
      badges.crm = {
        count: totalAttention,
        tone: overdueFollowUpCount > 0 ? 'danger' : dueTodayFollowUpCount > 0 ? 'warning' : 'info',
        tooltipId: `${newRfqCount} RFQ baru · ${overdueFollowUpCount} terlambat · ${dueTodayFollowUpCount} hari ini`,
        tooltipEn: `${newRfqCount} new RFQs · ${overdueFollowUpCount} overdue · ${dueTodayFollowUpCount} due today`,
      };
    }
  }

  if (canAccessModule(role, 'purchasing')) {
    const pendingPoCount = state.purchaseOrders.filter((po) => po.status === 'Submitted').length;
    if (pendingPoCount > 0) {
      badges.purchasing = {
        count: pendingPoCount,
        tone: 'warning',
        tooltipId: `${pendingPoCount} PO menunggu approval`,
        tooltipEn: `${pendingPoCount} PO awaiting approval`,
      };
    }
  }

  if (canAccessModule(role, 'sales')) {
    const draftSoCount = state.salesOrders.filter((so) => so.status === 'Draft').length;
    const openQuotationCount = (state.salesQuotations || []).filter(
      (q) => q.status === 'Draft' || q.status === 'Sent'
    ).length;
    const totalSales = draftSoCount + openQuotationCount;
    if (totalSales > 0) {
      badges.sales = {
        count: totalSales,
        tone: 'info',
        tooltipId:
          openQuotationCount > 0
            ? `${draftSoCount} SO Draft · ${openQuotationCount} Quotation aktif`
            : `${draftSoCount} SO masih Draft`,
        tooltipEn:
          openQuotationCount > 0
            ? `${draftSoCount} draft SO · ${openQuotationCount} open quotations`
            : `${draftSoCount} draft SO`,
      };
    }
  }

  if (canAccessModule(role, 'inventory')) {
    const lowStockProducts = state.products.filter(
      (p) => p.active !== false && isLowStockProduct(p)
    );
    const outOfStockCount = lowStockProducts.filter((p) => getTotalProductStock(p) <= 0).length;
    const batchAlerts = computeBatchAlerts(state.inventoryBatches || [], referenceDate, 30);
    const expiredBatchCount = batchAlerts.expired.length;
    const expiringSoonCount = batchAlerts.expiringSoon.length;
    const totalInventory = lowStockProducts.length + expiredBatchCount + expiringSoonCount;
    if (totalInventory > 0) {
      const partsId: string[] = [];
      const partsEn: string[] = [];
      if (lowStockProducts.length > 0) {
        partsId.push(`${lowStockProducts.length} SKU stok kritis/habis`);
        partsEn.push(`${lowStockProducts.length} low/out-of-stock SKUs`);
      }
      if (expiredBatchCount > 0 || expiringSoonCount > 0) {
        partsId.push(`${expiredBatchCount + expiringSoonCount} batch kadaluarsa/mendekati`);
        partsEn.push(`${expiredBatchCount + expiringSoonCount} expired/expiring batches`);
      }
      badges.inventory = {
        count: totalInventory,
        tone: outOfStockCount > 0 || expiredBatchCount > 0 ? 'danger' : 'warning',
        tooltipId: partsId.join(' · '),
        tooltipEn: partsEn.join(' · '),
      };
    }
  }

  if (canAccessModule(role, 'accounting')) {
    const acct = computeAccountingAttention(state.invoices || [], referenceDate);
    if (acct.totalOpenCount > 0) {
      const partsId: string[] = [];
      const partsEn: string[] = [];
      if (acct.unpaidApCount > 0) {
        partsId.push(
          acct.overdueApCount > 0
            ? `${acct.unpaidApCount} hutang (${acct.overdueApCount} terlambat)`
            : `${acct.unpaidApCount} hutang belum lunas`
        );
        partsEn.push(
          acct.overdueApCount > 0
            ? `${acct.unpaidApCount} AP open (${acct.overdueApCount} overdue)`
            : `${acct.unpaidApCount} unpaid AP`
        );
      }
      if (acct.unpaidArCount > 0) {
        partsId.push(
          acct.overdueArCount > 0
            ? `${acct.unpaidArCount} piutang (${acct.overdueArCount} terlambat)`
            : `${acct.unpaidArCount} piutang belum lunas`
        );
        partsEn.push(
          acct.overdueArCount > 0
            ? `${acct.unpaidArCount} AR open (${acct.overdueArCount} overdue)`
            : `${acct.unpaidArCount} unpaid AR`
        );
      }
      badges.accounting = {
        count: acct.totalOpenCount,
        tone: acct.totalOverdueCount > 0 ? 'danger' : 'warning',
        tooltipId: partsId.join(' · '),
        tooltipEn: partsEn.join(' · '),
      };
    }
  }

  if (canAccessModule(role, 'system')) {
    const actionableApprovals = state.approvalRequests.filter(
      (req) => req.status === 'Pending' && canDecideApproval(role, req.requiredApproverRole)
    ).length;
    if (actionableApprovals > 0) {
      badges.system = {
        count: actionableApprovals,
        tone: 'danger',
        tooltipId: `${actionableApprovals} approval menunggu keputusan Anda`,
        tooltipEn: `${actionableApprovals} approvals awaiting your decision`,
      };
    }
  }

  return badges;
}

export function getSubTabBadges(
  state: BadgeStateInput,
  role: UserRole | string | undefined,
  unreadNotificationsCount: number = 0,
  referenceDate: Date = new Date()
): Partial<Record<AppModule, Record<string, ModuleBadgeInfo>>> {
  const result: Partial<Record<AppModule, Record<string, ModuleBadgeInfo>>> = {};

  if (canAccessModule(role, 'accounting')) {
    const acct = computeAccountingAttention(state.invoices || [], referenceDate);
    if (acct.totalOpenCount > 0) {
      result.accounting = {
        invoices: {
          count: acct.totalOpenCount,
          tone: acct.totalOverdueCount > 0 ? 'danger' : 'warning',
          tooltipId: `${acct.unpaidApCount} AP & ${acct.unpaidArCount} AR belum lunas`,
          tooltipEn: `${acct.unpaidApCount} open AP & ${acct.unpaidArCount} open AR`,
        },
      };
    }
  }

  if (canAccessModule(role, 'inventory')) {
    const lowStock = state.products.filter((p) => p.active !== false && isLowStockProduct(p));
    const outOfStock = lowStock.filter((p) => getTotalProductStock(p) <= 0).length;
    const batchAlerts = computeBatchAlerts(state.inventoryBatches || [], referenceDate, 30);
    const totalBatch = batchAlerts.expired.length + batchAlerts.expiringSoon.length;
    const totalStock = lowStock.length + totalBatch;
    if (totalStock > 0) {
      result.inventory = {
        stock: {
          count: totalStock,
          tone: outOfStock > 0 || batchAlerts.expired.length > 0 ? 'danger' : 'warning',
          tooltipId: `${lowStock.length} stok kritis · ${totalBatch} alert batch`,
          tooltipEn: `${lowStock.length} low stock · ${totalBatch} batch alerts`,
        },
      };
    }
  }

  if (canAccessModule(role, 'crm')) {
    const summary = computeCrmPipelineSummary(
      state.crmLeads || [],
      state.crmActivities || [],
      referenceDate.toISOString().slice(0, 10)
    );
    const crmBadges: Record<string, ModuleBadgeInfo> = {};
    if (summary.newRfqInboxCount > 0) {
      crmBadges.inbox = {
        count: summary.newRfqInboxCount,
        tone: 'info',
        tooltipId: `${summary.newRfqInboxCount} RFQ baru menunggu kualifikasi`,
        tooltipEn: `${summary.newRfqInboxCount} new RFQs waiting triage`,
      };
    }
    if (summary.totalDueFollowUps > 0) {
      crmBadges.followups = {
        count: summary.totalDueFollowUps,
        tone: summary.overdueFollowUps > 0 ? 'danger' : 'warning',
        tooltipId: `${summary.overdueFollowUps} terlambat · ${summary.dueTodayFollowUps} hari ini`,
        tooltipEn: `${summary.overdueFollowUps} overdue · ${summary.dueTodayFollowUps} due today`,
      };
    }
    if (Object.keys(crmBadges).length > 0) {
      result.crm = crmBadges;
    }
  }

  if (canAccessModule(role, 'sales')) {
    const salesBadges: Record<string, ModuleBadgeInfo> = {};
    const draftSo = state.salesOrders.filter((so) => so.status === 'Draft').length;
    if (draftSo > 0) {
      salesBadges.orders = {
        count: draftSo,
        tone: 'info',
        tooltipId: `${draftSo} SO masih Draft`,
        tooltipEn: `${draftSo} draft SO`,
      };
    }
    const openQuotes = (state.salesQuotations || []).filter(
      (q) => q.status === 'Draft' || q.status === 'Sent'
    ).length;
    if (openQuotes > 0) {
      salesBadges.quotations = {
        count: openQuotes,
        tone: 'info',
        tooltipId: `${openQuotes} Quotation menunggu respon`,
        tooltipEn: `${openQuotes} open quotations`,
      };
    }
    if (Object.keys(salesBadges).length > 0) {
      result.sales = salesBadges;
    }
  }

  if (canAccessModule(role, 'purchasing')) {
    const pendingPo = state.purchaseOrders.filter((po) => po.status === 'Submitted').length;
    if (pendingPo > 0) {
      result.purchasing = {
        orders: {
          count: pendingPo,
          tone: 'warning',
          tooltipId: `${pendingPo} PO menunggu approval`,
          tooltipEn: `${pendingPo} PO awaiting approval`,
        },
      };
    }
  }

  if (canAccessModule(role, 'system')) {
    const sysBadges: Record<string, ModuleBadgeInfo> = {};
    const pendingApprovals = state.approvalRequests.filter(
      (req) => req.status === 'Pending' && canDecideApproval(role, req.requiredApproverRole)
    ).length;
    if (pendingApprovals > 0) {
      sysBadges.approvals = {
        count: pendingApprovals,
        tone: 'danger',
        tooltipId: `${pendingApprovals} approval menunggu keputusan Anda`,
        tooltipEn: `${pendingApprovals} approvals awaiting your decision`,
      };
    }
    if (unreadNotificationsCount > 0) {
      sysBadges.notifications = {
        count: unreadNotificationsCount,
        tone: 'warning',
        tooltipId: `${unreadNotificationsCount} notifikasi belum dibaca`,
        tooltipEn: `${unreadNotificationsCount} unread notifications`,
      };
    }
    if (Object.keys(sysBadges).length > 0) {
      result.system = sysBadges;
    }
  }

  return result;
}

const SUB_TAB_LABELS: Partial<Record<AppModule, Record<string, { id: string; en: string }>>> = {
  dashboard: {
    overview: { id: 'Ringkasan', en: 'Overview' },
    details: { id: 'Perlu Perhatian', en: 'Attention' },
    operations: { id: 'Perlu Perhatian', en: 'Attention' },
    analytics: { id: 'Perlu Perhatian', en: 'Attention' },
  },
  reports: {
    commercial: { id: 'Penjualan & Beli', en: 'Sales & Purchase' },
    sales: { id: 'Penjualan', en: 'Sales Report' },
    purchase: { id: 'Pembelian', en: 'Purchase Report' },
    inventory: { id: 'Persediaan', en: 'Inventory' },
    valuation: { id: 'Valuasi Stok', en: 'Stock Valuation' },
    movement: { id: 'Mutasi Stok', en: 'Stock Movement' },
    finance: { id: 'Keuangan & Pajak', en: 'Finance & Tax' },
    income_statement: { id: 'Laba Rugi', en: 'Income Statement' },
    monthly_performance: { id: 'Performa Bulanan', en: 'Monthly Performance' },
    aging: { id: 'Aging AP/AR', en: 'AP/AR Aging' },
    vat_reconciliation: { id: 'Rekonsiliasi PPN', en: 'VAT Reconciliation' },
    budget: { id: 'Anggaran', en: 'Budget' },
    budget_vs_actual: { id: 'Budget vs Realisasi', en: 'Budget vs Actual' },
  },
  master: {
    products: { id: 'Produk', en: 'Products' },
    partners: { id: 'Relasi', en: 'Partners' },
    suppliers: { id: 'Supplier', en: 'Suppliers' },
    customers: { id: 'Customer', en: 'Customers' },
    warehouses: { id: 'Gudang', en: 'Warehouses' },
    refs: { id: 'Referensi', en: 'References' },
    users: { id: 'User & Role', en: 'Users & Roles' },
  },
  purchasing: {
    orders: { id: 'Purchase Order', en: 'Purchase Orders' },
    rfq: { id: 'Vendor RFQ', en: 'Vendor RFQ' },
    returns: { id: 'Retur', en: 'Returns' },
    requisitions: { id: 'PR Internal', en: 'Requisitions' },
    'vendor-score': { id: 'Skor Supplier', en: 'Vendor Score' },
  },
  inventory: {
    stock: { id: 'Stok', en: 'Stock' },
    batches: { id: 'Batch & Expired', en: 'Batch & Expiry' },
    io: { id: 'Masuk / Keluar', en: 'In / Out' },
    gr: { id: 'Goods Receipt (PO)', en: 'Goods Receipt (PO)' },
    gi: { id: 'Goods Issue', en: 'Goods Issue' },
    'wms-do': { id: 'Surat Jalan Parsial', en: 'Partial Delivery' },
    ops: { id: 'Transfer & Opname', en: 'Transfer & Opname' },
    transfer: { id: 'Transfer Gudang', en: 'Warehouse Transfer' },
    opname: { id: 'Stock Opname', en: 'Stock Opname' },
    'wms-bins': { id: 'Rak / Bin & Picking', en: 'Bins & Picking' },
    valuation: { id: 'Kartu Stok & HPP', en: 'Stock Card & COGS' },
    'landed-cost': { id: 'Landed Cost', en: 'Landed Cost' },
    movements: { id: 'Riwayat', en: 'History' },
  },
  crm: {
    pipeline: { id: 'Pipeline', en: 'Pipeline' },
    inbox: { id: 'RFQ Inbox', en: 'RFQ Inbox' },
    followups: { id: 'Follow-Up', en: 'Follow-Up' },
    customers: { id: 'Customer 360°', en: 'Customer 360°' },
    analytics: { id: 'Analitik', en: 'Analytics' },
  },
  sales: {
    orders: { id: 'Sales Order', en: 'Sales Orders' },
    quotations: { id: 'Quotation', en: 'Quotations' },
    contracts: { id: 'Harga Kontrak', en: 'Contract Pricing' },
    returns: { id: 'Retur', en: 'Returns' },
    governance: { id: 'Tata Kelola', en: 'Governance' },
  },
  accounting: {
    invoices: { id: 'Hutang & Piutang', en: 'AP & AR' },
    aging: { id: 'Aging Report', en: 'Aging Report' },
    journals: { id: 'Jurnal', en: 'Journals' },
    ledger: { id: 'Buku Besar', en: 'General Ledger' },
    statements: { id: 'Neraca & Laporan', en: 'Financial Statements' },
    coa: { id: 'Daftar Akun', en: 'Chart of Accounts' },
    closing: { id: 'Tutup Buku', en: 'Period Close' },
    'tax-pro': { id: 'Pajak, Bank & Aset', en: 'Tax, Bank & Assets' },
  },
  hr: {
    employees: { id: 'Karyawan', en: 'Employees' },
    attendance: { id: 'Absensi', en: 'Attendance' },
    leaves: { id: 'Cuti & Izin', en: 'Leave Requests' },
    contracts: { id: 'Kontrak & Divisi', en: 'Contracts & Divisions' },
  },
  system: {
    approvals: { id: 'Approval', en: 'Approvals' },
    notifications: { id: 'Notifikasi', en: 'Notifications' },
    audit: { id: 'Audit Log', en: 'Audit Log' },
    company: { id: 'Pengaturan', en: 'Settings' },
  },
};

export function getSubTabLabel(
  module: AppModule,
  tabKey: string | undefined,
  lang: 'id' | 'en'
): string | null {
  if (!tabKey) return null;
  const entry = SUB_TAB_LABELS[module]?.[tabKey];
  if (!entry) return null;
  return lang === 'en' ? entry.en : entry.id;
}
