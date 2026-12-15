import type { Product, PurchaseOrder, StockMovement } from '../../../models/types';

export interface StockMovementSyncStep {
  productId: string;
  warehouseStocks: Record<string, number>;
  movement: StockMovement;
}

export interface StockMovementSyncPlan {
  movementSteps: StockMovementSyncStep[];
  remainingProductUpdates: Array<{
    productId: string;
    warehouseStocks: Record<string, number>;
  }>;
}

export function buildStockMovementSyncPlan(params: {
  products: Product[];
  movements: StockMovement[];
  updatedProductsMap: Record<string, Record<string, number>>;
}): StockMovementSyncPlan {
  const productById = new Map(params.products.map((p) => [p.id, p]));
  const runningStocks = new Map<string, Record<string, number>>();
  const syncedProductIds = new Set<string>();
  const movementSteps: StockMovementSyncStep[] = [];

  for (const mov of params.movements) {
    const baseProd = productById.get(mov.productId);
    const currentStocks =
      runningStocks.get(mov.productId) || { ...(baseProd?.warehouseStocks || {}) };
    const nextStocks: Record<string, number> = {
      ...currentStocks,
      [mov.warehouseId]: mov.afterQty,
    };
    if (mov.type === 'TRANSFER' && mov.targetWarehouseId) {
      const targetBefore = currentStocks[mov.targetWarehouseId] ?? 0;
      nextStocks[mov.targetWarehouseId] = targetBefore + Math.abs(mov.quantityDelta);
    }
    runningStocks.set(mov.productId, nextStocks);
    syncedProductIds.add(mov.productId);
    movementSteps.push({
      productId: mov.productId,
      warehouseStocks: nextStocks,
      movement: mov,
    });
  }

  const remainingProductUpdates = Object.entries(params.updatedProductsMap)
    .filter(([productId]) => !syncedProductIds.has(productId))
    .map(([productId, warehouseStocks]) => ({
      productId,
      warehouseStocks,
    }));

  return {
    movementSteps,
    remainingProductUpdates,
  };
}

export function selectActiveReceivablePo(
  receivablePos: PurchaseOrder[],
  selectedPoId: string
): PurchaseOrder | undefined {
  if (receivablePos.length === 0) return undefined;
  return receivablePos.find((po) => po.id === selectedPoId) || receivablePos[0];
}
