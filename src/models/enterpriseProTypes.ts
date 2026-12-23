export type WithholdingTaxType = 'PPH23' | 'PPH4_2_SEWA' | 'PPH4_2_KONSTRUKSI' | 'PPH21_JASA';

export interface WithholdingTaxRecord {
  id: string;
  bupotNumber: string;
  invoiceId?: string;
  invoiceNumber: string;
  supplierName: string;
  supplierNpwp?: string;
  taxType: WithholdingTaxType;
  hasNpwp: boolean;
  taxBaseIdr: number;
  ratePercent: number;
  taxAmountIdr: number;
  netPayableIdr: number;
  taxPeriod: string; // YYYY-MM
  status: 'DRAFT' | 'ISSUED' | 'REPORTED';
  notes?: string;
  createdAt: string;
}

export interface BankStatementLine {
  id: string;
  bankName: string;
  txDate: string; // YYYY-MM-DD
  description: string;
  referenceNo?: string;
  direction: 'CREDIT' | 'DEBIT';
  amountIdr: number;
  matchedInvoiceId?: string;
  matchedInvoiceNumber?: string;
  matchStatus: 'UNMATCHED' | 'AUTO_SUGGESTED' | 'MATCHED' | 'IGNORED';
  matchConfidence?: number;
  reconciledAt?: string;
}

export type FixedAssetCategory =
  | 'Kendaraan'
  | 'Mesin & Peralatan'
  | 'Rak & Gudang'
  | 'IT & Elektronik'
  | 'Bangunan'
  | 'Inventaris Kantor';

export interface FixedAssetRecord {
  id: string;
  assetCode: string;
  name: string;
  category: FixedAssetCategory;
  acquisitionDate: string; // YYYY-MM-DD
  acquisitionCostIdr: number;
  residualValueIdr: number;
  usefulLifeMonths: number;
  accumulatedDepreciationIdr: number;
  lastPostedPeriod?: string; // YYYY-MM
  status: 'ACTIVE' | 'FULLY_DEPRECIATED' | 'DISPOSED';
  notes?: string;
}

export interface PartialDeliveryItem {
  productId: string;
  sku: string;
  name: string;
  uomCode: string;
  orderedQty: number;
  shippedQty: number;
}

export interface WmsDeliveryOrder {
  id: string;
  doNumber: string;
  salesOrderId: string;
  soNumber: string;
  customerName: string;
  shipDate: string; // YYYY-MM-DD
  courierName: string;
  trackingNumber?: string;
  freightBearer: 'FRANCO' | 'COLLECT';
  freightCostIdr: number;
  driverName?: string;
  vehiclePlate?: string;
  status: 'PREPARED' | 'DISPATCHED' | 'DELIVERED';
  items: PartialDeliveryItem[];
  notes?: string;
  createdAt: string;
}

export interface WarehouseBinLocation {
  id: string;
  warehouseId: string;
  productId: string;
  sku: string;
  productName: string;
  zone: string;
  aisle: string;
  rack: string;
  bin: string;
  maxCapacity?: number;
  updatedAt: string;
}

export interface SalesQuotaConfig {
  id: string;
  userId: string;
  userName: string;
  periodKey: string; // YYYY-MM
  targetRevenueIdr: number;
  commissionRatePercent: number;
}

export type PurchaseRequisitionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CONVERTED';
export type PurchaseRequisitionPriority = 'NORMAL' | 'HIGH' | 'URGENT';

export interface PurchaseRequisitionItem {
  productId?: string;
  sku: string;
  name: string;
  uomCode: string;
  qty: number;
  estimatedUnitPriceIdr: number;
}

export interface PurchaseRequisition {
  id: string;
  prNumber: string;
  requesterName: string;
  department: string;
  warehouseId: string;
  neededDate: string; // YYYY-MM-DD
  priority: PurchaseRequisitionPriority;
  status: PurchaseRequisitionStatus;
  items: PurchaseRequisitionItem[];
  notes?: string;
  approvedBy?: string;
  convertedPoNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnterpriseProData {
  nsfpPrefix: string; // e.g. 010.004-26.
  nsfpStartSeq: number;
  nsfpNextSeq: number;
  nsfpMap: Record<string, string>; // invoiceId -> assigned NSFP
  withholdingTaxes: WithholdingTaxRecord[];
  bankStatements: BankStatementLine[];
  fixedAssets: FixedAssetRecord[];
  wmsDeliveryOrders: WmsDeliveryOrder[];
  warehouseBins: WarehouseBinLocation[];
  salesQuotas: SalesQuotaConfig[];
  purchaseRequisitions: PurchaseRequisition[];
  fxLastPostedPeriod?: string;
  fxLastClosingRate?: number;
}
