import { supabase } from '../../lib/supabase';
import type {
  InventoryBatch,
  InventoryCostLayer,
  InventoryValuationMethod,
  StockMovement,
} from '../../models/types';
import {
  createImmutableRecord,
  isRpcMissingError,
  isTableMissingError,
  iso,
  num,
  saveSupabaseRecord,
  serializePayload,
  str,
  throwIfError,
  toNullableUuid,
} from './shared';

export function mapBatchRow(row: Record<string, unknown>): InventoryBatch {
  return {
    id: str(row.id),
    productId: str(row.product_id),
    productSku: str(row.product_sku),
    productName: str(row.product_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    batchNumber: str(row.batch_number),
    ...(row.serial_number ? { serialNumber: str(row.serial_number) } : {}),
    qty: num(row.qty, 0),
    ...(row.warranty_until ? { warrantyUntil: str(row.warranty_until) } : {}),
    ...(row.expiry_date ? { expiryDate: str(row.expiry_date) } : {}),
    status: row.status as InventoryBatch['status'],
    ...(row.notes ? { notes: str(row.notes) } : {}),
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapStockMovementRow(row: Record<string, unknown>): StockMovement {
  return {
    id: str(row.id),
    movementNumber: str(row.movement_number),
    type: row.type as StockMovement['type'],
    ...(row.reference_type ? { referenceType: str(row.reference_type) } : {}),
    ...(row.reference_id ? { referenceId: str(row.reference_id) } : {}),
    ...(row.reference_number ? { referenceNumber: str(row.reference_number) } : {}),
    productId: str(row.product_id),
    productSku: str(row.product_sku),
    productName: str(row.product_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    ...(row.target_warehouse_id ? { targetWarehouseId: str(row.target_warehouse_id) } : {}),
    ...(row.target_warehouse_name ? { targetWarehouseName: str(row.target_warehouse_name) } : {}),
    quantityDelta: num(row.quantity_delta, 0),
    beforeQty: num(row.before_qty, 0),
    afterQty: num(row.after_qty, 0),
    unitCost: num(row.unit_cost, 0),
    ...(row.unit_cost_idr !== undefined && row.unit_cost_idr !== null
      ? { unitCostIdr: num(row.unit_cost_idr, 0) }
      : {}),
    ...(row.total_cost_idr !== undefined && row.total_cost_idr !== null
      ? { totalCostIdr: num(row.total_cost_idr, 0) }
      : {}),
    ...(row.batch_number ? { batchNumber: str(row.batch_number) } : {}),
    ...(row.serial_number ? { serialNumber: str(row.serial_number) } : {}),
    ...(row.expiry_date ? { expiryDate: str(row.expiry_date).slice(0, 10) } : {}),
    notes: str(row.notes),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
  };
}

export function mapInventoryCostLayerRow(row: Record<string, unknown>): InventoryCostLayer {
  return {
    id: str(row.id),
    productId: str(row.product_id),
    productSku: str(row.product_sku),
    productName: str(row.product_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    goodsReceiptId: row.goods_receipt_id ? str(row.goods_receipt_id) : null,
    goodsReceiptItemId: row.goods_receipt_item_id ? str(row.goods_receipt_item_id) : null,
    sourceType: (str(row.source_type, 'GRPO') as InventoryCostLayer['sourceType']),
    sourceDocumentNumber: str(row.source_document_number),
    layerDate: str(row.layer_date).slice(0, 10),
    valuationMethod: (str(row.valuation_method, 'MOVING_AVERAGE') as InventoryValuationMethod),
    initialQty: num(row.initial_qty, 0),
    remainingQty: num(row.remaining_qty, 0),
    baseUnitCostIdr: num(row.base_unit_cost_idr, 0),
    landedUnitCostIdr: num(row.landed_unit_cost_idr, 0),
    unitCostIdr: num(row.unit_cost_idr, 0),
    totalCostIdr: num(row.total_cost_idr, 0),
    ...(row.batch_number ? { batchNumber: str(row.batch_number) } : {}),
    ...(row.serial_number ? { serialNumber: str(row.serial_number) } : {}),
    ...(row.expiry_date ? { expiryDate: str(row.expiry_date).slice(0, 10) } : {}),
    ...(row.notes ? { notes: str(row.notes) } : {}),
    ...(row.created_by ? { createdBy: str(row.created_by) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function recordStockMovementAtomicRpc(params: {
  productId: string;
  warehouseStocks: Record<string, number>;
  movement: StockMovement;
  companyId: string;
}): Promise<void> {
  const movPayload = serializePayload('stock_movements', { ...params.movement }, params.companyId);
  const { error } = await supabase.rpc('rpc_stock_movement_atomic', {
    p_product_id: params.productId,
    p_warehouse_stocks: params.warehouseStocks,
    p_movement: movPayload,
  });

  if (error) {
    if (isRpcMissingError(error)) {
      await saveSupabaseRecord(
        'products',
        params.productId,
        { warehouseStocks: params.warehouseStocks },
        false,
        params.companyId
      );
      await createImmutableRecord(
        'stockMovements',
        params.movement.id,
        { ...params.movement },
        params.companyId
      );
      return;
    }
    throwIfError(error, 'rpc_stock_movement_atomic');
  }
}

export async function updateProductValuationMethodInSupabase(params: {
  companyId: string;
  productId: string;
  valuationMethod: InventoryValuationMethod;
  unitWeightKg?: number;
  movingAvgCostIdr?: number;
}): Promise<void> {
  const patch: Record<string, unknown> = {
    valuation_method: params.valuationMethod,
    updated_at: new Date().toISOString(),
  };
  if (params.unitWeightKg !== undefined) {
    patch.unit_weight_kg = Math.max(0.0001, Number(params.unitWeightKg) || 1);
  }
  if (params.movingAvgCostIdr !== undefined) {
    patch.moving_avg_cost_idr = Math.max(0, Number(params.movingAvgCostIdr) || 0);
  }
  const { error } = await supabase
    .from('products')
    .update(patch)
    .eq('id', params.productId)
    .eq('company_id', params.companyId);
  if (error && !isTableMissingError(error)) {
    throwIfError(error, 'products.updateValuation');
  }
}

export async function upsertInventoryCostLayerInSupabase(
  layer: InventoryCostLayer,
  companyId: string
): Promise<void> {
  const { error } = await supabase.from('inventory_cost_layers').upsert(
    {
      id: layer.id,
      company_id: companyId,
      product_id: layer.productId,
      product_sku: layer.productSku,
      product_name: layer.productName,
      warehouse_id: layer.warehouseId,
      warehouse_name: layer.warehouseName || '',
      goods_receipt_id: toNullableUuid(layer.goodsReceiptId || undefined),
      goods_receipt_item_id: toNullableUuid(layer.goodsReceiptItemId || undefined),
      source_type: layer.sourceType,
      source_document_number: layer.sourceDocumentNumber,
      layer_date: layer.layerDate,
      valuation_method: layer.valuationMethod,
      initial_qty: layer.initialQty,
      remaining_qty: layer.remainingQty,
      base_unit_cost_idr: layer.baseUnitCostIdr,
      landed_unit_cost_idr: layer.landedUnitCostIdr,
      unit_cost_idr: layer.unitCostIdr,
      total_cost_idr: layer.totalCostIdr,
      batch_number: layer.batchNumber || null,
      serial_number: layer.serialNumber || null,
      expiry_date: layer.expiryDate || null,
      notes: layer.notes || '',
      created_by: toNullableUuid(layer.createdBy),
      created_at: layer.createdAt,
      updated_at: layer.updatedAt,
    },
    { onConflict: 'id' }
  );
  if (error && !isTableMissingError(error)) {
    throwIfError(error, 'inventory_cost_layers.upsert');
  }
}
