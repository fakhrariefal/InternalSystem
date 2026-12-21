import { isLowStockProduct } from './erpLogic';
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
    modules: ['accounting', 'system'],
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

export interface ModuleBadgeInfo {
  count: number;
  tone: 'info' | 'warning' | 'danger';
  tooltipId: string;
  tooltipEn: string;
}

export function getModuleBadges(
  state: Pick<
    ErpState,
    'purchaseOrders' | 'salesOrders' | 'products' | 'approvalRequests' | 'crmLeads' | 'crmActivities'
  >,
  role: UserRole | string | undefined
): Partial<Record<AppModule, ModuleBadgeInfo>> {
  const badges: Partial<Record<AppModule, ModuleBadgeInfo>> = {};

  if (canAccessModule(role, 'crm')) {
    const todayKey = new Date().toISOString().slice(0, 10);
    const newRfqCount = (state.crmLeads || []).filter(
      (lead) => lead.source === 'CATALOG_RFQ' && lead.stage === 'NEW'
    ).length;
    const dueFollowUpCount = (state.crmActivities || []).filter(
      (act) => !act.completed && act.followUpDate && act.followUpDate.slice(0, 10) <= todayKey
    ).length;
    const totalAttention = newRfqCount + dueFollowUpCount;
    if (totalAttention > 0) {
      badges.crm = {
        count: totalAttention,
        tone: dueFollowUpCount > 0 ? 'warning' : 'info',
        tooltipId: `${newRfqCount} RFQ baru & ${dueFollowUpCount} follow-up jatuh tempo`,
        tooltipEn: `${newRfqCount} new RFQs & ${dueFollowUpCount} due follow-ups`,
      };
    }
  }

  if (canAccessModule(role, 'purchasing')) {
    const pendingPoCount = state.purchaseOrders.filter((po) => po.status === 'Submitted').length;
    if (pendingPoCount > 0) {
      badges.purchasing = {
        count: pendingPoCount,
        tone: 'info',
        tooltipId: `${pendingPoCount} PO menunggu approval`,
        tooltipEn: `${pendingPoCount} PO awaiting approval`,
      };
    }
  }

  if (canAccessModule(role, 'sales')) {
    const draftSoCount = state.salesOrders.filter((so) => so.status === 'Draft').length;
    if (draftSoCount > 0) {
      badges.sales = {
        count: draftSoCount,
        tone: 'info',
        tooltipId: `${draftSoCount} SO masih Draft`,
        tooltipEn: `${draftSoCount} draft SO`,
      };
    }
  }

  if (canAccessModule(role, 'inventory')) {
    const lowStockCount = state.products.filter((p) => p.active !== false && isLowStockProduct(p)).length;
    if (lowStockCount > 0) {
      badges.inventory = {
        count: lowStockCount,
        tone: 'warning',
        tooltipId: `${lowStockCount} SKU stok kritis/habis`,
        tooltipEn: `${lowStockCount} low/out-of-stock SKUs`,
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

const SUB_TAB_LABELS: Partial<Record<AppModule, Record<string, { id: string; en: string }>>> = {
  dashboard: {
    overview: { id: 'Ringkasan', en: 'Overview' },
    details: { id: 'Detail Keuangan & Perhatian', en: 'Finance & Attention' },
    operations: { id: 'Detail Keuangan & Perhatian', en: 'Finance & Attention' },
    analytics: { id: 'Detail Keuangan & Perhatian', en: 'Finance & Attention' },
  },
  master: {
    products: { id: 'Produk', en: 'Products' },
    suppliers: { id: 'Supplier', en: 'Suppliers' },
    customers: { id: 'Customer', en: 'Customers' },
    warehouses: { id: 'Gudang', en: 'Warehouses' },
    refs: { id: 'Kategori, Brand & Satuan', en: 'Categories, Brands & UoM' },
    users: { id: 'User & Role', en: 'Users & Roles' },
  },
  purchasing: {
    orders: { id: 'Daftar PO', en: 'Purchase Orders' },
    rfq: { id: 'Vendor RFQ & Matrix', en: 'Vendor RFQ & Matrix' },
    returns: { id: 'Retur Pembelian', en: 'Purchase Returns' },
  },
  inventory: {
    stock: { id: 'Stok Real-Time', en: 'Real-Time Stock' },
    valuation: { id: 'Kartu Stok & HPP', en: 'Stock Card & COGS' },
    'landed-cost': { id: 'Landed Cost', en: 'Landed Cost' },
    gr: { id: 'Goods Receipt (PO)', en: 'Goods Receipt (PO)' },
    gi: { id: 'Goods Issue', en: 'Goods Issue' },
    transfer: { id: 'Transfer Gudang', en: 'Warehouse Transfer' },
    opname: { id: 'Stock Opname', en: 'Stock Opname' },
    batches: { id: 'Serial, Batch & Expired', en: 'Serial, Batch & Expiry' },
    movements: { id: 'Riwayat Mutasi', en: 'Movements' },
  },
  crm: {
    pipeline: { id: 'Pipeline & Deal', en: 'Pipeline & Deals' },
    inbox: { id: 'RFQ Inbox', en: 'RFQ Inbox' },
    followups: { id: 'Jadwal Follow-Up', en: 'Follow-Up Queue' },
    customers: { id: 'Customer 360°', en: 'Customer 360°' },
    analytics: { id: 'Analitik Win/Loss', en: 'Win/Loss Analytics' },
  },
  sales: {
    orders: { id: 'Daftar SO', en: 'Sales Orders' },
    quotations: { id: 'Penawaran / Quotation', en: 'Quotations' },
    contracts: { id: 'Harga Kontrak Buyer', en: 'Buyer Contract Pricing' },
    returns: { id: 'Retur Penjualan', en: 'Sales Returns' },
  },
  accounting: {
    ledger: { id: 'Buku Besar', en: 'General Ledger' },
    journals: { id: 'Jurnal Umum', en: 'Journal Entries' },
    statements: { id: 'Neraca & Laporan', en: 'Financial Statements' },
    coa: { id: 'Daftar Akun', en: 'Chart of Accounts' },
    invoices: { id: 'Hutang & Piutang', en: 'AP & AR' },
    aging: { id: 'Aging Report', en: 'Aging Report' },
    closing: { id: 'Posting Periods & Tutup Buku', en: 'Posting Periods & Close' },
  },
  system: {
    approvals: { id: 'Approval Center', en: 'Approval Center' },
    audit: { id: 'Audit Log', en: 'Audit Log' },
    notifications: { id: 'Notifikasi & Follow-Up', en: 'Notifications & Follow-Up' },
    company: { id: 'Pengaturan Perusahaan', en: 'Company Settings' },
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
