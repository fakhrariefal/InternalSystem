export type UserRole =
  | 'Direktur'
  | 'Manager'
  | 'Purchasing'
  | 'Warehouse'
  | 'Sales'
  | 'Finance'
  | 'Viewer'
  | 'Angel Investor';

export type CurrencyCode = 'IDR' | 'USD';

export type PoStatus =
  | 'Draft'
  | 'Open'
  | 'Submitted'
  | 'Approved by Manager'
  | 'Ordered'
  | 'Partially Received'
  | 'Fully Received'
  | 'Closed'
  | 'Cancelled';

export type SoStatus =
  | 'Draft'
  | 'Open'
  | 'Confirmed'
  | 'Partially Delivered'
  | 'Fully Delivered'
  | 'Invoiced'
  | 'Closed'
  | 'Cancelled';

export type SapDocumentStatus =
  | 'Draft'
  | 'Open'
  | 'Partially Delivered'
  | 'Partially Received'
  | 'Closed'
  | 'Cancelled';

export type GoodsReceiptStatus =
  | 'Draft'
  | 'Open'
  | 'Partially Received'
  | 'Closed'
  | 'Cancelled';

export type DeliveryOrderStatus =
  | 'Draft'
  | 'Open'
  | 'Partially Delivered'
  | 'Closed'
  | 'Cancelled';

export type SapInvoiceStatus =
  | 'Draft'
  | 'Open'
  | 'Partially Paid'
  | 'Paid'
  | 'Closed'
  | 'Cancelled';

export type SapThreeWayMatchStatus =
  | 'PENDING'
  | 'MATCHED'
  | 'PARTIAL_GR'
  | 'PARTIAL_DO'
  | 'VARIANCE_BLOCKED';

export type StockMovementType =
  | 'GOODS_RECEIPT'
  | 'GOODS_ISSUE'
  | 'TRANSFER'
  | 'STOCK_OPNAME';

export type LedgerType = 'AP' | 'AR';
export type InvoiceStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export type AccountCategory = 'Aset' | 'Kewajiban' | 'Ekuitas' | 'Pendapatan' | 'Beban';
export type NormalBalance = 'Debit' | 'Kredit';
export type JournalEntryType =
  | 'Jurnal Umum'
  | 'Pembelian (AP)'
  | 'Penjualan (AR)'
  | 'Kas & Bank'
  | 'Penyesuaian';
export type JournalStatus = 'Posted' | 'Void';
export type PostingPeriodStatus = 'Open' | 'Locked' | 'Closed';

export type InventoryValuationMethod = 'FIFO' | 'MOVING_AVERAGE';
export type LandedCostAllocationMethod = 'VALUE' | 'WEIGHT' | 'QTY';
export type LandedCostStatus = 'Draft' | 'Posted' | 'Cancelled';
export type LandedCostCreditAccountType = 'AP' | 'CASH_BANK' | 'GRNI';

export type AppModule =
  | 'dashboard'
  | 'crm'
  | 'master'
  | 'catalog'
  | 'purchasing'
  | 'mrp'
  | 'inventory'
  | 'sales'
  | 'accounting'
  | 'reports'
  | 'hr'
  | 'system';

export const BLUEPRINT_CONSTRAINTS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX_LENGTH: 128,
  NAME_MAX_LENGTH: 160,
  PRODUCT_NAME_MAX_LENGTH: 180,
  SKU_MAX_LENGTH: 40,
  NOTES_MAX_LENGTH: 600,
  ADDRESS_MAX_LENGTH: 400,
  MAX_ORDER_ITEMS: 50,
  MAX_ATTACHMENTS: 5,
} as const;

export interface UserProfile {
  uid: string;
  authUserId?: string;
  companyId?: string;
  email: string;
  displayName: string;
  role: UserRole;
  department?: string;
  active: boolean;
  photoURL?: string;
  claimedFromUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export type SupplierCategory = string;
export type TaxPkpStatus = 'PKP' | 'Non-PKP';
export type SupplierPaymentScheme = 'CBD' | 'COD' | 'TOP';
export type BuyerPaymentScheme = 'CBD' | 'TOP 14 Hari' | 'TOP 30 Hari';
export type PaymentTermOption =
  | 'CBD'
  | 'COD'
  | 'TOP 14 Hari Kalender'
  | 'TOP 30 Hari Kalender'
  | 'TOP 45 Hari Kalender'
  | 'Custom';
export type IncotermOption =
  | 'DDP - Franco Lokasi Pembeli'
  | 'EXW - Loco Gudang Penjual'
  | 'DAP'
  | 'CIP';
export type PartnerVerificationStatus = 'Pending' | 'Verified' | 'Blacklisted';

export interface Supplier {
  id: string;
  code: string;
  name: string;
  vendorCategory?: SupplierCategory;
  nib?: string;
  npwp?: string;
  taxStatus?: TaxPkpStatus;
  address?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  bankName?: string;
  bankAccount?: string;
  paymentScheme?: SupplierPaymentScheme;
  paymentTermDays: number;
  leadTimeDays?: number;
  defaultCurrency: CurrencyCode;
  nibDocUrl?: string;
  nibFileName?: string;
  npwpDocUrl?: string;
  npwpFileName?: string;
  ktpDirectorDocUrl?: string;
  ktpDirectorFileName?: string;
  verificationStatus?: PartnerVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerPriceTier {
  productId: string;
  unitPrice: number;
  currency?: CurrencyCode;
  minQty?: number;
  validUntil?: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  nib?: string;
  npwp?: string;
  taxStatus?: TaxPkpStatus;
  address?: string;
  billingAddress?: string;
  shippingAddress?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  picPurchasingName?: string;
  picPurchasingPhone?: string;
  picWarehouseName?: string;
  picWarehousePhone?: string;
  picFinanceName?: string;
  picFinancePhone?: string;
  paymentScheme?: BuyerPaymentScheme;
  creditLimit: number;
  paymentTermDays: number;
  contractPrices?: CustomerPriceTier[];
  nibDocUrl?: string;
  nibFileName?: string;
  npwpDocUrl?: string;
  npwpFileName?: string;
  verificationStatus?: PartnerVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  address?: string;
  picName?: string;
  phone?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  code: string;
  name: string;
  description?: string;
  createdAt: string;
}

export interface Uom {
  id: string;
  code: string;
  name: string;
  createdAt: string;
}

export type ProductStockPolicy = 'STOCKED' | 'NON_STOCK';

export interface Product {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName?: string;
  catalogCategoryId?: string;
  subCategoryId?: string | null;
  subCategoryName?: string;
  subSubCategoryId?: string | null;
  subSubCategoryName?: string;
  brand?: string;
  uomCode: string;
  description?: string;
  descriptionHtml?: string;
  highlights?: string;
  imageUrl?: string;
  galleryImages?: string[];
  variants?: CatalogVariation[];
  buyPrice: number;
  sellPrice: number;
  currency: CurrencyCode;
  valuationMethod?: InventoryValuationMethod;
  unitWeightKg?: number;
  movingAvgCostIdr?: number;
  minStock: number;
  maxStock: number;
  primarySupplierId?: string | null;
  moq?: number;
  leadTimeDays?: number;
  stockPolicy?: ProductStockPolicy;
  trackSerialOrExpiry?: boolean;
  isService?: boolean;
  warehouseStocks: Record<string, number>;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type DocumentApprovalStatus =
  | 'Not Required'
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected';

export interface OrderItem {
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  qty: number;
  fulfilledQty: number;
  unitPrice: number;
  listPrice?: number;
  discountPercent?: number;
  lineTotal: number;
  isService?: boolean;
}

export interface OrderLog {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  note?: string;
  timestamp: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName?: string;
  warehouseId: string;
  warehouseName?: string;
  currency: CurrencyCode;
  exchangeRate: number;
  status: PoStatus;
  items: OrderItem[];
  subtotal?: number;
  taxAmount?: number;
  totalAmount: number;
  expectedDate?: string;
  notes?: string;
  paymentTerm?: string;
  paymentTermCustom?: string;
  incoterm?: string;
  deliveryLocation?: string;
  termsAndConditions?: string;
  attachmentUrls?: string[];
  approvalTierRequired?: 'Manager' | 'Direktur';
  approvalStatus?: DocumentApprovalStatus;
  approvalRequestId?: string;
  directorApprovedBy?: string;
  createdBy: string;
  createdByName?: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
  logs?: OrderLog[];
}

export interface SalesOrder {
  id: string;
  soNumber: string;
  customerId: string;
  customerName?: string;
  warehouseId: string;
  warehouseName?: string;
  currency: CurrencyCode;
  status: SoStatus;
  items: OrderItem[];
  subtotal?: number;
  taxAmount?: number;
  totalAmount: number;
  dueDate?: string;
  invoiceNumber?: string;
  taxInvoiceNumber?: string;
  quotationId?: string;
  quotationNumber?: string;
  podImageUrl?: string;
  podFileName?: string;
  podReceiverName?: string;
  podTimestamp?: string;
  notes?: string;
  paymentTerm?: string;
  paymentTermCustom?: string;
  incoterm?: string;
  deliveryLocation?: string;
  termsAndConditions?: string;
  approvalStatus?: DocumentApprovalStatus;
  approvalRequestId?: string;
  maxDiscountPercent?: number;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type QuotationStatus =
  | 'Draft'
  | 'Sent'
  | 'Accepted'
  | 'Rejected'
  | 'Expired'
  | 'Converted';

export interface SalesQuotation {
  id: string;
  quotationNumber: string;
  customerId: string;
  customerName?: string;
  warehouseId: string;
  warehouseName?: string;
  currency: CurrencyCode;
  status: QuotationStatus;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  validUntil: string;
  validityPeriod?: string;
  leadTime?: string;
  paymentTerm?: string;
  paymentTermCustom?: string;
  incoterm?: string;
  deliveryLocation?: string;
  termsAndConditions?: string;
  openingText?: string;
  notes?: string;
  convertedSoId?: string;
  convertedSoNumber?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type RfqStatus = 'Draft' | 'Open' | 'Awarded' | 'Cancelled';

export interface VendorRfqQuote {
  supplierId: string;
  supplierName: string;
  currency: CurrencyCode;
  unitPrices: Record<string, number>;
  leadTimeDays: number;
  notes?: string;
  submittedAt: string;
}

export interface VendorRfq {
  id: string;
  rfqNumber: string;
  title: string;
  warehouseId: string;
  warehouseName?: string;
  deadlineDate: string;
  status: RfqStatus;
  items: OrderItem[];
  invitedSupplierIds: string[];
  quotes: VendorRfqQuote[];
  awardedSupplierId?: string;
  awardedPoId?: string;
  awardedPoNumber?: string;
  openingText?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type GoodsReturnType = 'PURCHASE_RETURN' | 'SALES_RETURN';
export type GoodsReturnStatus = 'Pending' | 'Completed' | 'Cancelled';

export interface GoodsReturnItem {
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  reason?: string;
}

export interface GoodsReturn {
  id: string;
  returnNumber: string;
  returnType: GoodsReturnType;
  status: GoodsReturnStatus;
  referenceOrderId: string;
  referenceOrderNumber: string;
  counterpartyId: string;
  counterpartyName: string;
  warehouseId: string;
  warehouseName?: string;
  currency: CurrencyCode;
  returnDate: string;
  items: GoodsReturnItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  reason: string;
  createdBy: string;
  createdByName?: string;
  completedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type InventoryBatchStatus = 'Active' | 'Quarantine' | 'Expired' | 'Depleted';

export interface InventoryBatch {
  id: string;
  productId: string;
  productSku?: string;
  productName?: string;
  warehouseId: string;
  warehouseName?: string;
  batchNumber: string;
  serialNumber?: string;
  qty: number;
  warrantyUntil?: string;
  expiryDate?: string;
  status: InventoryBatchStatus;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountingPeriodLock {
  id: string;
  periodKey: string;
  locked: boolean;
  notes?: string;
  lockedBy: string;
  lockedByName?: string;
  lockedAt: string;
  updatedAt: string;
}

export interface MonthlyBudget {
  id: string;
  periodKey: string;
  targetRevenueIdr: number;
  maxCogsIdr: number;
  maxOpexIdr: number;
  notes?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  movementNumber: string;
  type: StockMovementType;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  productId: string;
  productSku?: string;
  productName?: string;
  warehouseId: string;
  warehouseName?: string;
  targetWarehouseId?: string;
  targetWarehouseName?: string;
  quantityDelta: number;
  beforeQty: number;
  afterQty: number;
  unitCost?: number;
  unitCostIdr?: number;
  totalCostIdr?: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export interface InvoicePayment {
  id: string;
  amount: number;
  currency: CurrencyCode;
  exchangeRate?: number;
  paymentMethod: string;
  referenceNo?: string;
  notes?: string;
  recordedBy: string;
  recordedByName?: string;
  paidAt: string;
}

export interface AccountingInvoice {
  id: string;
  invoiceNumber: string;
  ledgerType: LedgerType;
  counterpartyId: string;
  counterpartyName?: string;
  referenceOrderId?: string;
  referenceOrderNumber?: string;
  taxInvoiceNumber?: string;
  currency: CurrencyCode;
  exchangeRate?: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: InvoiceStatus;
  issueDate?: string;
  dueDate: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  payments?: InvoicePayment[];
}

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  openingBalanceIdr: number;
  description?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debitIdr: number;
  creditIdr: number;
  memo?: string;
}

export interface JournalEntryLineRow {
  id: string;
  companyId?: string;
  journalEntryId: string;
  lineNumber: number;
  accountId?: string | null;
  accountCode: string;
  accountName: string;
  debitIdr: number;
  creditIdr: number;
  currency?: CurrencyCode;
  exchangeRate?: number;
  foreignAmount?: number;
  memo?: string;
  createdAt?: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  entryDate: string;
  postingDate?: string;
  journalType: JournalEntryType;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  description: string;
  lines: JournalLine[];
  totalDebitIdr: number;
  totalCreditIdr: number;
  status: JournalStatus;
  isAutoGenerated?: boolean;
  sourceModule?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountingPeriod {
  id: string;
  companyId?: string;
  periodCode: string;
  periodName?: string;
  startDate: string;
  endDate: string;
  status: PostingPeriodStatus;
  notes?: string;
  lockedBy?: string | null;
  lockedByName?: string;
  lockedAt?: string | null;
  closedBy?: string | null;
  closedByName?: string;
  closedAt?: string | null;
  createdAt?: string;
  updatedAt: string;
}

export interface GlAccountDetermination {
  id: string;
  companyId?: string;
  inventoryAccountId?: string | null;
  grniAccountId?: string | null;
  cogsAccountId?: string | null;
  revenueAccountId?: string | null;
  arAccountId?: string | null;
  apAccountId?: string | null;
  ppnMasukanAccountId?: string | null;
  ppnKeluaranAccountId?: string | null;
  realizedFxGainAccountId?: string | null;
  realizedFxLossAccountId?: string | null;
  unrealizedFxGainAccountId?: string | null;
  unrealizedFxLossAccountId?: string | null;
  defaultCashBankAccountId?: string | null;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuditChangedFieldValue {
  old_value: unknown;
  new_value: unknown;
}

export interface AuditLog {
  id: string;
  module: string;
  action: string;
  targetId?: string;
  targetLabel?: string;
  tableName?: string;
  recordId?: string;
  changedFields?: Record<string, AuditChangedFieldValue>;
  userId?: string;
  actorId: string;
  actorEmail?: string;
  actorRole: string;
  details?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  targetRoles?: UserRole[];
  readBy?: string[];
  linkModule?: AppModule;
  createdAt: string;
}

export interface CatalogBrand {
  id: string;
  name: string;
  description?: string;
  active: boolean;
}

export interface CatalogVariation {
  id: string;
  attributeType: string;
  name: string;
  sku?: string;
  note?: string;
}

export interface CompanySettings {
  id: string;
  companyName: string;
  tagline?: string;
  npwp?: string;
  address?: string;
  phone?: string;
  email?: string;
  logoUrl?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
  managerApprovalLimitIdr?: number;
  defaultExchangeRateUsdIdr: number;
  taxRatePercent: number;
  isPkp?: boolean;
  supplierCategories?: string[];
  catalogBrands?: CatalogBrand[];
  initialSeedCompleted?: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface CatalogCategory {
  id: string;
  name: string;
  description: string;
  parentId?: string | null;
  level?: 1 | 2 | 3;
  sortOrder: number;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogItem {
  id: string;
  categoryId: string;
  categoryName: string;
  subCategoryId?: string | null;
  subCategoryName?: string;
  subSubCategoryId?: string | null;
  subSubCategoryName?: string;
  brand?: string;
  sourceProductId?: string | null;
  name: string;
  sku?: string;
  description: string;
  descriptionHtml?: string;
  highlights?: string;
  unitLabel?: string;
  priceDisplay?: string;
  imageUrl?: string;
  galleryImages?: string[];
  variants?: CatalogVariation[];
  isFeatured: boolean;
  published: boolean;
  sortOrder: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface GoodsReceiptItem {
  id: string;
  goodsReceiptId: string;
  purchaseOrderId: string;
  poItemIndex: number;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService?: boolean;
  orderedQty: number;
  receivedQty: number;
  invoicedQty: number;
  returnedQty: number;
  unitPrice: number;
  lineTotal: number;
  landedCostIdr?: number;
  unitWeightKg?: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  notes?: string;
}

export interface GoodsReceipt {
  id: string;
  companyId?: string;
  grpoNumber: string;
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  supplierId?: string | null;
  supplierName: string;
  warehouseId?: string | null;
  warehouseName: string;
  receiptDate: string;
  deliveryNoteNumber?: string;
  currency: CurrencyCode;
  exchangeRate: number;
  status: GoodsReceiptStatus;
  isPosted: boolean;
  postedAt?: string;
  postedBy?: string;
  items: GoodsReceiptItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string;
  attachmentUrls?: string[];
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryOrderItem {
  id: string;
  deliveryOrderId: string;
  salesOrderId: string;
  soItemIndex: number;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService?: boolean;
  orderedQty: number;
  deliveredQty: number;
  invoicedQty: number;
  returnedQty: number;
  unitPrice: number;
  lineTotal: number;
  unitCogsIdr?: number;
  totalCogsIdr?: number;
  cogsLocked?: boolean;
  batchNumber?: string;
  serialNumber?: string;
  notes?: string;
}

export interface DeliveryOrder {
  id: string;
  companyId?: string;
  doNumber: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerId?: string | null;
  customerName: string;
  warehouseId?: string | null;
  warehouseName: string;
  deliveryDate: string;
  shippingAddress?: string;
  driverName?: string;
  vehiclePlate?: string;
  trackingNumber?: string;
  podReceiverName?: string;
  podImageUrl?: string;
  podTimestamp?: string;
  currency: CurrencyCode;
  exchangeRate: number;
  status: DeliveryOrderStatus;
  isPosted: boolean;
  postedAt?: string;
  postedBy?: string;
  items: DeliveryOrderItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApInvoiceItem {
  goodsReceiptItemId: string;
  goodsReceiptId: string;
  purchaseOrderId: string;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService?: boolean;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ApInvoice {
  id: string;
  companyId?: string;
  invoiceNumber: string;
  vendorInvoiceNumber?: string;
  taxInvoiceNumber?: string;
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  goodsReceiptId?: string | null;
  goodsReceiptNumber?: string;
  sourceGrpoIds: string[];
  supplierId?: string | null;
  supplierName: string;
  currency: CurrencyCode;
  exchangeRate: number;
  status: SapInvoiceStatus;
  threeWayMatchStatus: SapThreeWayMatchStatus;
  priceLocked: boolean;
  items: ApInvoiceItem[];
  subtotal: number;
  taxAmount: number;
  creditMemoAmount: number;
  debitMemoAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  issueDate: string;
  dueDate: string;
  postedAt?: string;
  postedBy?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArInvoiceItem {
  deliveryOrderItemId: string;
  deliveryOrderId: string;
  salesOrderId: string;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService?: boolean;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ArInvoice {
  id: string;
  companyId?: string;
  invoiceNumber: string;
  taxInvoiceNumber?: string;
  salesOrderId: string;
  salesOrderNumber: string;
  deliveryOrderId?: string | null;
  deliveryOrderNumber?: string;
  sourceDoIds: string[];
  customerId?: string | null;
  customerName: string;
  currency: CurrencyCode;
  exchangeRate: number;
  status: SapInvoiceStatus;
  threeWayMatchStatus: SapThreeWayMatchStatus;
  priceLocked: boolean;
  items: ArInvoiceItem[];
  subtotal: number;
  taxAmount: number;
  creditMemoAmount: number;
  debitMemoAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  issueDate: string;
  dueDate: string;
  postedAt?: string;
  postedBy?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type DocumentReturnType =
  | 'GOODS_RETURN'
  | 'SALES_RETURN'
  | 'AP_CREDIT_MEMO'
  | 'AP_DEBIT_MEMO'
  | 'AR_CREDIT_MEMO'
  | 'AR_DEBIT_MEMO';

export type DocumentReturnStatus = 'Draft' | 'Open' | 'Closed' | 'Cancelled';

export interface DocumentReturnItem {
  id: string;
  documentReturnId: string;
  goodsReceiptItemId?: string | null;
  deliveryOrderItemId?: string | null;
  productId?: string | null;
  sku: string;
  productName: string;
  uomCode: string;
  isService?: boolean;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  reason?: string;
}

export interface DocumentReturn {
  id: string;
  companyId?: string;
  returnNumber: string;
  returnType: DocumentReturnType;
  flowSide: 'PURCHASING' | 'SALES';
  status: DocumentReturnStatus;
  isPosted: boolean;
  affectsStock: boolean;
  referenceOrderId?: string | null;
  referenceOrderNumber?: string;
  goodsReceiptId?: string | null;
  deliveryOrderId?: string | null;
  apInvoiceId?: string | null;
  arInvoiceId?: string | null;
  counterpartyId?: string | null;
  counterpartyName: string;
  warehouseId?: string | null;
  warehouseName?: string;
  currency: CurrencyCode;
  exchangeRate: number;
  returnDate: string;
  items: DocumentReturnItem[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  reason: string;
  postedAt?: string;
  postedBy?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type CostLayerSourceType = 'OPENING' | 'GRPO' | 'LANDED_COST' | 'RETURN' | 'ADJUSTMENT';

export interface InventoryCostLayer {
  id: string;
  companyId?: string;
  productId: string;
  productSku?: string;
  productName?: string;
  warehouseId: string;
  warehouseName?: string;
  goodsReceiptId?: string | null;
  goodsReceiptItemId?: string | null;
  sourceType: CostLayerSourceType;
  sourceDocumentNumber: string;
  layerDate: string;
  valuationMethod: InventoryValuationMethod;
  initialQty: number;
  remainingQty: number;
  baseUnitCostIdr: number;
  landedUnitCostIdr: number;
  unitCostIdr: number;
  totalCostIdr: number;
  batchNumber?: string;
  serialNumber?: string;
  expiryDate?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LandedCostChargeLine {
  id: string;
  costType: 'CUSTOMS_DUTY' | 'OCEAN_FREIGHT' | 'INSURANCE' | 'OTHER';
  label: string;
  amountIdr: number;
  vendorName?: string;
  referenceNo?: string;
}

export interface LandedCostAllocation {
  id: string;
  landedCostId: string;
  goodsReceiptItemId?: string | null;
  productId?: string | null;
  sku: string;
  productName: string;
  warehouseId?: string | null;
  qty: number;
  baseValueIdr: number;
  weightKg: number;
  allocationBasisValue: number;
  allocationRatio: number;
  allocatedCostIdr: number;
  allocatedUnitCostIdr: number;
  newUnitCostIdr: number;
  createdAt?: string;
}

export interface LandedCost {
  id: string;
  companyId?: string;
  landedCostNumber: string;
  goodsReceiptId: string;
  goodsReceiptNumber: string;
  purchaseOrderId?: string | null;
  purchaseOrderNumber?: string;
  allocationMethod: LandedCostAllocationMethod;
  postingDate: string;
  currency: CurrencyCode;
  exchangeRate: number;
  customsDutyIdr: number;
  oceanFreightIdr: number;
  insuranceIdr: number;
  otherChargesIdr: number;
  totalLandedCostIdr: number;
  charges: LandedCostChargeLine[];
  allocations: LandedCostAllocation[];
  vendorName?: string;
  referenceBillNo?: string;
  creditAccountType: LandedCostCreditAccountType;
  status: LandedCostStatus;
  isPosted: boolean;
  postedAt?: string;
  postedBy?: string;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type ApprovalDocumentType = 'SALES_ORDER' | 'PURCHASE_ORDER';
export type ApprovalRuleTriggerType =
  | 'SO_CREDIT_LIMIT_EXCEEDED'
  | 'SO_OVERDUE_AR'
  | 'SO_DISCOUNT_EXCEEDED'
  | 'PO_AMOUNT_THRESHOLD';
export type ApprovalRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
export type ApprovalTriggerReason =
  | 'CREDIT_LIMIT_EXCEEDED'
  | 'OVERDUE_RECEIVABLE'
  | 'DISCOUNT_LIMIT_EXCEEDED'
  | 'PO_AMOUNT_THRESHOLD';

export interface ApprovalRule {
  id: string;
  companyId?: string;
  ruleCode: string;
  ruleName: string;
  documentType: ApprovalDocumentType;
  triggerType: ApprovalRuleTriggerType;
  thresholdAmountIdr: number;
  maxDiscountPercent: number;
  roleMaxDiscounts?: Record<string, number>;
  requiredApproverRole: 'Manager' | 'Direktur';
  escalationAmountIdr: number;
  active: boolean;
  description?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ApprovalRequest {
  id: string;
  companyId?: string;
  requestNumber: string;
  documentType: ApprovalDocumentType;
  documentId: string;
  documentNumber: string;
  counterpartyId?: string | null;
  counterpartyName: string;
  currency: CurrencyCode;
  documentAmount: number;
  documentAmountIdr: number;
  triggerReasons: ApprovalTriggerReason[];
  triggerSummary: string;
  maxDiscountPercent: number;
  customerCreditLimitIdr: number;
  customerOpenArIdr: number;
  customerOverdueArIdr: number;
  requiredApproverRole: 'Manager' | 'Direktur';
  status: ApprovalRequestStatus;
  requestedBy: string;
  requestedByName: string;
  requestedByRole: string;
  requestedAt: string;
  decidedBy?: string | null;
  decidedByName?: string;
  decidedByRole?: string;
  decidedAt?: string;
  decisionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type CrmLeadStage =
  | 'NEW'
  | 'QUALIFIED'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST';

export type CrmLeadSource =
  | 'CATALOG_RFQ'
  | 'WHATSAPP'
  | 'EMAIL'
  | 'REFERRAL'
  | 'OUTBOUND'
  | 'WEBSITE'
  | 'OTHER';

export type CrmActivityType = 'NOTE' | 'CALL' | 'WHATSAPP' | 'EMAIL' | 'MEETING' | 'STAGE_CHANGE';

export interface CrmLeadItem {
  id: string;
  productId?: string;
  sku?: string;
  name: string;
  brand?: string;
  unitLabel?: string;
  qty: number;
  estimatedUnitPrice?: number;
  variantLabel?: string;
  isCustom?: boolean;
}

export interface CrmLead {
  id: string;
  companyId?: string;
  leadCode: string;
  companyName: string;
  contactName: string;
  phone?: string;
  email?: string;
  source: CrmLeadSource;
  stage: CrmLeadStage;
  estimatedValueIdr: number;
  probabilityPercent: number;
  expectedCloseDate?: string;
  nextFollowUpDate?: string;
  ownerId?: string | null;
  ownerName?: string;
  customerId?: string | null;
  convertedQuotationId?: string | null;
  convertedQuotationNumber?: string;
  convertedSoId?: string | null;
  convertedSoNumber?: string;
  lostReason?: string;
  externalRefCode?: string;
  items: CrmLeadItem[];
  notes?: string;
  createdBy?: string | null;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmActivity {
  id: string;
  companyId?: string;
  leadId?: string | null;
  customerId?: string | null;
  activityType: CrmActivityType;
  summary: string;
  outcome?: string;
  followUpDate?: string;
  completed: boolean;
  completedAt?: string;
  createdBy?: string | null;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ErpState {
  users: UserProfile[];
  suppliers: Supplier[];
  customers: Customer[];
  warehouses: Warehouse[];
  categories: Category[];
  uoms: Uom[];
  products: Product[];
  catalogCategories: CatalogCategory[];
  catalogItems: CatalogItem[];
  crmLeads?: CrmLead[];
  crmActivities?: CrmActivity[];
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  salesQuotations: SalesQuotation[];
  vendorRfqs: VendorRfq[];
  goodsReturns: GoodsReturn[];
  goodsReceipts?: GoodsReceipt[];
  deliveryOrders?: DeliveryOrder[];
  apInvoices?: ApInvoice[];
  arInvoices?: ArInvoice[];
  documentReturns?: DocumentReturn[];
  inventoryBatches: InventoryBatch[];
  inventoryCostLayers?: InventoryCostLayer[];
  landedCosts?: LandedCost[];
  periodClosings: AccountingPeriodLock[];
  accountingPeriods?: AccountingPeriod[];
  glAccountDeterminations?: GlAccountDetermination | null;
  budgets: MonthlyBudget[];
  stockMovements: StockMovement[];
  invoices: AccountingInvoice[];
  chartOfAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  auditLogs: AuditLog[];
  approvalRules?: ApprovalRule[];
  approvalRequests?: ApprovalRequest[];
  notifications: AppNotification[];
  settings: CompanySettings;
}

export type MrpUrgencyStatus = 'URGENT_OVERDUE' | 'SHORTAGE' | 'WARNING' | 'OK';

export interface MrpRecommendationItem {
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  categoryName: string;
  warehouseId: string;
  warehouseName: string;
  primarySupplierId: string;
  primarySupplierName: string;
  currency: CurrencyCode;
  unitBuyPrice: number;
  exchangeRate: number;
  moq: number;
  leadTimeDays: number;
  currentOnHand: number;
  openPoQty: number;
  openSoQty: number;
  minSafetyStock: number;
  maxStock: number;
  projectedAvailableStock: number;
  netRequirementQty: number;
  recommendedOrderQty: number;
  requiredDate: string;
  recommendedOrderDate: string;
  estimatedCostOrigin: number;
  estimatedCostIdr: number;
  urgencyStatus: MrpUrgencyStatus;
}

export interface MrpSupplierPoGroupItem {
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  requiredDate: string;
  orderDate: string;
  moq: number;
  leadTimeDays: number;
}

export interface MrpSupplierPoGroup {
  supplierId: string;
  supplierName: string;
  supplierVerified: boolean;
  warehouseId: string;
  warehouseName: string;
  currency: CurrencyCode;
  exchangeRate: number;
  expectedDate: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  totalAmountIdr: number;
  items: MrpSupplierPoGroupItem[];
}

