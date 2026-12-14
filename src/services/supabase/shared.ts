import { supabase } from '../../lib/supabase';
import { logger } from '../../utils/logger';
import {
  compressImageFile,
  ERP_STORAGE_BUCKET,
  extractStoragePathFromUrl,
  fileToCompressedDataUrl,
  isCompressibleImageFile,
} from '../../utils/mediaUtils';

export type ErpTableName =
  | 'profiles'
  | 'companies'
  | 'warehouses'
  | 'categories'
  | 'uoms'
  | 'suppliers'
  | 'customers'
  | 'products'
  | 'purchase_orders'
  | 'purchase_order_logs'
  | 'sales_quotations'
  | 'sales_orders'
  | 'vendor_rfqs'
  | 'goods_returns'
  | 'inventory_batches'
  | 'stock_movements'
  | 'invoices'
  | 'invoice_payments'
  | 'chart_of_accounts'
  | 'journal_entries'
  | 'accounting_period_locks'
  | 'monthly_budgets'
  | 'audit_logs'
  | 'notifications'
  | 'catalog_categories'
  | 'catalog_items';

export type LogicalCollectionKey =
  | 'users'
  | 'suppliers'
  | 'customers'
  | 'warehouses'
  | 'categories'
  | 'uoms'
  | 'products'
  | 'catalogCategories'
  | 'catalogItems'
  | 'purchaseOrders'
  | 'salesOrders'
  | 'salesQuotations'
  | 'vendorRfqs'
  | 'goodsReturns'
  | 'inventoryBatches'
  | 'periodClosings'
  | 'budgets'
  | 'stockMovements'
  | 'invoices'
  | 'chartOfAccounts'
  | 'journalEntries'
  | 'auditLogs'
  | 'notifications'
  | 'settings';

export const COLLECTION_TO_TABLE: Record<LogicalCollectionKey, ErpTableName> = {
  users: 'profiles',
  suppliers: 'suppliers',
  customers: 'customers',
  warehouses: 'warehouses',
  categories: 'categories',
  uoms: 'uoms',
  products: 'products',
  catalogCategories: 'catalog_categories',
  catalogItems: 'catalog_items',
  purchaseOrders: 'purchase_orders',
  salesOrders: 'sales_orders',
  salesQuotations: 'sales_quotations',
  vendorRfqs: 'vendor_rfqs',
  goodsReturns: 'goods_returns',
  inventoryBatches: 'inventory_batches',
  periodClosings: 'accounting_period_locks',
  budgets: 'monthly_budgets',
  stockMovements: 'stock_movements',
  invoices: 'invoices',
  chartOfAccounts: 'chart_of_accounts',
  journalEntries: 'journal_entries',
  auditLogs: 'audit_logs',
  notifications: 'notifications',
  settings: 'companies',
};

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function makeUuid(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function toNullableUuid(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

export function num(val: unknown, fallback: number = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function str(val: unknown, fallback: string = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

export function iso(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export function throwIfError(
  error: { message: string; code?: string; details?: string } | null,
  context: string
): void {
  if (!error) return;
  const msg = error.details ? `${error.message} (${error.details})` : error.message;
  throw new Error(`[${context}] ${msg}`);
}

export function isTableMissingError(error: { code?: string; message: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|schema cache/i.test(error.message)
  );
}

export function isRpcMissingError(error: { code?: string; message: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /could not find the function|does not exist/i.test(error.message)
  );
}

const ALLOWED_PARTNER_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file dokumen.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return fileToCompressedDataUrl(file, {
    maxDimension: 1200,
    targetBytes: 150 * 1024,
  });
}

export async function deleteStorageFilesByUrls(
  urls: Array<string | undefined | null>
): Promise<void> {
  const paths: string[] = [];
  const seen = new Set<string>();

  for (const url of urls) {
    if (!url || typeof url !== 'string') continue;
    if (url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke failure
      }
      continue;
    }
    const path = extractStoragePathFromUrl(url, ERP_STORAGE_BUCKET);
    if (path && !seen.has(path)) {
      seen.add(path);
      paths.push(path);
    }
  }

  if (paths.length === 0) return;

  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    try {
      const { error } = await supabase.storage.from(ERP_STORAGE_BUCKET).remove(chunk);
      if (error) {
        logger.warn('[Storage cleanup warning]', error.message);
      }
    } catch (err) {
      logger.warn('[Storage cleanup warning]', err);
    }
  }
}

export async function uploadFileToStorage(
  folder: 'products' | 'catalog' | 'po-documents' | 'company' | 'partner-docs' | 'pod-docs',
  file: File,
  companyId?: string
): Promise<string> {
  const preparedFile = isCompressibleImageFile(file)
    ? await compressImageFile(file, {
        maxDimension: folder === 'products' || folder === 'catalog' ? 900 : 1280,
        targetBytes: folder === 'products' || folder === 'catalog' ? 100 * 1024 : 160 * 1024,
      })
    : file;

  const safeName = preparedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const prefix = companyId ? `${companyId}/${folder}` : folder;
  const path = `${prefix}/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from(ERP_STORAGE_BUCKET).upload(path, preparedFile, {
    cacheControl: '3600',
    upsert: false,
    ...(preparedFile.type ? { contentType: preparedFile.type } : {}),
  });
  if (error) {
    throw new Error(error.message);
  }
  const { data } = supabase.storage.from(ERP_STORAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadPartnerDocument(
  file: File,
  mode: 'supabase' | 'preview',
  folder: 'partner-docs' | 'pod-docs' | 'po-documents' = 'partner-docs',
  companyId?: string
): Promise<{ url: string; fileName: string }> {
  const mime = (file.type || '').toLowerCase();
  const isImage = isCompressibleImageFile(file);
  const extAllowed = /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(file.name);
  if (!ALLOWED_PARTNER_DOC_MIMES.has(mime) && !isImage && !extAllowed) {
    throw new Error('Format file harus PDF, JPG, PNG, atau WEBP.');
  }

  const maxRawBytes = isImage ? 20 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size > maxRawBytes) {
    throw new Error(
      isImage
        ? `Ukuran foto "${file.name}" melebihi batas 20 MB sebelum kompresi.`
        : `Ukuran file PDF "${file.name}" melebihi batas maksimum 5 MB.`
    );
  }

  if (mode === 'preview') {
    const url = isImage
      ? await compressImageToDataUrl(file)
      : await readFileAsDataUrl(file).catch(() => URL.createObjectURL(file));
    return { url, fileName: file.name };
  }

  try {
    const storageUrl = await uploadFileToStorage(folder, file, companyId);
    return { url: storageUrl, fileName: file.name };
  } catch {
    if (isImage) {
      const compressed = await compressImageToDataUrl(file);
      if (compressed.length <= 280000) {
        return { url: compressed, fileName: file.name };
      }
      throw new Error(`Gambar "${file.name}" terlalu besar untuk disimpan. Perkecil resolusi gambar (< 200 KB).`);
    }
    if (file.size <= 200 * 1024) {
      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl.length <= 290000) {
        return { url: dataUrl, fileName: file.name };
      }
    }
    throw new Error(
      `Upload file "${file.name}" gagal (Storage bucket belum siap & ukuran PDF > 200 KB). Gunakan file PDF <= 200 KB atau format JPG/PNG.`
    );
  }
}

export async function uploadPodDocument(
  file: File,
  mode: 'supabase' | 'preview',
  companyId?: string
): Promise<{ url: string; fileName: string }> {
  return uploadPartnerDocument(file, mode, 'pod-docs', companyId);
}

export async function uploadCatalogImage(
  file: File,
  mode: 'supabase' | 'preview',
  companyId?: string
): Promise<string> {
  if (!isCompressibleImageFile(file) && !file.type.startsWith('image/')) {
    throw new Error('File foto produk katalog harus berupa gambar (JPG, PNG, WEBP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`Ukuran gambar "${file.name}" melebihi batas 15 MB.`);
  }
  if (mode === 'preview') {
    return fileToCompressedDataUrl(file, {
      maxDimension: 720,
      targetBytes: 85 * 1024,
    });
  }
  try {
    return await uploadFileToStorage('catalog', file, companyId);
  } catch {
    const compressed = await fileToCompressedDataUrl(file, {
      maxDimension: 720,
      targetBytes: 85 * 1024,
    });
    if (compressed.length <= 250000) {
      return compressed;
    }
    throw new Error('Foto katalog terlalu besar untuk disimpan. Gunakan resolusi gambar lebih kecil.');
  }
}

const CAMEL_TO_SNAKE_FIELD: Record<string, string> = {
  companyId: 'company_id',
  authUserId: 'auth_user_id',
  companyName: 'company_name',
  logoUrl: 'logo_url',
  bankName: 'bank_name',
  bankAccountNumber: 'bank_account_number',
  bankAccountHolder: 'bank_account_holder',
  managerApprovalLimitIdr: 'manager_approval_limit_idr',
  defaultExchangeRateUsdIdr: 'default_exchange_rate_usd_idr',
  taxRatePercent: 'tax_rate_percent',
  isPkp: 'is_pkp',
  supplierCategories: 'supplier_categories',
  initialSeedCompleted: 'initial_seed_completed',
  updatedBy: 'updated_by',
  updatedAt: 'updated_at',
  createdAt: 'created_at',
  displayName: 'display_name',
  photoURL: 'photo_url',
  claimedFromUserId: 'claimed_from_user_id',
  picName: 'pic_name',
  vendorCategory: 'vendor_category',
  taxStatus: 'tax_status',
  contactPerson: 'contact_person',
  bankAccount: 'bank_account',
  paymentScheme: 'payment_scheme',
  paymentTermDays: 'payment_term_days',
  defaultCurrency: 'default_currency',
  nibDocUrl: 'nib_doc_url',
  nibFileName: 'nib_file_name',
  npwpDocUrl: 'npwp_doc_url',
  npwpFileName: 'npwp_file_name',
  ktpDirectorDocUrl: 'ktp_director_doc_url',
  ktpDirectorFileName: 'ktp_director_file_name',
  verificationStatus: 'verification_status',
  verifiedBy: 'verified_by',
  verifiedAt: 'verified_at',
  createdBy: 'created_by',
  createdByName: 'created_by_name',
  billingAddress: 'billing_address',
  shippingAddress: 'shipping_address',
  picPurchasingName: 'pic_purchasing_name',
  picPurchasingPhone: 'pic_purchasing_phone',
  picWarehouseName: 'pic_warehouse_name',
  picWarehousePhone: 'pic_warehouse_phone',
  picFinanceName: 'pic_finance_name',
  picFinancePhone: 'pic_finance_phone',
  creditLimit: 'credit_limit',
  contractPrices: 'contract_prices',
  categoryId: 'category_id',
  categoryName: 'category_name',
  uomCode: 'uom_code',
  imageUrl: 'image_url',
  buyPrice: 'buy_price',
  sellPrice: 'sell_price',
  minStock: 'min_stock',
  maxStock: 'max_stock',
  trackSerialOrExpiry: 'track_serial_or_expiry',
  isService: 'is_service',
  warehouseStocks: 'warehouse_stocks',
  poNumber: 'po_number',
  supplierId: 'supplier_id',
  supplierName: 'supplier_name',
  warehouseId: 'warehouse_id',
  warehouseName: 'warehouse_name',
  exchangeRate: 'exchange_rate',
  taxAmount: 'tax_amount',
  totalAmount: 'total_amount',
  expectedDate: 'expected_date',
  paymentTerm: 'payment_term',
  paymentTermCustom: 'payment_term_custom',
  deliveryLocation: 'delivery_location',
  termsAndConditions: 'terms_and_conditions',
  attachmentUrls: 'attachment_urls',
  approvalTierRequired: 'approval_tier_required',
  directorApprovedBy: 'director_approved_by',
  approvedBy: 'approved_by',
  quotationNumber: 'quotation_number',
  customerId: 'customer_id',
  customerName: 'customer_name',
  validUntil: 'valid_until',
  validityPeriod: 'validity_period',
  leadTime: 'lead_time',
  openingText: 'opening_text',
  convertedSoId: 'converted_so_id',
  convertedSoNumber: 'converted_so_number',
  soNumber: 'so_number',
  dueDate: 'due_date',
  invoiceNumber: 'invoice_number',
  taxInvoiceNumber: 'tax_invoice_number',
  quotationId: 'quotation_id',
  podImageUrl: 'pod_image_url',
  podFileName: 'pod_file_name',
  podReceiverName: 'pod_receiver_name',
  podTimestamp: 'pod_timestamp',
  rfqNumber: 'rfq_number',
  deadlineDate: 'deadline_date',
  invitedSupplierIds: 'invited_supplier_ids',
  awardedSupplierId: 'awarded_supplier_id',
  awardedPoId: 'awarded_po_id',
  awardedPoNumber: 'awarded_po_number',
  returnNumber: 'return_number',
  returnType: 'return_type',
  referenceOrderId: 'reference_order_id',
  referenceOrderNumber: 'reference_order_number',
  counterpartyId: 'counterparty_id',
  counterpartyName: 'counterparty_name',
  returnDate: 'return_date',
  completedBy: 'completed_by',
  productId: 'product_id',
  productSku: 'product_sku',
  productName: 'product_name',
  batchNumber: 'batch_number',
  serialNumber: 'serial_number',
  warrantyUntil: 'warranty_until',
  expiryDate: 'expiry_date',
  movementNumber: 'movement_number',
  referenceType: 'reference_type',
  referenceId: 'reference_id',
  referenceNumber: 'reference_number',
  targetWarehouseId: 'target_warehouse_id',
  targetWarehouseName: 'target_warehouse_name',
  quantityDelta: 'quantity_delta',
  beforeQty: 'before_qty',
  afterQty: 'after_qty',
  unitCost: 'unit_cost',
  ledgerType: 'ledger_type',
  paidAmount: 'paid_amount',
  balanceDue: 'balance_due',
  issueDate: 'issue_date',
  normalBalance: 'normal_balance',
  openingBalanceIdr: 'opening_balance_idr',
  entryNumber: 'entry_number',
  entryDate: 'entry_date',
  journalType: 'journal_type',
  totalDebitIdr: 'total_debit_idr',
  totalCreditIdr: 'total_credit_idr',
  periodKey: 'period_key',
  lockedBy: 'locked_by',
  lockedByName: 'locked_by_name',
  lockedAt: 'locked_at',
  targetRevenueIdr: 'target_revenue_idr',
  maxCogsIdr: 'max_cogs_idr',
  maxOpexIdr: 'max_opex_idr',
  targetId: 'target_id',
  targetLabel: 'target_label',
  actorId: 'actor_id',
  actorName: 'actor_name',
  actorEmail: 'actor_email',
  actorRole: 'actor_role',
  recordedBy: 'recorded_by',
  recordedByName: 'recorded_by_name',
  paidAt: 'paid_at',
  paymentMethod: 'payment_method',
  referenceNo: 'reference_no',
  invoiceId: 'invoice_id',
  purchaseOrderId: 'purchase_order_id',
  salesOrderId: 'sales_order_id',
  userId: 'user_id',
  profileId: 'profile_id',
  targetRoles: 'target_roles',
  readBy: 'read_by',
  linkModule: 'link_module',
  sortOrder: 'sort_order',
  unitLabel: 'unit_label',
  priceDisplay: 'price_display',
  isFeatured: 'is_featured',
  catalogBrands: 'catalog_brands',
  catalogCategoryId: 'catalog_category_id',
  parentId: 'parent_id',
  subCategoryId: 'sub_category_id',
  subCategoryName: 'sub_category_name',
  subSubCategoryId: 'sub_sub_category_id',
  subSubCategoryName: 'sub_sub_category_name',
  sourceProductId: 'source_product_id',
  descriptionHtml: 'description_html',
  galleryImages: 'gallery_images',
  primarySupplierId: 'primary_supplier_id',
  leadTimeDays: 'lead_time_days',
  stockPolicy: 'stock_policy',
};

const NULLABLE_UUID_COLUMNS = new Set([
  'auth_user_id',
  'claimed_from_user_id',
  'category_id',
  'catalog_category_id',
  'parent_id',
  'sub_category_id',
  'sub_sub_category_id',
  'source_product_id',
  'supplier_id',
  'customer_id',
  'warehouse_id',
  'target_warehouse_id',
  'product_id',
  'verified_by',
  'created_by',
  'approved_by',
  'director_approved_by',
  'updated_by',
  'completed_by',
  'locked_by',
  'recorded_by',
  'actor_id',
  'quotation_id',
  'converted_so_id',
  'awarded_supplier_id',
  'awarded_po_id',
  'reference_order_id',
  'counterparty_id',
  'reference_id',
]);

export const TABLE_ALLOWED_COLUMNS: Record<ErpTableName, ReadonlySet<string>> = {
  companies: new Set([
    'id', 'company_name', 'tagline', 'npwp', 'address', 'phone', 'email', 'logo_url',
    'bank_name', 'bank_account_number', 'bank_account_holder', 'manager_approval_limit_idr',
    'default_exchange_rate_usd_idr', 'tax_rate_percent', 'is_pkp', 'supplier_categories',
    'catalog_brands', 'initial_seed_completed', 'updated_by', 'created_at', 'updated_at',
  ]),
  profiles: new Set([
    'id', 'auth_user_id', 'company_id', 'email', 'display_name', 'role', 'department',
    'active', 'photo_url', 'claimed_from_user_id', 'created_at', 'updated_at',
  ]),
  warehouses: new Set([
    'id', 'company_id', 'code', 'name', 'address', 'pic_name', 'phone', 'active',
    'created_at', 'updated_at',
  ]),
  categories: new Set(['id', 'company_id', 'code', 'name', 'description', 'created_at']),
  uoms: new Set(['id', 'company_id', 'code', 'name', 'created_at']),
  suppliers: new Set([
    'id', 'company_id', 'code', 'name', 'vendor_category', 'nib', 'npwp', 'tax_status',
    'address', 'contact_person', 'phone', 'email', 'bank_name', 'bank_account',
    'payment_scheme', 'payment_term_days', 'default_currency', 'nib_doc_url', 'nib_file_name',
    'npwp_doc_url', 'npwp_file_name', 'ktp_director_doc_url', 'ktp_director_file_name',
    'verification_status', 'verified_by', 'verified_at', 'active', 'created_by',
    'created_at', 'updated_at',
  ]),
  customers: new Set([
    'id', 'company_id', 'code', 'name', 'nib', 'npwp', 'tax_status', 'address',
    'billing_address', 'shipping_address', 'contact_person', 'phone', 'email',
    'pic_purchasing_name', 'pic_purchasing_phone', 'pic_warehouse_name', 'pic_warehouse_phone',
    'pic_finance_name', 'pic_finance_phone', 'payment_scheme', 'credit_limit',
    'payment_term_days', 'contract_prices', 'nib_doc_url', 'nib_file_name', 'npwp_doc_url',
    'npwp_file_name', 'verification_status', 'verified_by', 'verified_at', 'active',
    'created_by', 'created_at', 'updated_at',
  ]),
  products: new Set([
    'id', 'company_id', 'sku', 'name', 'category_id', 'category_name',
    'catalog_category_id', 'sub_category_id', 'sub_category_name',
    'sub_sub_category_id', 'sub_sub_category_name', 'brand', 'uom_code',
    'description', 'description_html', 'highlights', 'image_url', 'gallery_images',
    'variants', 'buy_price', 'sell_price', 'currency', 'min_stock',
    'max_stock', 'primary_supplier_id', 'moq', 'lead_time_days', 'stock_policy',
    'track_serial_or_expiry', 'is_service', 'warehouse_stocks', 'active',
    'created_by', 'created_at', 'updated_at',
  ]),
  purchase_orders: new Set([
    'id', 'company_id', 'po_number', 'supplier_id', 'supplier_name', 'warehouse_id',
    'warehouse_name', 'currency', 'exchange_rate', 'status', 'items', 'subtotal',
    'tax_amount', 'total_amount', 'expected_date', 'notes', 'payment_term',
    'payment_term_custom', 'incoterm', 'delivery_location', 'terms_and_conditions',
    'attachment_urls', 'approval_tier_required', 'director_approved_by', 'created_by',
    'created_by_name', 'approved_by', 'created_at', 'updated_at',
  ]),
  purchase_order_logs: new Set([
    'id', 'company_id', 'purchase_order_id', 'action', 'actor_id', 'actor_name',
    'note', 'timestamp',
  ]),
  sales_quotations: new Set([
    'id', 'company_id', 'quotation_number', 'customer_id', 'customer_name', 'warehouse_id',
    'warehouse_name', 'currency', 'status', 'items', 'subtotal', 'tax_amount',
    'total_amount', 'valid_until', 'validity_period', 'lead_time', 'payment_term',
    'payment_term_custom', 'incoterm', 'delivery_location', 'terms_and_conditions',
    'opening_text', 'notes', 'converted_so_id', 'converted_so_number', 'created_by',
    'created_by_name', 'created_at', 'updated_at',
  ]),
  sales_orders: new Set([
    'id', 'company_id', 'so_number', 'customer_id', 'customer_name', 'warehouse_id',
    'warehouse_name', 'currency', 'status', 'items', 'subtotal', 'tax_amount',
    'total_amount', 'due_date', 'invoice_number', 'tax_invoice_number', 'quotation_id',
    'quotation_number', 'pod_image_url', 'pod_file_name', 'pod_receiver_name',
    'pod_timestamp', 'notes', 'payment_term', 'payment_term_custom', 'incoterm',
    'delivery_location', 'terms_and_conditions', 'created_by', 'created_by_name',
    'created_at', 'updated_at',
  ]),
  vendor_rfqs: new Set([
    'id', 'company_id', 'rfq_number', 'title', 'warehouse_id', 'warehouse_name',
    'deadline_date', 'status', 'items', 'invited_supplier_ids', 'quotes',
    'awarded_supplier_id', 'awarded_po_id', 'awarded_po_number', 'opening_text', 'notes',
    'created_by', 'created_by_name', 'created_at', 'updated_at',
  ]),
  goods_returns: new Set([
    'id', 'company_id', 'return_number', 'return_type', 'status', 'reference_order_id',
    'reference_order_number', 'counterparty_id', 'counterparty_name', 'warehouse_id',
    'warehouse_name', 'currency', 'return_date', 'items', 'subtotal', 'tax_amount',
    'total_amount', 'reason', 'created_by', 'created_by_name', 'completed_by',
    'created_at', 'updated_at',
  ]),
  inventory_batches: new Set([
    'id', 'company_id', 'product_id', 'product_sku', 'product_name', 'warehouse_id',
    'warehouse_name', 'batch_number', 'serial_number', 'qty', 'warranty_until',
    'expiry_date', 'status', 'notes', 'created_by', 'created_at', 'updated_at',
  ]),
  stock_movements: new Set([
    'id', 'company_id', 'movement_number', 'type', 'reference_type', 'reference_id',
    'reference_number', 'product_id', 'product_sku', 'product_name', 'warehouse_id',
    'warehouse_name', 'target_warehouse_id', 'target_warehouse_name', 'quantity_delta',
    'before_qty', 'after_qty', 'unit_cost', 'notes', 'created_by', 'created_by_name',
    'created_at',
  ]),
  invoices: new Set([
    'id', 'company_id', 'invoice_number', 'ledger_type', 'counterparty_id',
    'counterparty_name', 'reference_order_id', 'reference_order_number',
    'tax_invoice_number', 'currency', 'exchange_rate', 'total_amount', 'paid_amount',
    'balance_due', 'status', 'issue_date', 'due_date', 'created_by', 'created_at',
    'updated_at',
  ]),
  invoice_payments: new Set([
    'id', 'company_id', 'invoice_id', 'amount', 'currency', 'exchange_rate',
    'payment_method', 'reference_no', 'notes', 'recorded_by', 'recorded_by_name',
    'paid_at',
  ]),
  chart_of_accounts: new Set([
    'id', 'company_id', 'code', 'name', 'category', 'normal_balance',
    'opening_balance_idr', 'description', 'active', 'created_by', 'created_at',
    'updated_at',
  ]),
  journal_entries: new Set([
    'id', 'company_id', 'entry_number', 'entry_date', 'journal_type', 'reference_type',
    'reference_id', 'reference_number', 'description', 'lines', 'total_debit_idr',
    'total_credit_idr', 'status', 'created_by', 'created_by_name', 'created_at',
    'updated_at',
  ]),
  accounting_period_locks: new Set([
    'id', 'company_id', 'period_key', 'locked', 'notes', 'locked_by', 'locked_by_name',
    'locked_at', 'updated_at',
  ]),
  monthly_budgets: new Set([
    'id', 'company_id', 'period_key', 'target_revenue_idr', 'max_cogs_idr',
    'max_opex_idr', 'notes', 'updated_by', 'updated_at',
  ]),
  audit_logs: new Set([
    'id', 'company_id', 'module', 'action', 'target_id', 'target_label', 'actor_id',
    'actor_email', 'actor_role', 'details', 'created_at',
  ]),
  notifications: new Set([
    'id', 'company_id', 'title', 'message', 'severity', 'target_roles', 'read_by',
    'link_module', 'created_at',
  ]),
  catalog_categories: new Set([
    'id', 'company_id', 'name', 'description', 'parent_id', 'level', 'sort_order', 'active',
    'created_by', 'created_at', 'updated_at',
  ]),
  catalog_items: new Set([
    'id', 'company_id', 'category_id', 'category_name', 'sub_category_id', 'sub_category_name',
    'sub_sub_category_id', 'sub_sub_category_name', 'brand', 'source_product_id',
    'name', 'sku', 'description', 'description_html', 'highlights', 'unit_label',
    'price_display', 'image_url', 'gallery_images', 'variants', 'is_featured',
    'published', 'sort_order', 'created_by', 'created_at', 'updated_at',
  ]),
};

export function serializePayload(
  table: ErpTableName,
  payload: Record<string, unknown>,
  companyId?: string
): Record<string, unknown> {
  const allowedCols = TABLE_ALLOWED_COLUMNS[table];
  const row: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (val === undefined) continue;
    if (table === 'profiles' && key === 'uid') {
      row.id = val;
      continue;
    }
    if (table === 'purchase_orders' && key === 'logs') continue;
    if (table === 'invoices' && key === 'payments') continue;

    const col = CAMEL_TO_SNAKE_FIELD[key] || key;
    if (!allowedCols.has(col)) continue;

    if (NULLABLE_UUID_COLUMNS.has(col)) {
      row[col] = toNullableUuid(val);
    } else {
      row[col] = val;
    }
  }
  if (companyId && table !== 'companies' && allowedCols.has('company_id')) {
    row.company_id = companyId;
  }
  return row;
}

export async function saveSupabaseRecord(
  collection: LogicalCollectionKey,
  docId: string,
  payload: Record<string, unknown>,
  isNew: boolean,
  companyId: string
): Promise<void> {
  const table = COLLECTION_TO_TABLE[collection];
  const now = new Date().toISOString();

  if (collection === 'settings') {
    const clean = serializePayload('companies', payload);
    delete clean.id;
    delete clean.created_at;
    clean.updated_at = now;
    const { error } = await supabase.from('companies').update(clean).eq('id', companyId);
    throwIfError(error, 'companies.update');
    return;
  }

  const allowedCols = TABLE_ALLOWED_COLUMNS[table];
  const row = serializePayload(table, payload, companyId);
  if (isNew) {
    row.id = docId;
    if (!row.created_at && allowedCols.has('created_at')) {
      row.created_at = now;
    }
    if (!row.updated_at && allowedCols.has('updated_at')) {
      row.updated_at = now;
    }
    let { error } = await supabase.from(table).insert(row);
    if (error && table === 'products' && String(error.message || '').includes('stock_policy')) {
      const fallbackRow = { ...row };
      delete fallbackRow.stock_policy;
      ({ error } = await supabase.from(table).insert(fallbackRow));
    }
    throwIfError(error, `${table}.insert`);
  } else {
    delete row.id;
    delete row.company_id;
    delete row.created_by;
    delete row.created_at;
    if (allowedCols.has('updated_at')) {
      row.updated_at = now;
    }
    let { error } = await supabase.from(table).update(row).eq('id', docId).eq('company_id', companyId);
    if (error && table === 'products' && String(error.message || '').includes('stock_policy')) {
      const fallbackRow = { ...row };
      delete fallbackRow.stock_policy;
      ({ error } = await supabase.from(table).update(fallbackRow).eq('id', docId).eq('company_id', companyId));
    }
    throwIfError(error, `${table}.update`);
  }
}

export async function deleteSupabaseRecord(
  collection: LogicalCollectionKey,
  docId: string,
  companyId: string
): Promise<void> {
  const table = COLLECTION_TO_TABLE[collection];
  const { error } = await supabase.from(table).delete().eq('id', docId).eq('company_id', companyId);
  throwIfError(error, `${table}.delete`);
}

export async function deleteSupabaseRecordsBatch(
  collection: LogicalCollectionKey,
  ids: string[],
  companyId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(ids)).filter(Boolean);
  if (uniqueIds.length === 0) return;
  const table = COLLECTION_TO_TABLE[collection];
  const { error } = await supabase
    .from(table)
    .delete()
    .in('id', uniqueIds)
    .eq('company_id', companyId);
  throwIfError(error, `${table}.deleteBatch`);
}

export async function deleteSupabaseMixedEntries(
  entries: Array<{ col: LogicalCollectionKey; id: string }>,
  companyId: string
): Promise<void> {
  const grouped = new Map<LogicalCollectionKey, string[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.col) || [];
    list.push(entry.id);
    grouped.set(entry.col, list);
  }
  await Promise.all(
    Array.from(grouped.entries()).map(([col, ids]) => deleteSupabaseRecordsBatch(col, ids, companyId))
  );
}

export async function createImmutableRecord(
  collection: 'stockMovements' | 'auditLogs' | 'notifications' | 'categories' | 'uoms',
  docId: string,
  payload: Record<string, unknown>,
  companyId: string
): Promise<void> {
  await saveSupabaseRecord(collection, docId, payload, true, companyId);
}
