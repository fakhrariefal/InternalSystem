import {
  type DeliveryOrder,
  type GoodsReceipt,
  type InventoryBatch,
  type InventoryCostLayer,
  type InventoryValuationMethod,
  type LandedCost,
  type LandedCostAllocation,
  type LandedCostAllocationMethod,
  type Product,
  type StockMovement,
  type Warehouse,
} from '../../../models/types';
import { convertToIdr, formatCurrency } from '../../../models/erpShared';

export function getTotalProductStock(product: Product): number {
  return Object.values(product.warehouseStocks || {}).reduce(
    (sum, qty) => sum + (Number(qty) || 0),
    0
  );
}

export function isStockRequiredProduct(
  product: Pick<Product, 'isService' | 'stockPolicy'>
): boolean {
  return !product.isService && product.stockPolicy !== 'NON_STOCK';
}

export function isIndentNonStockProduct(
  product: Pick<Product, 'isService' | 'stockPolicy'>
): boolean {
  return !product.isService && product.stockPolicy === 'NON_STOCK';
}

export function getProductLeadTimeDays(
  product: Pick<Product, 'leadTimeDays'>,
  fallbackDays: number = 7
): number {
  if (
    product.leadTimeDays !== undefined &&
    product.leadTimeDays !== null &&
    Number.isFinite(Number(product.leadTimeDays)) &&
    Number(product.leadTimeDays) >= 0
  ) {
    return Math.round(Number(product.leadTimeDays));
  }
  return fallbackDays;
}

export function isLowStockProduct(product: Product): boolean {
  if (!isStockRequiredProduct(product)) return false;
  return product.active && getTotalProductStock(product) <= product.minStock;
}

export function calculateTotalStockValueIdr(
  products: Product[],
  usdToIdrRate: number
): number {
  return products.reduce((total, product) => {
    if (product.isService) return total;
    const qty = getTotalProductStock(product);
    const unitCostIdr = convertToIdr(product.buyPrice, product.currency, usdToIdrRate);
    return total + qty * unitCostIdr;
  }, 0);
}

export interface BatchAlertsSummary {
  expired: InventoryBatch[];
  expiringSoon: InventoryBatch[];
  warrantyExpiringSoon: InventoryBatch[];
}

export function computeBatchAlerts(
  batches: InventoryBatch[],
  referenceDate: Date = new Date(),
  windowDays: number = 60
): BatchAlertsSummary {
  const refDay = referenceDate.toISOString().slice(0, 10);
  const windowLimit = new Date(referenceDate.getTime() + windowDays * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const activeBatches = batches.filter((b) => b.qty > 0 && b.status !== 'Depleted');
  const expired: InventoryBatch[] = [];
  const expiringSoon: InventoryBatch[] = [];
  const warrantyExpiringSoon: InventoryBatch[] = [];

  activeBatches.forEach((b) => {
    if (b.status === 'Expired' || (b.expiryDate && b.expiryDate <= refDay)) {
      expired.push(b);
    } else if (b.expiryDate && b.expiryDate > refDay && b.expiryDate <= windowLimit) {
      expiringSoon.push(b);
    }

    if (b.warrantyUntil && b.warrantyUntil >= refDay && b.warrantyUntil <= windowLimit) {
      warrantyExpiringSoon.push(b);
    }
  });

  return { expired, expiringSoon, warrantyExpiringSoon };
}

export function applyGrpoStockDelta(products: Product[], grpo: GoodsReceipt): Product[] {
  if (!grpo.warehouseId) return products;
  const whId = grpo.warehouseId;
  const deltaByProd = new Map<string, number>();

  for (const item of grpo.items || []) {
    if (item.isService || !item.productId) continue;
    const qty = Math.max(0, Number(item.receivedQty) || 0);
    if (qty > 0) {
      deltaByProd.set(item.productId, (deltaByProd.get(item.productId) || 0) + qty);
    }
  }

  return products.map((p) => {
    if (p.isService) return p;
    const delta = deltaByProd.get(p.id);
    if (!delta) return p;
    const current = Number(p.warehouseStocks?.[whId] || 0);
    return {
      ...p,
      warehouseStocks: {
        ...p.warehouseStocks,
        [whId]: Math.round((current + delta) * 100) / 100,
      },
    };
  });
}

export function applyDeliveryOrderStockDelta(
  products: Product[],
  deliveryOrder: DeliveryOrder
): Product[] {
  if (!deliveryOrder.warehouseId) return products;
  const whId = deliveryOrder.warehouseId;
  const deltaByProd = new Map<string, number>();

  for (const item of deliveryOrder.items || []) {
    if (item.isService || !item.productId) continue;
    const qty = Math.max(0, Number(item.deliveredQty) || 0);
    if (qty > 0) {
      deltaByProd.set(item.productId, (deltaByProd.get(item.productId) || 0) + qty);
    }
  }

  return products.map((p) => {
    if (p.isService) return p;
    const delta = deltaByProd.get(p.id);
    if (!delta) return p;
    const current = Number(p.warehouseStocks?.[whId] || 0);
    return {
      ...p,
      warehouseStocks: {
        ...p.warehouseStocks,
        [whId]: Math.max(0, Math.round((current - delta) * 100) / 100),
      },
    };
  });
}

// ============================================================================
// SAP BUSINESS ONE INVENTORY VALUATION (FIFO / MOVING AVG) & LANDED COST (TAHAP 3)
// ============================================================================

export interface LandedCostAllocationInputItem {
  goodsReceiptItemId?: string | null;
  productId?: string | null;
  sku: string;
  productName: string;
  warehouseId?: string | null;
  qty: number;
  baseUnitCostIdr: number;
  unitWeightKg?: number;
  existingLandedCostIdr?: number;
  isService?: boolean;
}

export function allocateLandedCostProportionally(params: {
  landedCostId?: string;
  items: LandedCostAllocationInputItem[];
  totalLandedCostIdr: number;
  method: LandedCostAllocationMethod;
}): {
  allocations: LandedCostAllocation[];
  totalAllocatedIdr: number;
} {
  const landedCostId = params.landedCostId || 'lc_preview';
  const totalCostIdr = Math.round(Math.max(0, Number(params.totalLandedCostIdr) || 0) * 100) / 100;
  const physicalItems = params.items.filter((it) => !it.isService && (Number(it.qty) || 0) > 0);

  if (physicalItems.length === 0 || totalCostIdr <= 0) {
    return { allocations: [], totalAllocatedIdr: 0 };
  }

  const enriched = physicalItems.map((it) => {
    const qty = Math.max(0, Number(it.qty) || 0);
    const baseUnitCostIdr = Math.max(0, Number(it.baseUnitCostIdr) || 0);
    const baseValueIdr = Math.round(qty * baseUnitCostIdr * 100) / 100;
    const unitWeightKg = Math.max(0.0001, Number(it.unitWeightKg) || 1);
    const weightKg = Math.round(qty * unitWeightKg * 10000) / 10000;
    const basisValue =
      params.method === 'WEIGHT'
        ? weightKg
        : params.method === 'QTY'
          ? qty
          : Math.max(baseValueIdr, 1);
    return {
      it,
      qty,
      baseUnitCostIdr,
      baseValueIdr,
      weightKg,
      basisValue,
    };
  });

  const totalBasis = enriched.reduce((sum, row) => sum + row.basisValue, 0);
  if (totalBasis <= 0) {
    return { allocations: [], totalAllocatedIdr: 0 };
  }

  let runningAllocated = 0;
  const allocations: LandedCostAllocation[] = enriched.map((row, idx) => {
    const ratio = Math.round((row.basisValue / totalBasis) * 1_000_000) / 1_000_000;
    const allocatedCostIdr =
      idx === enriched.length - 1
        ? Math.round((totalCostIdr - runningAllocated) * 100) / 100
        : Math.round(totalCostIdr * (row.basisValue / totalBasis) * 100) / 100;
    runningAllocated = Math.round((runningAllocated + allocatedCostIdr) * 100) / 100;

    const priorLandedPerUnit =
      row.qty > 0 ? Math.max(0, Number(row.it.existingLandedCostIdr) || 0) / row.qty : 0;
    const allocatedUnitCostIdr = Math.round((allocatedCostIdr / row.qty) * 100) / 100;
    const newUnitCostIdr =
      Math.round((row.baseUnitCostIdr + priorLandedPerUnit + allocatedUnitCostIdr) * 100) / 100;

    return {
      id: `lca_${landedCostId}_${idx + 1}`,
      landedCostId,
      goodsReceiptItemId: row.it.goodsReceiptItemId ?? null,
      productId: row.it.productId ?? null,
      sku: row.it.sku,
      productName: row.it.productName,
      warehouseId: row.it.warehouseId ?? null,
      qty: row.qty,
      baseValueIdr: row.baseValueIdr,
      weightKg: row.weightKg,
      allocationBasisValue: row.basisValue,
      allocationRatio: ratio,
      allocatedCostIdr,
      allocatedUnitCostIdr,
      newUnitCostIdr,
    };
  });

  return {
    allocations,
    totalAllocatedIdr: Math.round(allocations.reduce((s, a) => s + a.allocatedCostIdr, 0) * 100) / 100,
  };
}

export function createCostLayerFromGrpoItem(params: {
  id: string;
  product: Product;
  warehouseId: string;
  warehouseName?: string;
  goodsReceiptId?: string | null;
  goodsReceiptItemId?: string | null;
  sourceDocumentNumber: string;
  layerDate: string;
  qty: number;
  baseUnitCostIdr: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
}): InventoryCostLayer {
  const now = params.createdAt || new Date().toISOString();
  const unitCostIdr = Math.round(Math.max(0, params.baseUnitCostIdr) * 100) / 100;
  const qty = Math.max(0, Number(params.qty) || 0);
  return {
    id: params.id,
    productId: params.product.id,
    productSku: params.product.sku,
    productName: params.product.name,
    warehouseId: params.warehouseId,
    warehouseName: params.warehouseName,
    goodsReceiptId: params.goodsReceiptId ?? null,
    goodsReceiptItemId: params.goodsReceiptItemId ?? null,
    sourceType: 'GRPO',
    sourceDocumentNumber: params.sourceDocumentNumber,
    layerDate: params.layerDate,
    valuationMethod: params.product.valuationMethod || 'MOVING_AVERAGE',
    initialQty: qty,
    remainingQty: qty,
    baseUnitCostIdr: unitCostIdr,
    landedUnitCostIdr: 0,
    unitCostIdr,
    totalCostIdr: Math.round(qty * unitCostIdr * 100) / 100,
    batchNumber: params.batchNumber,
    serialNumber: params.serialNumber,
    expiryDate: params.expiryDate,
    notes: params.notes,
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export function recalculateProductMovingAvgCostIdr(params: {
  product: Product;
  costLayers: InventoryCostLayer[];
  usdToIdrRate: number;
  warehouseId?: string;
}): number {
  const { product, costLayers, usdToIdrRate, warehouseId } = params;
  const active = costLayers.filter(
    (l) =>
      l.productId === product.id &&
      (!warehouseId || warehouseId === 'ALL' || l.warehouseId === warehouseId) &&
      l.remainingQty > 0
  );
  const qty = active.reduce((s, l) => s + l.remainingQty, 0);
  const val = active.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
  if (qty > 0) {
    return Math.round((val / qty) * 100) / 100;
  }
  return (
    Number(product.movingAvgCostIdr) ||
    convertToIdr(product.buyPrice, product.currency, usdToIdrRate)
  );
}

export function applyLandedCostToLayers(params: {
  layers: InventoryCostLayer[];
  allocations: LandedCostAllocation[];
  goodsReceiptId: string;
  landedCostNumber: string;
  updatedAt?: string;
}): {
  updatedLayers: InventoryCostLayer[];
  inventoryCapitalizedIdr: number;
  cogsAdjustedIdr: number;
} {
  const { layers, allocations, goodsReceiptId, landedCostNumber } = params;
  const now = params.updatedAt || new Date().toISOString();
  let inventoryCapitalizedIdr = 0;
  let totalAllocatedIdr = 0;

  const nextLayers = layers.map((layer) => ({ ...layer }));

  for (const alloc of allocations) {
    totalAllocatedIdr += alloc.allocatedCostIdr;
    const matchedLayer =
      nextLayers.find(
        (l) =>
          (alloc.goodsReceiptItemId && l.goodsReceiptItemId === alloc.goodsReceiptItemId) ||
          (l.goodsReceiptId === goodsReceiptId &&
            alloc.productId &&
            l.productId === alloc.productId)
      ) ||
      nextLayers.find(
        (l) =>
          alloc.productId &&
          l.productId === alloc.productId &&
          (!alloc.warehouseId || l.warehouseId === alloc.warehouseId)
      );

    if (matchedLayer) {
      const remRatio =
        matchedLayer.initialQty > 0
          ? Math.min(1, Math.max(0, matchedLayer.remainingQty / matchedLayer.initialQty))
          : 1;
      const invPart = Math.round(alloc.allocatedCostIdr * remRatio * 100) / 100;
      inventoryCapitalizedIdr = Math.round((inventoryCapitalizedIdr + invPart) * 100) / 100;

      const addUnit = alloc.allocatedUnitCostIdr;
      matchedLayer.landedUnitCostIdr =
        Math.round((matchedLayer.landedUnitCostIdr + addUnit) * 100) / 100;
      matchedLayer.unitCostIdr =
        Math.round((matchedLayer.unitCostIdr + addUnit) * 100) / 100;
      matchedLayer.totalCostIdr =
        Math.round(matchedLayer.remainingQty * matchedLayer.unitCostIdr * 100) / 100;
      matchedLayer.notes = `${matchedLayer.notes ? `${matchedLayer.notes} | ` : ''}+${landedCostNumber}`;
      matchedLayer.updatedAt = now;
    } else {
      inventoryCapitalizedIdr =
        Math.round((inventoryCapitalizedIdr + alloc.allocatedCostIdr) * 100) / 100;
    }
  }

  const cogsAdjustedIdr = Math.max(
    0,
    Math.round((totalAllocatedIdr - inventoryCapitalizedIdr) * 100) / 100
  );

  return {
    updatedLayers: nextLayers,
    inventoryCapitalizedIdr,
    cogsAdjustedIdr,
  };
}

export function consumeInventoryCostLayers(params: {
  layers: InventoryCostLayer[];
  productId: string;
  warehouseId: string;
  qty: number;
  valuationMethod?: InventoryValuationMethod;
  fallbackUnitCostIdr: number;
  preferredBatchNumber?: string;
  updatedAt?: string;
}): {
  updatedLayers: InventoryCostLayer[];
  unitCogsIdr: number;
  totalCogsIdr: number;
  layersConsumed: number;
  resolvedBatchNumber: string;
  resolvedSerialNumber: string;
} {
  const {
    layers,
    productId,
    warehouseId,
    qty,
    valuationMethod = 'MOVING_AVERAGE',
    fallbackUnitCostIdr,
    preferredBatchNumber,
  } = params;
  const now = params.updatedAt || new Date().toISOString();
  let needed = Math.max(0, Number(qty) || 0);

  if (needed <= 0) {
    return {
      updatedLayers: layers,
      unitCogsIdr: fallbackUnitCostIdr,
      totalCogsIdr: 0,
      layersConsumed: 0,
      resolvedBatchNumber: '',
      resolvedSerialNumber: '',
    };
  }

  const nextLayers = layers.map((l) => ({ ...l }));
  const eligible = nextLayers
    .filter(
      (l) => l.productId === productId && l.warehouseId === warehouseId && l.remainingQty > 0
    )
    .sort((a, b) => {
      if (preferredBatchNumber) {
        const aMatch = a.batchNumber === preferredBatchNumber ? 0 : 1;
        const bMatch = b.batchNumber === preferredBatchNumber ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
      }
      const dateCmp = (a.layerDate || '').localeCompare(b.layerDate || '');
      if (dateCmp !== 0) return dateCmp;
      const createdCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (createdCmp !== 0) return createdCmp;
      return a.id.localeCompare(b.id);
    });

  const whRemainingQty = eligible.reduce((s, l) => s + l.remainingQty, 0);
  const whRemainingVal = eligible.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
  const movingAvgUnitIdr =
    valuationMethod === 'MOVING_AVERAGE' && whRemainingQty > 0
      ? Math.round((whRemainingVal / whRemainingQty) * 100) / 100
      : 0;

  let consumedQty = 0;
  let totalCogsIdr = 0;
  let layersConsumed = 0;
  let firstBatch = '';
  let firstSerial = '';

  for (const layer of eligible) {
    if (needed <= 0.0001) break;
    const take = Math.min(needed, layer.remainingQty);
    if (take <= 0) continue;

    layer.remainingQty = Math.round(Math.max(0, layer.remainingQty - take) * 100) / 100;
    layer.totalCostIdr = Math.round(layer.remainingQty * layer.unitCostIdr * 100) / 100;
    layer.updatedAt = now;

    const unitCost =
      valuationMethod === 'MOVING_AVERAGE' && movingAvgUnitIdr > 0
        ? movingAvgUnitIdr
        : layer.unitCostIdr || fallbackUnitCostIdr;

    totalCogsIdr = Math.round((totalCogsIdr + take * unitCost) * 100) / 100;
    consumedQty += take;
    needed -= take;
    layersConsumed += 1;

    if (!firstBatch && layer.batchNumber) firstBatch = layer.batchNumber;
    if (!firstSerial && layer.serialNumber) firstSerial = layer.serialNumber;
  }

  if (needed > 0.0001) {
    totalCogsIdr = Math.round((totalCogsIdr + needed * fallbackUnitCostIdr) * 100) / 100;
    consumedQty += needed;
  }

  const unitCogsIdr =
    consumedQty > 0 ? Math.round((totalCogsIdr / consumedQty) * 100) / 100 : fallbackUnitCostIdr;

  return {
    updatedLayers: nextLayers,
    unitCogsIdr,
    totalCogsIdr,
    layersConsumed,
    resolvedBatchNumber: preferredBatchNumber || firstBatch,
    resolvedSerialNumber: firstSerial,
  };
}

export interface ProductWarehouseValuationSummary {
  productId: string;
  sku: string;
  productName: string;
  valuationMethod: InventoryValuationMethod;
  onHandQty: number;
  layeredQty: number;
  movingAvgUnitCostIdr: number;
  fifoNextUnitCostIdr: number;
  totalLandedCostIdr: number;
  totalInventoryValueIdr: number;
  activeLayersCount: number;
}

export function computeProductValuationSummary(params: {
  products: Product[];
  costLayers: InventoryCostLayer[];
  usdToIdrRate: number;
  warehouseId?: string;
}): ProductWarehouseValuationSummary[] {
  const { products, costLayers, usdToIdrRate, warehouseId } = params;
  const physicalProducts = products.filter((p) => !p.isService);

  return physicalProducts.map((prod) => {
    const onHandQty =
      !warehouseId || warehouseId === 'ALL'
        ? getTotalProductStock(prod)
        : Number(prod.warehouseStocks?.[warehouseId] ?? 0);

    const activeLayers = costLayers
      .filter(
        (l) =>
          l.productId === prod.id &&
          (!warehouseId || warehouseId === 'ALL' || l.warehouseId === warehouseId) &&
          l.remainingQty > 0
      )
      .sort((a, b) => (a.layerDate || '').localeCompare(b.layerDate || ''));

    const layeredQty = activeLayers.reduce((s, l) => s + l.remainingQty, 0);
    const layeredVal = activeLayers.reduce((s, l) => s + l.remainingQty * l.unitCostIdr, 0);
    const totalLanded = activeLayers.reduce(
      (s, l) => s + l.remainingQty * (Number(l.landedUnitCostIdr) || 0),
      0
    );

    const baseUnitIdr = convertToIdr(prod.buyPrice, prod.currency, usdToIdrRate);
    const fallbackUnitIdr =
      (Number(prod.movingAvgCostIdr) || 0) > 0 ? Number(prod.movingAvgCostIdr) : baseUnitIdr;

    const movingAvgUnitCostIdr =
      layeredQty > 0 ? Math.round((layeredVal / layeredQty) * 100) / 100 : fallbackUnitIdr;
    const fifoNextUnitCostIdr =
      activeLayers.length > 0 ? activeLayers[0].unitCostIdr : fallbackUnitIdr;

    const unlayeredQty = Math.max(0, onHandQty - layeredQty);
    const valuationMethod: InventoryValuationMethod = prod.valuationMethod || 'MOVING_AVERAGE';
    const totalInventoryValueIdr =
      layeredQty > 0
        ? Math.round((layeredVal + unlayeredQty * fallbackUnitIdr) * 100) / 100
        : Math.round(onHandQty * fallbackUnitIdr * 100) / 100;

    return {
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      valuationMethod,
      onHandQty,
      layeredQty,
      movingAvgUnitCostIdr,
      fifoNextUnitCostIdr,
      totalLandedCostIdr: Math.round(totalLanded * 100) / 100,
      totalInventoryValueIdr,
      activeLayersCount: activeLayers.length,
    };
  });
}

export interface StockCardRow {
  id: string;
  date: string;
  documentNumber: string;
  eventType: 'GOODS_RECEIPT' | 'GOODS_ISSUE' | 'TRANSFER' | 'STOCK_OPNAME' | 'LANDED_COST';
  warehouseName: string;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  qtyIn: number;
  qtyOut: number;
  runningQty: number;
  unitCostIdr: number;
  valueDeltaIdr: number;
  runningValueIdr: number;
  notes?: string;
}

export function buildProductStockCard(params: {
  product: Product;
  warehouseId?: string;
  movements: StockMovement[];
  costLayers: InventoryCostLayer[];
  landedCosts: LandedCost[];
  warehouses: Warehouse[];
  usdToIdrRate: number;
}): {
  rows: StockCardRow[];
  openingQty: number;
  openingValueIdr: number;
  closingQty: number;
  closingValueIdr: number;
  currentAvgUnitCostIdr: number;
} {
  const { product, warehouseId = 'ALL', movements, landedCosts, warehouses, usdToIdrRate } = params;
  const whById = new Map(warehouses.map((w) => [w.id, w.name]));
  const baseUnitIdr = convertToIdr(product.buyPrice, product.currency, usdToIdrRate);
  const currentOnHand =
    warehouseId === 'ALL'
      ? getTotalProductStock(product)
      : Number(product.warehouseStocks?.[warehouseId] ?? 0);

  type RawEvent = {
    id: string;
    sortDate: string;
    date: string;
    documentNumber: string;
    eventType: StockCardRow['eventType'];
    warehouseName: string;
    batchNumber?: string;
    serialNumber?: string;
    expiryDate?: string;
    qtyDelta: number;
    unitCostIdr: number;
    valueDeltaIdr: number;
    notes?: string;
  };

  const events: RawEvent[] = [];

  for (const m of movements) {
    if (m.productId !== product.id) continue;
    const isSourceMatch = warehouseId === 'ALL' || m.warehouseId === warehouseId;
    const isTargetMatch =
      m.type === 'TRANSFER' && (warehouseId === 'ALL' || m.targetWarehouseId === warehouseId);

    if (m.type === 'TRANSFER') {
      if (warehouseId === 'ALL') {
        events.push({
          id: m.id,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || whById.get(m.warehouseId) || '-'} → ${m.targetWarehouseName || (m.targetWarehouseId ? whById.get(m.targetWarehouseId) : '-') || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: 0,
          unitCostIdr: m.unitCostIdr || baseUnitIdr,
          valueDeltaIdr: 0,
          notes: m.notes,
        });
      } else if (isSourceMatch) {
        const q = Math.abs(m.quantityDelta);
        const uc =
          m.unitCostIdr ||
          (m.unitCost ? convertToIdr(m.unitCost, product.currency, usdToIdrRate) : baseUnitIdr);
        events.push({
          id: `${m.id}_out`,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || '-'} → ${m.targetWarehouseName || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: -q,
          unitCostIdr: uc,
          valueDeltaIdr: -Math.round(q * uc * 100) / 100,
          notes: m.notes,
        });
      } else if (isTargetMatch) {
        const q = Math.abs(m.quantityDelta);
        const uc =
          m.unitCostIdr ||
          (m.unitCost ? convertToIdr(m.unitCost, product.currency, usdToIdrRate) : baseUnitIdr);
        events.push({
          id: `${m.id}_in`,
          sortDate: m.createdAt,
          date: m.createdAt.slice(0, 10),
          documentNumber: m.movementNumber,
          eventType: 'TRANSFER',
          warehouseName: `${m.warehouseName || '-'} → ${m.targetWarehouseName || '-'}`,
          batchNumber: m.batchNumber,
          serialNumber: m.serialNumber,
          expiryDate: m.expiryDate,
          qtyDelta: q,
          unitCostIdr: uc,
          valueDeltaIdr: Math.round(q * uc * 100) / 100,
          notes: m.notes,
        });
      }
      continue;
    }

    if (!isSourceMatch) continue;
    const rawUnit =
      m.unitCostIdr && m.unitCostIdr > 0
        ? m.unitCostIdr
        : m.unitCost && m.unitCost > 0
          ? convertToIdr(m.unitCost, m.unitCost < 1000 && product.currency === 'USD' ? 'USD' : 'IDR', usdToIdrRate)
          : baseUnitIdr;
    const valDelta =
      m.totalCostIdr && m.totalCostIdr > 0
        ? m.quantityDelta >= 0
          ? m.totalCostIdr
          : -m.totalCostIdr
        : Math.round(m.quantityDelta * rawUnit * 100) / 100;

    events.push({
      id: m.id,
      sortDate: m.createdAt,
      date: m.createdAt.slice(0, 10),
      documentNumber: m.referenceNumber || m.movementNumber,
      eventType: m.type,
      warehouseName: m.warehouseName || whById.get(m.warehouseId) || '-',
      batchNumber: m.batchNumber,
      serialNumber: m.serialNumber,
      expiryDate: m.expiryDate,
      qtyDelta: m.quantityDelta,
      unitCostIdr: rawUnit,
      valueDeltaIdr: valDelta,
      notes: m.notes,
    });
  }

  for (const lc of landedCosts) {
    if (!lc.isPosted || lc.status !== 'Posted') continue;
    for (const alloc of lc.allocations || []) {
      if (alloc.productId !== product.id) continue;
      if (warehouseId !== 'ALL' && alloc.warehouseId && alloc.warehouseId !== warehouseId) continue;
      events.push({
        id: `lc_${lc.id}_${alloc.id}`,
        sortDate: lc.postedAt || `${lc.postingDate}T12:00:00.000Z`,
        date: lc.postingDate,
        documentNumber: lc.landedCostNumber,
        eventType: 'LANDED_COST',
        warehouseName: (alloc.warehouseId && whById.get(alloc.warehouseId)) || 'Multi-Gudang',
        qtyDelta: 0,
        unitCostIdr: alloc.allocatedUnitCostIdr,
        valueDeltaIdr: alloc.allocatedCostIdr,
        notes: `Alokasi Landed Cost (${lc.allocationMethod}) dari ${lc.goodsReceiptNumber}: +${formatCurrency(alloc.allocatedUnitCostIdr, 'IDR')}/unit`,
      });
    }
  }

  events.sort((a, b) => a.sortDate.localeCompare(b.sortDate));

  const netMovedQty = events.reduce((s, e) => s + e.qtyDelta, 0);
  const openingQty = Math.max(0, Math.round((currentOnHand - netMovedQty) * 100) / 100);
  const openingValueIdr = Math.round(openingQty * baseUnitIdr * 100) / 100;

  let runningQty = openingQty;
  let runningValueIdr = openingValueIdr;
  const rows: StockCardRow[] = [];

  for (const ev of events) {
    runningQty = Math.round((runningQty + ev.qtyDelta) * 100) / 100;
    runningValueIdr = Math.max(0, Math.round((runningValueIdr + ev.valueDeltaIdr) * 100) / 100);
    rows.push({
      id: ev.id,
      date: ev.date,
      documentNumber: ev.documentNumber,
      eventType: ev.eventType,
      warehouseName: ev.warehouseName,
      batchNumber: ev.batchNumber,
      serialNumber: ev.serialNumber,
      expiryDate: ev.expiryDate,
      qtyIn: ev.qtyDelta > 0 ? ev.qtyDelta : 0,
      qtyOut: ev.qtyDelta < 0 ? Math.abs(ev.qtyDelta) : 0,
      runningQty,
      unitCostIdr: ev.unitCostIdr,
      valueDeltaIdr: ev.valueDeltaIdr,
      runningValueIdr,
      notes: ev.notes,
    });
  }

  const closingQty = runningQty;
  const closingValueIdr = runningValueIdr;
  const currentAvgUnitCostIdr =
    closingQty > 0
      ? Math.round((closingValueIdr / closingQty) * 100) / 100
      : (Number(product.movingAvgCostIdr) || baseUnitIdr);

  return {
    rows,
    openingQty,
    openingValueIdr,
    closingQty,
    closingValueIdr,
    currentAvgUnitCostIdr,
  };
}
