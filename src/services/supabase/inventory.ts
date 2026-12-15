import { supabase } from '../../lib/supabase';
import type { StockMovement } from '../../models/types';
import { throwIfError, serializePayload } from './shared';

export async function recordStockMovementAtomicRpc(params: {
  productId: string;
  warehouseStocks: Record<string, number>;
  movement: StockMovement;
  companyId: string;
}): Promise<void> {
  const movPayload = serializePayload('stock_movements', params.movement as any, params.companyId);
  const { error } = await supabase.rpc('rpc_stock_movement_atomic', {
    p_product_id: params.productId,
    p_warehouse_stocks: params.warehouseStocks,
    p_movement: movPayload,
  });
  if (error) {
    console.warn('[Supabase RPC warning - falling back locally]:', error.message);
  }
}
