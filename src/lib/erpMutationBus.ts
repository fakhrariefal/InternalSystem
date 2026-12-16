export type ErpMutationTarget = string;

export type ServerPaginatedKey =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'purchaseOrders'
  | 'salesOrders'
  | 'salesQuotations'
  | 'vendorRfqs'
  | 'goodsReturns'
  | 'inventoryBatches'
  | 'stockMovements'
  | 'invoices'
  | 'journalEntries'
  | 'auditLogs'
  | 'goodsReceipts'
  | 'deliveryOrders'
  | 'landedCosts'
  | 'approvalRequests';

type MutationListener = (tables: Set<string>) => void;

const listeners = new Set<MutationListener>();

const COLLECTION_WATCHED_TABLES: Record<ServerPaginatedKey, readonly string[]> = {
  products: [
    'products',
    'stock_movements',
    'goods_receipts',
    'delivery_orders',
    'landed_costs',
    'inventory_cost_layers',
  ],
  suppliers: ['suppliers'],
  customers: ['customers'],
  purchaseOrders: [
    'purchase_orders',
    'purchase_order_logs',
    'approval_requests',
    'goods_receipts',
  ],
  salesOrders: [
    'sales_orders',
    'approval_requests',
    'delivery_orders',
    'invoices',
  ],
  salesQuotations: ['sales_quotations', 'sales_orders'],
  vendorRfqs: ['vendor_rfqs', 'purchase_orders'],
  goodsReturns: ['goods_returns'],
  inventoryBatches: [
    'inventory_batches',
    'stock_movements',
    'goods_receipts',
    'delivery_orders',
  ],
  stockMovements: [
    'stock_movements',
    'products',
    'goods_receipts',
    'delivery_orders',
    'goods_returns',
  ],
  invoices: [
    'invoices',
    'invoice_payments',
    'sales_orders',
    'purchase_orders',
  ],
  journalEntries: [
    'journal_entries',
    'invoices',
    'invoice_payments',
    'landed_costs',
    'goods_returns',
  ],
  auditLogs: ['audit_logs'],
  goodsReceipts: [
    'goods_receipts',
    'goods_receipt_items',
    'purchase_orders',
    'landed_costs',
  ],
  deliveryOrders: [
    'delivery_orders',
    'delivery_order_items',
    'sales_orders',
  ],
  landedCosts: ['landed_costs', 'landed_cost_allocations'],
  approvalRequests: ['approval_requests', 'purchase_orders', 'sales_orders'],
};

export function emitErpTableMutation(
  tables: ErpMutationTarget | readonly ErpMutationTarget[]
): void {
  const list = Array.isArray(tables) ? tables : [tables];
  const normalized = new Set(
    list.map((t) => String(t || '').trim()).filter(Boolean)
  );
  if (normalized.size === 0) return;

  for (const listener of Array.from(listeners)) {
    try {
      listener(normalized);
    } catch (err) {
      console.warn('[erpMutationBus] listener error:', err);
    }
  }
}

export function subscribeErpTableMutation(listener: MutationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWatchedTablesForCollection(
  collection: ServerPaginatedKey
): readonly string[] {
  return COLLECTION_WATCHED_TABLES[collection] || [];
}

export function doesMutationAffectCollection(
  collection: ServerPaginatedKey,
  mutatedTables: ReadonlySet<string>
): boolean {
  if (mutatedTables.has('*')) return true;
  const watched = getWatchedTablesForCollection(collection);
  for (const tbl of watched) {
    if (mutatedTables.has(tbl)) return true;
  }
  return false;
}

function parseIsoTimestampMs(val: unknown): number | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Overlays optimistic local updates onto cached server page rows without dropping
 * rows that only exist on server pages (e.g. page 2+ or beyond initial snapshot limit).
 * Local rows only override server rows when the local copy has a strictly newer `updatedAt`.
 */
export function reconcileServerItemsWithLocal<T>(
  serverItems: T[],
  localItems: T[]
): T[] {
  if (serverItems.length === 0 || localItems.length === 0) {
    return serverItems;
  }

  const localById = new Map<string, T>();
  for (const item of localItems) {
    const rec = item as Record<string, unknown> | null;
    const id = rec && typeof rec.id === 'string' ? rec.id : '';
    if (id) {
      localById.set(id, item);
    }
  }
  if (localById.size === 0) {
    return serverItems;
  }

  let changed = false;
  const merged = serverItems.map((serverItem) => {
    const serverRec = serverItem as Record<string, unknown> | null;
    const id = serverRec && typeof serverRec.id === 'string' ? serverRec.id : '';
    if (!id) return serverItem;
    const localItem = localById.get(id);
    if (!localItem) return serverItem;

    const localRec = localItem as Record<string, unknown>;
    const serverUpdatedMs = parseIsoTimestampMs(serverRec?.updatedAt);
    const localUpdatedMs = parseIsoTimestampMs(localRec?.updatedAt);

    if (localUpdatedMs !== null && (serverUpdatedMs === null || localUpdatedMs > serverUpdatedMs)) {
      changed = true;
      return localItem;
    }

    return serverItem;
  });

  return changed ? merged : serverItems;
}

/**
 * Picks the freshest record between a local state copy and a server-paginated copy
 * (e.g. for detail drawers that may open records from page 2+ or after optimistic updates).
 */
export function pickFresherRecordById<T extends { id: string; updatedAt?: string }>(
  id: string | null | undefined,
  localList: T[],
  serverList: T[]
): T | undefined {
  if (!id) return undefined;
  const localItem = localList.find((item) => item.id === id);
  const serverItem = serverList.find((item) => item.id === id);
  if (!localItem) return serverItem;
  if (!serverItem) return localItem;

  const localMs = parseIsoTimestampMs(localItem.updatedAt);
  const serverMs = parseIsoTimestampMs(serverItem.updatedAt);
  if (serverMs !== null && (localMs === null || serverMs > localMs)) {
    return serverItem;
  }
  return localItem;
}
