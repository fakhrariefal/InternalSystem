import { supabase } from '../../lib/supabase';
import type {
  CurrencyCode,
  DocumentApprovalStatus,
  GoodsReceipt,
  GoodsReceiptItem,
  GoodsReceiptStatus,
  LandedCost,
  LandedCostAllocation,
  LandedCostAllocationMethod,
  LandedCostChargeLine,
  LandedCostCreditAccountType,
  LandedCostStatus,
  MrpRecommendationItem,
  MrpSupplierPoGroup,
  MrpUrgencyStatus,
  OrderLog,
  PurchaseOrder,
  VendorRfq,
} from '../../models/types';
import {
  deleteSupabaseRecordsBatch,
  isRpcMissingError,
  isTableMissingError,
  iso,
  num,
  serializePayload,
  str,
  throwIfError,
  toNullableUuid,
} from './shared';

export function mapPoLogRow(row: Record<string, unknown>): OrderLog {
  return {
    id: str(row.id),
    action: str(row.action),
    actorId: str(row.actor_id),
    actorName: str(row.actor_name),
    ...(row.note ? { note: str(row.note) } : {}),
    timestamp: iso(row.timestamp),
  };
}

export function mapPoRow(row: Record<string, unknown>, logsByPo: Map<string, OrderLog[]>): PurchaseOrder {
  const id = str(row.id);
  return {
    id,
    poNumber: str(row.po_number),
    supplierId: str(row.supplier_id),
    supplierName: str(row.supplier_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as PurchaseOrder['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16250),
    status: row.status as PurchaseOrder['status'],
    items: Array.isArray(row.items) ? (row.items as PurchaseOrder['items']) : [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    expectedDate: str(row.expected_date),
    notes: str(row.notes),
    paymentTerm: str(row.payment_term),
    ...(row.payment_term_custom ? { paymentTermCustom: str(row.payment_term_custom) } : {}),
    incoterm: str(row.incoterm),
    deliveryLocation: str(row.delivery_location),
    termsAndConditions: str(row.terms_and_conditions),
    attachmentUrls: Array.isArray(row.attachment_urls) ? (row.attachment_urls as string[]) : [],
    approvalTierRequired: (row.approval_tier_required as PurchaseOrder['approvalTierRequired']) || 'Manager',
    ...(row.approval_status ? { approvalStatus: str(row.approval_status) as DocumentApprovalStatus } : {}),
    ...(row.approval_request_id ? { approvalRequestId: str(row.approval_request_id) } : {}),
    ...(row.director_approved_by ? { directorApprovedBy: str(row.director_approved_by) } : {}),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.approved_by ? { approvedBy: str(row.approved_by) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    logs: logsByPo.get(id) || [],
  };
}

export function mapRfqRow(row: Record<string, unknown>): VendorRfq {
  return {
    id: str(row.id),
    rfqNumber: str(row.rfq_number),
    title: str(row.title),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    deadlineDate: str(row.deadline_date),
    status: row.status as VendorRfq['status'],
    items: Array.isArray(row.items) ? (row.items as VendorRfq['items']) : [],
    invitedSupplierIds: Array.isArray(row.invited_supplier_ids)
      ? (row.invited_supplier_ids as string[])
      : [],
    quotes: Array.isArray(row.quotes) ? (row.quotes as VendorRfq['quotes']) : [],
    ...(row.awarded_supplier_id ? { awardedSupplierId: str(row.awarded_supplier_id) } : {}),
    ...(row.awarded_po_id ? { awardedPoId: str(row.awarded_po_id) } : {}),
    ...(row.awarded_po_number ? { awardedPoNumber: str(row.awarded_po_number) } : {}),
    ...(row.opening_text ? { openingText: str(row.opening_text) } : {}),
    notes: str(row.notes),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapGoodsReceiptItemRow(row: Record<string, unknown>): GoodsReceiptItem {
  return {
    id: str(row.id),
    goodsReceiptId: str(row.goods_receipt_id),
    purchaseOrderId: str(row.purchase_order_id),
    poItemIndex: num(row.po_item_index, 0),
    productId: row.product_id ? str(row.product_id) : null,
    sku: str(row.sku),
    productName: str(row.product_name),
    uomCode: str(row.uom_code),
    isService: row.is_service === true,
    orderedQty: num(row.ordered_qty, 0),
    receivedQty: num(row.received_qty, 0),
    invoicedQty: num(row.invoiced_qty, 0),
    returnedQty: num(row.returned_qty, 0),
    unitPrice: num(row.unit_price, 0),
    lineTotal: num(row.line_total, 0),
    ...(row.landed_cost_idr !== undefined && row.landed_cost_idr !== null
      ? { landedCostIdr: num(row.landed_cost_idr, 0) }
      : {}),
    ...(row.unit_weight_kg !== undefined && row.unit_weight_kg !== null
      ? { unitWeightKg: num(row.unit_weight_kg, 1) }
      : {}),
    ...(row.batch_number ? { batchNumber: str(row.batch_number) } : {}),
    ...(row.serial_number ? { serialNumber: str(row.serial_number) } : {}),
    ...(row.expiry_date ? { expiryDate: str(row.expiry_date).slice(0, 10) } : {}),
  };
}

export function mapGoodsReceiptRow(
  row: Record<string, unknown>,
  itemsByGrpo: Map<string, GoodsReceiptItem[]>
): GoodsReceipt {
  const id = str(row.id);
  return {
    id,
    grpoNumber: str(row.grpo_number),
    purchaseOrderId: str(row.purchase_order_id),
    purchaseOrderNumber: str(row.purchase_order_number),
    supplierId: str(row.supplier_id),
    supplierName: str(row.supplier_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as GoodsReceipt['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16200),
    receiptDate: str(row.receipt_date).slice(0, 10),
    status: (
      str(row.status) === 'Partially Delivered'
        ? 'Partially Received'
        : str(row.status, 'Open')
    ) as GoodsReceiptStatus,
    isPosted: row.is_posted === true,
    items: itemsByGrpo.get(id) || [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    notes: str(row.notes),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.posted_at ? { postedAt: iso(row.posted_at) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapLandedCostAllocationRow(row: Record<string, unknown>): LandedCostAllocation {
  return {
    id: str(row.id),
    landedCostId: str(row.landed_cost_id),
    goodsReceiptItemId: row.goods_receipt_item_id ? str(row.goods_receipt_item_id) : null,
    productId: row.product_id ? str(row.product_id) : null,
    sku: str(row.sku),
    productName: str(row.product_name),
    warehouseId: row.warehouse_id ? str(row.warehouse_id) : null,
    qty: num(row.qty, 0),
    baseValueIdr: num(row.base_value_idr, 0),
    weightKg: num(row.weight_kg, 0),
    allocationBasisValue: num(row.allocation_basis_value, 0),
    allocationRatio: num(row.allocation_ratio, 0),
    allocatedCostIdr: num(row.allocated_cost_idr, 0),
    allocatedUnitCostIdr: num(row.allocated_unit_cost_idr, 0),
    newUnitCostIdr: num(row.new_unit_cost_idr, 0),
  };
}

export function mapLandedCostRow(
  row: Record<string, unknown>,
  allocsByLc: Map<string, LandedCostAllocation[]>
): LandedCost {
  const id = str(row.id);
  return {
    id,
    landedCostNumber: str(row.landed_cost_number),
    goodsReceiptId: str(row.goods_receipt_id),
    goodsReceiptNumber: str(row.goods_receipt_number),
    purchaseOrderId: row.purchase_order_id ? str(row.purchase_order_id) : null,
    vendorName: str(row.vendor_name),
    referenceBillNo: str(row.reference_bill_no),
    postingDate: str(row.posting_date).slice(0, 10),
    allocationMethod: (str(row.allocation_method, 'VALUE') as LandedCostAllocationMethod),
    creditAccountType: (str(row.credit_account_type, 'AP') as LandedCostCreditAccountType),
    currency: (row.currency as LandedCost['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16200),
    customsDutyIdr: num(row.customs_duty_idr, 0),
    oceanFreightIdr: num(row.ocean_freight_idr, 0),
    insuranceIdr: num(row.insurance_idr, 0),
    otherChargesIdr: num(row.other_charges_idr, 0),
    totalLandedCostIdr: num(row.total_landed_cost_idr, 0),
    charges: Array.isArray(row.charges)
      ? (row.charges as LandedCostChargeLine[])
      : [],
    allocations: allocsByLc.get(id) || [],
    status: (str(row.status, 'Draft') as LandedCostStatus),
    isPosted: row.is_posted === true,
    notes: str(row.notes),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.posted_at ? { postedAt: iso(row.posted_at) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function deletePurchaseOrdersWithLogs(
  poIds: string[],
  companyId: string
): Promise<void> {
  await deleteSupabaseRecordsBatch('purchaseOrders', poIds, companyId);
}

export async function appendPoLog(
  poId: string,
  log: OrderLog,
  companyId: string
): Promise<void> {
  const row = serializePayload(
    'purchase_order_logs',
    {
      id: log.id,
      purchase_order_id: poId,
      action: log.action,
      actor_id: toNullableUuid(log.actorId),
      actor_name: log.actorName || 'User Domestiq',
      note: log.note ?? null,
      timestamp: log.timestamp || new Date().toISOString(),
    },
    companyId
  );
  const { error } = await supabase.from('purchase_order_logs').insert(row);
  throwIfError(error, 'purchase_order_logs.insert');
}

export async function saveAndPostLandedCostRpc(params: {
  companyId: string;
  landedCost: LandedCost;
}): Promise<void> {
  const { companyId, landedCost } = params;
  const headerPayload = {
    id: landedCost.id,
    company_id: companyId,
    landed_cost_number: landedCost.landedCostNumber,
    goods_receipt_id: landedCost.goodsReceiptId,
    goods_receipt_number: landedCost.goodsReceiptNumber,
    purchase_order_id: toNullableUuid(landedCost.purchaseOrderId || undefined),
    vendor_name: landedCost.vendorName || '',
    reference_bill_no: landedCost.referenceBillNo || '',
    posting_date: landedCost.postingDate,
    allocation_method: landedCost.allocationMethod,
    credit_account_type: landedCost.creditAccountType,
    currency: landedCost.currency,
    exchange_rate: landedCost.exchangeRate,
    customs_duty_idr: landedCost.customsDutyIdr,
    ocean_freight_idr: landedCost.oceanFreightIdr,
    insurance_idr: landedCost.insuranceIdr,
    other_charges_idr: landedCost.otherChargesIdr,
    total_landed_cost_idr: landedCost.totalLandedCostIdr,
    charges: landedCost.charges,
    status: 'Draft',
    is_posted: false,
    notes: landedCost.notes || '',
    created_by: toNullableUuid(landedCost.createdBy),
    created_by_name: landedCost.createdByName || '',
    created_at: landedCost.createdAt,
    updated_at: landedCost.updatedAt,
  };

  const insertRes = await supabase
    .from('landed_costs')
    .upsert(headerPayload, { onConflict: 'id' });
  if (insertRes.error) {
    if (isTableMissingError(insertRes.error)) {
      return;
    }
    throwIfError(insertRes.error, 'landed_costs.upsert');
  }

  const rpcRes = await supabase.rpc('rpc_post_landed_cost', {
    p_landed_cost_id: landedCost.id,
  });

  if (rpcRes.error) {
    if (isRpcMissingError(rpcRes.error)) {
      const updRes = await supabase
        .from('landed_costs')
        .update({
          status: 'Posted',
          is_posted: true,
          posted_at: landedCost.postedAt || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', landedCost.id)
        .eq('company_id', companyId);
      if (updRes.error && !isTableMissingError(updRes.error)) {
        throwIfError(updRes.error, 'landed_costs.markPosted');
      }
      if (landedCost.allocations.length > 0) {
        const allocRows = landedCost.allocations.map((al) => ({
          id: al.id,
          company_id: companyId,
          landed_cost_id: landedCost.id,
          goods_receipt_item_id: toNullableUuid(al.goodsReceiptItemId || undefined),
          product_id: toNullableUuid(al.productId || undefined),
          sku: al.sku,
          product_name: al.productName,
          warehouse_id: toNullableUuid(al.warehouseId || undefined),
          qty: al.qty,
          base_value_idr: al.baseValueIdr,
          weight_kg: al.weightKg,
          allocation_basis_value: al.allocationBasisValue,
          allocation_ratio: al.allocationRatio,
          allocated_cost_idr: al.allocatedCostIdr,
          allocated_unit_cost_idr: al.allocatedUnitCostIdr,
          new_unit_cost_idr: al.newUnitCostIdr,
        }));
        const allocRes = await supabase
          .from('landed_cost_allocations')
          .upsert(allocRows, { onConflict: 'id' });
        if (allocRes.error && !isTableMissingError(allocRes.error)) {
          throwIfError(allocRes.error, 'landed_cost_allocations.upsert');
        }
      }
      return;
    }
    throwIfError(rpcRes.error, 'rpc_post_landed_cost');
  }
}

export async function fetchMrpRecommendationsRpc(params: {
  companyId: string;
  horizonEndDate: string;
  warehouseId?: string;
  includeDraftOrders?: boolean;
  onlyShortage?: boolean;
}): Promise<MrpRecommendationItem[] | null> {
  const rpcRes = await supabase.rpc('calculate_mrp_recommendations', {
    p_company_id: params.companyId,
    p_horizon_end_date: params.horizonEndDate,
    p_warehouse_id:
      params.warehouseId && params.warehouseId !== 'ALL' ? params.warehouseId : null,
    p_include_draft_orders: Boolean(params.includeDraftOrders),
    p_only_shortage: Boolean(params.onlyShortage),
  });

  if (rpcRes.error) {
    if (isRpcMissingError(rpcRes.error) || isTableMissingError(rpcRes.error)) {
      return null;
    }
    throwIfError(rpcRes.error, 'calculate_mrp_recommendations');
  }

  const rows = (rpcRes.data || []) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    productId: str(r.product_id),
    sku: str(r.sku),
    productName: str(r.product_name),
    uomCode: str(r.uom_code, 'PCS'),
    categoryName: str(r.category_name),
    warehouseId: str(r.warehouse_id),
    warehouseName: str(r.warehouse_name, 'Semua Gudang (Konsolidasi)'),
    primarySupplierId: str(r.primary_supplier_id),
    primarySupplierName: str(r.primary_supplier_name, 'Belum Ditentukan'),
    currency: (str(r.currency, 'IDR') === 'USD' ? 'USD' : 'IDR') as CurrencyCode,
    unitBuyPrice: num(r.unit_buy_price, 0),
    exchangeRate: num(r.exchange_rate, 1),
    moq: Math.max(1, num(r.moq, 1)),
    leadTimeDays: Math.max(1, Math.round(num(r.lead_time_days, 7))),
    currentOnHand: num(r.current_on_hand, 0),
    openPoQty: num(r.open_po_qty, 0),
    openSoQty: num(r.open_so_qty, 0),
    minSafetyStock: num(r.min_safety_stock, 0),
    maxStock: num(r.max_stock, 0),
    projectedAvailableStock: num(r.projected_available_stock, 0),
    netRequirementQty: num(r.net_requirement_qty, 0),
    recommendedOrderQty: num(r.recommended_order_qty, 0),
    requiredDate: str(r.required_date).slice(0, 10),
    recommendedOrderDate: str(r.recommended_order_date).slice(0, 10),
    estimatedCostOrigin: num(r.estimated_cost_origin, 0),
    estimatedCostIdr: num(r.estimated_cost_idr, 0),
    urgencyStatus: (str(r.urgency_status, 'OK') as MrpUrgencyStatus) || 'OK',
  }));
}

export async function createMrpDraftPurchaseOrdersRpc(params: {
  companyId: string;
  horizonEndDate: string;
  warehouseId?: string;
  warehouseName: string;
  includeDraftOrders: boolean;
  analyzedSkuCount: number;
  recommendedSkuCount: number;
  poGroups: Array<
    MrpSupplierPoGroup & {
      paymentTerm: string;
      incoterm: string;
      deliveryLocation: string;
      termsAndConditions: string;
      approvalTierRequired: 'Manager' | 'Direktur';
      notes: string;
    }
  >;
  actorId: string;
  actorName: string;
}): Promise<{
  usedRpc: boolean;
  createdPoIds: string[];
  createdPoNumbers: string[];
  mrpRunNumber?: string;
}> {
  const rpcRes = await supabase.rpc('rpc_create_mrp_draft_purchase_orders', {
    p_company_id: params.companyId,
    p_horizon_end_date: params.horizonEndDate,
    p_warehouse_id:
      params.warehouseId && params.warehouseId !== 'ALL' ? params.warehouseId : null,
    p_warehouse_name: params.warehouseName,
    p_include_draft_orders: params.includeDraftOrders,
    p_analyzed_sku_count: params.analyzedSkuCount,
    p_recommended_sku_count: params.recommendedSkuCount,
    p_po_groups: params.poGroups.map((g) => ({
      supplierId: g.supplierId,
      supplierName: g.supplierName,
      warehouseId: g.warehouseId,
      warehouseName: g.warehouseName,
      currency: g.currency,
      exchangeRate: g.exchangeRate,
      expectedDate: g.expectedDate,
      subtotal: g.subtotal,
      taxAmount: g.taxAmount,
      totalAmount: g.totalAmount,
      totalAmountIdr: g.totalAmountIdr,
      paymentTerm: g.paymentTerm,
      incoterm: g.incoterm,
      deliveryLocation: g.deliveryLocation,
      termsAndConditions: g.termsAndConditions,
      approvalTierRequired: g.approvalTierRequired,
      notes: g.notes,
      items: g.items.map((it) => ({
        productId: it.productId,
        sku: it.sku,
        productName: it.productName,
        uomCode: it.uomCode,
        qty: it.qty,
        fulfilledQty: 0,
        unitPrice: it.unitPrice,
        lineTotal: it.lineTotal,
      })),
    })),
    p_actor_id: toNullableUuid(params.actorId),
    p_actor_name: params.actorName,
  });

  if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
    const resObj = rpcRes.data as Record<string, unknown>;
    return {
      usedRpc: true,
      createdPoIds: Array.isArray(resObj.createdPoIds)
        ? (resObj.createdPoIds as string[])
        : [],
      createdPoNumbers: Array.isArray(resObj.createdPoNumbers)
        ? (resObj.createdPoNumbers as string[])
        : [],
      mrpRunNumber: str(resObj.mrpRunNumber),
    };
  }

  if (rpcRes.error && !isRpcMissingError(rpcRes.error) && !isTableMissingError(rpcRes.error)) {
    throwIfError(rpcRes.error, 'rpc_create_mrp_draft_purchase_orders');
  }

  return {
    usedRpc: false,
    createdPoIds: [],
    createdPoNumbers: [],
  };
}
