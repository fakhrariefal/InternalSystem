import { supabase } from '../../lib/supabase';
import { throwIfError } from './shared';

export async function savePostedGoodsReceiptInSupabase(grpo: any, companyId: string): Promise<void> {
  const { error } = await supabase.from('goods_receipts').upsert({
    id: grpo.id,
    company_id: companyId,
    grpo_number: grpo.grpoNumber,
    purchase_order_id: grpo.purchaseOrderId,
    purchase_order_number: grpo.purchaseOrderNumber,
    supplier_id: grpo.supplierId || null,
    supplier_name: grpo.supplierName || '',
    warehouse_id: grpo.warehouseId || null,
    warehouse_name: grpo.warehouseName || '',
    receipt_date: grpo.receiptDate,
    currency: grpo.currency,
    exchange_rate: grpo.exchangeRate,
    status: grpo.status,
    is_posted: grpo.isPosted,
    subtotal: grpo.subtotal,
    tax_amount: grpo.taxAmount,
    total_amount: grpo.totalAmount,
    notes: grpo.notes || '',
  }, { onConflict: 'id' });
  if (error) {
    console.warn('[Supabase Upsert warning - falling back locally]:', error.message);
  }
}
