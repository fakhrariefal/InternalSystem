import { getTotalProductStock, isStockRequiredProduct } from './erpLogic';
import type {
  AppNotification,
  PoStatus,
  Product,
  SoStatus,
  UserRole,
} from './types';

export const STOCK_ALERT_ROLES: UserRole[] = [
  'Purchasing',
  'Warehouse',
  'Manager',
  'Direktur',
];

export const PO_INFO_ROLES: UserRole[] = [
  'Purchasing',
  'Warehouse',
  'Finance',
  'Manager',
  'Direktur',
];

export interface StockAlertSubject {
  afterProduct: Product;
  beforeProduct?: Product;
  warehouseId?: string;
  warehouseName?: string;
}

export function buildPoCreatedNotification(params: {
  id: string;
  poNumber: string;
  supplierName: string;
  totalAmountIdr: number;
  status: PoStatus;
  requiredApproverRole: 'Manager' | 'Direktur';
  actorName: string;
  sourceLabel?: string;
  createdAt: string;
}): AppNotification {
  const formattedIdr = Math.round(params.totalAmountIdr).toLocaleString('id-ID');
  if (params.status === 'Submitted') {
    return {
      id: params.id,
      title: `Persetujuan PO ${params.poNumber}`,
      message: `${params.actorName} mengajukan ${params.poNumber} (${params.supplierName}) senilai Rp ${formattedIdr} untuk persetujuan ${params.requiredApproverRole}.`,
      severity: params.requiredApproverRole === 'Direktur' ? 'warning' : 'info',
      targetRoles:
        params.requiredApproverRole === 'Direktur'
          ? ['Direktur']
          : ['Manager', 'Direktur'],
      readBy: [],
      linkModule: 'system',
      createdAt: params.createdAt,
    };
  }

  return {
    id: params.id,
    title: `Draft PO Baru ${params.poNumber}`,
    message: `${params.actorName} membuat draft ${params.poNumber} (${params.supplierName}) senilai Rp ${formattedIdr}${params.sourceLabel ? ` via ${params.sourceLabel}` : ''}. Ajukan approval bila siap diproses.`,
    severity: 'info',
    targetRoles: ['Purchasing', 'Manager', 'Direktur'],
    readBy: [],
    linkModule: 'purchasing',
    createdAt: params.createdAt,
  };
}

export function buildPoTransitionNotification(params: {
  id: string;
  poNumber: string;
  supplierName: string;
  warehouseName: string;
  totalAmountIdr: number;
  nextStatus: PoStatus;
  requiredApproverRole: 'Manager' | 'Direktur';
  actorName: string;
  actorRole: UserRole;
  note?: string;
  apInvoiceNumber?: string;
  createdAt: string;
}): AppNotification | null {
  const formattedIdr = Math.round(params.totalAmountIdr).toLocaleString('id-ID');
  switch (params.nextStatus) {
    case 'Submitted':
      return {
        id: params.id,
        title: `Persetujuan PO ${params.poNumber}`,
        message: `${params.actorName} (${params.actorRole}) mengajukan ${params.poNumber} (${params.supplierName}) senilai Rp ${formattedIdr} untuk persetujuan ${params.requiredApproverRole}.`,
        severity: params.requiredApproverRole === 'Direktur' ? 'warning' : 'info',
        targetRoles:
          params.requiredApproverRole === 'Direktur'
            ? ['Direktur']
            : ['Manager', 'Direktur'],
        readBy: [],
        linkModule: 'system',
        createdAt: params.createdAt,
      };
    case 'Approved by Manager':
      return {
        id: params.id,
        title: `PO ${params.poNumber} Disetujui`,
        message: `${params.poNumber} (${params.supplierName}) senilai Rp ${formattedIdr} disetujui oleh ${params.actorName} (${params.actorRole}) dan siap dipesan ke supplier.`,
        severity: 'info',
        targetRoles: [...PO_INFO_ROLES],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: params.createdAt,
      };
    case 'Ordered':
      return {
        id: params.id,
        title: `PO ${params.poNumber} Dipesan (Ordered)`,
        message: `${params.actorName} menandai ${params.poNumber} (${params.supplierName}) berstatus Ordered menuju ${params.warehouseName}. Tim Warehouse dapat bersiap menerima barang (GRPO).`,
        severity: 'info',
        targetRoles: ['Warehouse', 'Purchasing', 'Finance', 'Manager', 'Direktur'],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: params.createdAt,
      };
    case 'Partially Received':
    case 'Fully Received':
      return {
        id: params.id,
        title: `Penerimaan Barang ${params.poNumber} (${params.nextStatus})`,
        message: `Goods Receipt ${params.poNumber} (${params.supplierName}) di ${params.warehouseName} diposting oleh ${params.actorName}${params.apInvoiceNumber ? ` · AP ${params.apInvoiceNumber}` : ''}.`,
        severity: 'info',
        targetRoles: [...PO_INFO_ROLES],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: params.createdAt,
      };
    case 'Closed':
      return {
        id: params.id,
        title: `PO ${params.poNumber} Ditutup (Closed)`,
        message: `${params.poNumber} (${params.supplierName}) ditutup oleh ${params.actorName}${params.apInvoiceNumber ? ` beserta invoice ${params.apInvoiceNumber}` : ''}.`,
        severity: 'info',
        targetRoles: [...PO_INFO_ROLES],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: params.createdAt,
      };
    case 'Cancelled':
      return {
        id: params.id,
        title: `PO ${params.poNumber} Dibatalkan`,
        message: `${params.poNumber} (${params.supplierName}) dibatalkan oleh ${params.actorName}.${params.note ? ` Alasan: ${params.note}` : ''}`,
        severity: 'warning',
        targetRoles: [...PO_INFO_ROLES],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: params.createdAt,
      };
    default:
      return null;
  }
}

export function buildSoTransitionNotification(params: {
  id: string;
  soNumber: string;
  customerName: string;
  warehouseName: string;
  nextStatus: SoStatus;
  actorName: string;
  invoiceNumber?: string;
  createdAt: string;
}): AppNotification | null {
  switch (params.nextStatus) {
    case 'Confirmed':
      return {
        id: params.id,
        title: `SO ${params.soNumber} Dikonfirmasi`,
        message: `${params.soNumber} (${params.customerName}) dikonfirmasi oleh ${params.actorName}. Tim Warehouse dapat memproses pengiriman dari ${params.warehouseName}.`,
        severity: 'info',
        targetRoles: ['Warehouse', 'Sales', 'Manager', 'Direktur'],
        readBy: [],
        linkModule: 'sales',
        createdAt: params.createdAt,
      };
    case 'Invoiced':
      return {
        id: params.id,
        title: `Invoice AR ${params.soNumber} Terbit`,
        message: `${params.actorName} menerbitkan tagihan ${params.invoiceNumber || 'AR'} untuk ${params.soNumber} (${params.customerName}).`,
        severity: 'info',
        targetRoles: ['Finance', 'Sales', 'Manager', 'Direktur'],
        readBy: [],
        linkModule: 'accounting',
        createdAt: params.createdAt,
      };
    case 'Cancelled':
      return {
        id: params.id,
        title: `SO ${params.soNumber} Dibatalkan`,
        message: `${params.soNumber} (${params.customerName}) dibatalkan oleh ${params.actorName}.`,
        severity: 'warning',
        targetRoles: ['Warehouse', 'Sales', 'Finance', 'Manager', 'Direktur'],
        readBy: [],
        linkModule: 'sales',
        createdAt: params.createdAt,
      };
    default:
      return null;
  }
}

function hasUnreadMatchingAlert(
  existing: AppNotification[],
  kindPrefix: string,
  sku: string,
  productName: string,
  exactQtyMarker?: string
): boolean {
  const skuUpper = sku.trim().toUpperCase();
  const nameLower = productName.trim().toLowerCase();
  return existing.some((n) => {
    if ((n.readBy || []).length > 0) return false;
    if (!n.title.startsWith(kindPrefix)) return false;
    const matchesProduct =
      (skuUpper && n.message.toUpperCase().includes(skuUpper)) ||
      (nameLower && n.title.toLowerCase().includes(nameLower));
    if (!matchesProduct) return false;
    if (!exactQtyMarker) return true;
    return n.message.includes(exactQtyMarker);
  });
}

const STOCK_ALERT_TITLE_PREFIXES = [
  'Stok Habis (0):',
  'Stok Menipis:',
  'Stok Kritis:',
  'Stok Gudang Habis',
];

export function removeProductStockAlertNotifications(
  notifications: AppNotification[],
  product: Pick<Product, 'sku' | 'name'>,
  previousProduct?: Pick<Product, 'sku' | 'name'>
): AppNotification[] {
  const candidateSkus = Array.from(
    new Set(
      [product.sku, previousProduct?.sku]
        .map((s) => (s || '').trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const candidateNames = Array.from(
    new Set(
      [product.name, previousProduct?.name]
        .map((n) => (n || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );

  return notifications.filter((n) => {
    const isStockAlert = STOCK_ALERT_TITLE_PREFIXES.some((p) => n.title.startsWith(p));
    if (!isStockAlert) return true;

    const titleLower = n.title.toLowerCase();
    const messageUpper = n.message.toUpperCase();
    const titleUpper = n.title.toUpperCase();
    const colonIdx = n.title.indexOf(':');
    const titleSubject = colonIdx >= 0 ? n.title.slice(colonIdx + 1).trim().toLowerCase() : '';

    const matchesSku = candidateSkus.some(
      (sku) => messageUpper.includes(sku) || titleUpper.includes(sku)
    );
    const matchesName = candidateNames.some(
      (name) =>
        titleLower.includes(name) ||
        (titleSubject.length >= 6 && (name.includes(titleSubject) || titleSubject.includes(name)))
    );
    return !(matchesSku || matchesName);
  });
}

export function evaluateStockAlertNotifications(params: {
  subjects: StockAlertSubject[];
  existingNotifications: AppNotification[];
  makeId: (prefix?: string) => string;
  nowIso: string;
}): AppNotification[] {
  const generated: AppNotification[] = [];
  const pool = [...params.existingNotifications];

  for (const subj of params.subjects) {
    const prod = subj.afterProduct;
    if (!prod || !isStockRequiredProduct(prod)) continue;

    const afterTotal = getTotalProductStock(prod);
    const beforeTotal = subj.beforeProduct
      ? getTotalProductStock(subj.beforeProduct)
      : afterTotal;
    const minStock = Math.max(0, Number(prod.minStock) || 0);
    const prevMinStock = subj.beforeProduct
      ? Math.max(0, Number(subj.beforeProduct.minStock) || 0)
      : minStock;

    const whId = subj.warehouseId;
    const afterWhQty = whId ? Number(prod.warehouseStocks?.[whId] ?? 0) : afterTotal;
    const beforeWhQty =
      whId && subj.beforeProduct
        ? Number(subj.beforeProduct.warehouseStocks?.[whId] ?? 0)
        : afterWhQty;

    const isNewRecord = !subj.beforeProduct;
    const totalDecreased = afterTotal < beforeTotal;
    const minRaised = minStock > prevMinStock;
    const whDroppedToZero = Boolean(whId && beforeWhQty > 0 && afterWhQty <= 0);

    if (afterTotal <= 0 && (isNewRecord || totalDecreased || beforeTotal > 0)) {
      if (!hasUnreadMatchingAlert(pool, 'Stok Habis (0):', prod.sku, prod.name)) {
        const notif: AppNotification = {
          id: params.makeId('ntf'),
          title: `Stok Habis (0): ${prod.name}`,
          message: `Stok total SKU ${prod.sku} habis (0 ${prod.uomCode}). Segera buat Purchase Order atau jalankan MRP Wizard untuk restock.`,
          severity: 'critical',
          targetRoles: [...STOCK_ALERT_ROLES],
          readBy: [],
          linkModule: 'inventory',
          createdAt: params.nowIso,
        };
        generated.push(notif);
        pool.unshift(notif);
      }
      continue;
    }

    if (
      minStock > 0 &&
      afterTotal > 0 &&
      afterTotal <= minStock &&
      (isNewRecord || totalDecreased || minRaised || beforeTotal > minStock)
    ) {
      const qtyMarker = `tersisa ${afterTotal} ${prod.uomCode}`;
      if (
        !hasUnreadMatchingAlert(
          pool,
          'Stok Menipis:',
          prod.sku,
          prod.name,
          qtyMarker
        )
      ) {
        const notif: AppNotification = {
          id: params.makeId('ntf'),
          title: `Stok Menipis: ${prod.name}`,
          message: `Total stok SKU ${prod.sku} tersisa ${afterTotal} ${prod.uomCode} (batas minimum ${minStock} ${prod.uomCode}). Segera ajukan restock PO.`,
          severity: 'warning',
          targetRoles: [...STOCK_ALERT_ROLES],
          readBy: [],
          linkModule: 'inventory',
          createdAt: params.nowIso,
        };
        generated.push(notif);
        pool.unshift(notif);
      }
    }

    if (whDroppedToZero && whId) {
      const whLabel = subj.warehouseName || whId;
      const prefix = `Stok Gudang Habis (${whLabel}):`;
      if (!hasUnreadMatchingAlert(pool, prefix, prod.sku, prod.name)) {
        const notif: AppNotification = {
          id: params.makeId('ntf'),
          title: `${prefix} ${prod.name}`,
          message: `Stok SKU ${prod.sku} di ${whLabel} habis (0 ${prod.uomCode}). Total stok di gudang lain tersisa ${afterTotal} ${prod.uomCode}.`,
          severity: 'warning',
          targetRoles: [...STOCK_ALERT_ROLES],
          readBy: [],
          linkModule: 'inventory',
          createdAt: params.nowIso,
        };
        generated.push(notif);
        pool.unshift(notif);
      }
    }
  }

  return generated;
}
