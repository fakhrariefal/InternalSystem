export type UserRole = 'Direktur' | 'Manager' | 'Purchasing' | 'Warehouse' | 'Sales' | 'Finance' | 'Viewer' | 'Angel Investor';

export interface Product {
  id: string;
  sku: string;
  name: string;
  isService?: boolean;
  warehouseStocks: Record<string, number>;
}

export interface StockMovement {
  id: string;
  movementNumber: string;
  type: string;
  productId: string;
  warehouseId: string;
  warehouseName: string;
  targetWarehouseId?: string;
  quantityDelta: number;
  beforeQty: number;
  afterQty: number;
  unitCostIdr?: number;
  totalCostIdr?: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  warehouseName: string;
  totalAmount: number;
  status: string;
  items: Array<{
    productId: string;
    sku: string;
    productName: string;
    qty: number;
    fulfilledQty: number;
    unitPrice: number;
    uomCode: string;
    isService?: boolean;
  }>;
}

export interface GoodsReceipt {
  id: string;
  grpoNumber: string;
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  supplierId?: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  currency: string;
  exchangeRate: number;
  receiptDate: string;
  status: string;
  isPosted: boolean;
  items: any[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  createdBy?: string;
  createdByName?: string;
  postedAt?: string;
  createdAt: string;
  updatedAt: string;
}
