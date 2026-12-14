import type {
  DeliveryOrder,
  DeliveryOrderItem,
  DeliveryOrderStatus,
  DocumentApprovalStatus,
  GoodsReturn,
  SalesOrder,
  SalesQuotation,
} from '../../models/types';
import { iso, num, str } from './shared';

export function mapQuotationRow(row: Record<string, unknown>): SalesQuotation {
  return {
    id: str(row.id),
    quotationNumber: str(row.quotation_number),
    customerId: str(row.customer_id),
    customerName: str(row.customer_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as SalesQuotation['currency']) || 'IDR',
    status: row.status as SalesQuotation['status'],
    items: Array.isArray(row.items) ? (row.items as SalesQuotation['items']) : [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    validUntil: str(row.valid_until),
    validityPeriod: str(row.validity_period),
    leadTime: str(row.lead_time),
    paymentTerm: str(row.payment_term),
    ...(row.payment_term_custom ? { paymentTermCustom: str(row.payment_term_custom) } : {}),
    incoterm: str(row.incoterm),
    deliveryLocation: str(row.delivery_location),
    termsAndConditions: str(row.terms_and_conditions),
    ...(row.opening_text ? { openingText: str(row.opening_text) } : {}),
    notes: str(row.notes),
    ...(row.converted_so_id ? { convertedSoId: str(row.converted_so_id) } : {}),
    ...(row.converted_so_number ? { convertedSoNumber: str(row.converted_so_number) } : {}),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapSoRow(row: Record<string, unknown>): SalesOrder {
  return {
    id: str(row.id),
    soNumber: str(row.so_number),
    customerId: str(row.customer_id),
    customerName: str(row.customer_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as SalesOrder['currency']) || 'IDR',
    status: row.status as SalesOrder['status'],
    items: Array.isArray(row.items) ? (row.items as SalesOrder['items']) : [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    dueDate: str(row.due_date),
    ...(row.invoice_number ? { invoiceNumber: str(row.invoice_number) } : {}),
    ...(row.tax_invoice_number ? { taxInvoiceNumber: str(row.tax_invoice_number) } : {}),
    ...(row.quotation_id ? { quotationId: str(row.quotation_id) } : {}),
    ...(row.quotation_number ? { quotationNumber: str(row.quotation_number) } : {}),
    ...(row.pod_image_url ? { podImageUrl: str(row.pod_image_url), podFileName: str(row.pod_file_name) } : {}),
    ...(row.pod_receiver_name ? { podReceiverName: str(row.pod_receiver_name) } : {}),
    ...(row.pod_timestamp ? { podTimestamp: str(row.pod_timestamp) } : {}),
    notes: str(row.notes),
    paymentTerm: str(row.payment_term),
    ...(row.payment_term_custom ? { paymentTermCustom: str(row.payment_term_custom) } : {}),
    incoterm: str(row.incoterm),
    deliveryLocation: str(row.delivery_location),
    termsAndConditions: str(row.terms_and_conditions),
    ...(row.approval_status ? { approvalStatus: str(row.approval_status) as DocumentApprovalStatus } : {}),
    ...(row.approval_request_id ? { approvalRequestId: str(row.approval_request_id) } : {}),
    ...(row.max_discount_percent !== undefined && row.max_discount_percent !== null
      ? { maxDiscountPercent: num(row.max_discount_percent, 0) }
      : {}),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapGoodsReturnRow(row: Record<string, unknown>): GoodsReturn {
  return {
    id: str(row.id),
    returnNumber: str(row.return_number),
    returnType: row.return_type as GoodsReturn['returnType'],
    status: row.status as GoodsReturn['status'],
    referenceOrderId: str(row.reference_order_id),
    referenceOrderNumber: str(row.reference_order_number),
    counterpartyId: str(row.counterparty_id),
    counterpartyName: str(row.counterparty_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as GoodsReturn['currency']) || 'IDR',
    returnDate: str(row.return_date),
    items: Array.isArray(row.items) ? (row.items as GoodsReturn['items']) : [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    reason: str(row.reason),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.completed_by ? { completedBy: str(row.completed_by) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapDeliveryOrderItemRow(row: Record<string, unknown>): DeliveryOrderItem {
  return {
    id: str(row.id),
    deliveryOrderId: str(row.delivery_order_id),
    salesOrderId: str(row.sales_order_id),
    soItemIndex: num(row.so_item_index, 0),
    productId: row.product_id ? str(row.product_id) : null,
    sku: str(row.sku),
    productName: str(row.product_name),
    uomCode: str(row.uom_code),
    isService: row.is_service === true,
    orderedQty: num(row.ordered_qty, 0),
    deliveredQty: num(row.delivered_qty, 0),
    invoicedQty: num(row.invoiced_qty, 0),
    returnedQty: num(row.returned_qty, 0),
    unitPrice: num(row.unit_price, 0),
    lineTotal: num(row.line_total, 0),
    ...(row.unit_cogs_idr !== undefined && row.unit_cogs_idr !== null
      ? { unitCogsIdr: num(row.unit_cogs_idr, 0) }
      : {}),
    ...(row.total_cogs_idr !== undefined && row.total_cogs_idr !== null
      ? { totalCogsIdr: num(row.total_cogs_idr, 0) }
      : {}),
    cogsLocked: row.cogs_locked === true,
    ...(row.batch_number ? { batchNumber: str(row.batch_number) } : {}),
    ...(row.serial_number ? { serialNumber: str(row.serial_number) } : {}),
  };
}

export function mapDeliveryOrderRow(
  row: Record<string, unknown>,
  itemsByDo: Map<string, DeliveryOrderItem[]>
): DeliveryOrder {
  const id = str(row.id);
  return {
    id,
    doNumber: str(row.do_number),
    salesOrderId: str(row.sales_order_id),
    salesOrderNumber: str(row.sales_order_number),
    customerId: str(row.customer_id),
    customerName: str(row.customer_name),
    warehouseId: str(row.warehouse_id),
    warehouseName: str(row.warehouse_name),
    currency: (row.currency as DeliveryOrder['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16200),
    deliveryDate: str(row.delivery_date).slice(0, 10),
    status: (
      str(row.status) === 'Partially Received'
        ? 'Partially Delivered'
        : str(row.status, 'Open')
    ) as DeliveryOrderStatus,
    isPosted: row.is_posted === true,
    items: itemsByDo.get(id) || [],
    subtotal: num(row.subtotal, 0),
    taxAmount: num(row.tax_amount, 0),
    totalAmount: num(row.total_amount, 0),
    ...(row.pod_receiver_name ? { podReceiverName: str(row.pod_receiver_name) } : {}),
    ...(row.pod_timestamp ? { podTimestamp: iso(row.pod_timestamp) } : {}),
    ...(row.pod_image_url ? { podImageUrl: str(row.pod_image_url) } : {}),
    notes: str(row.notes),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.posted_at ? { postedAt: iso(row.posted_at) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
