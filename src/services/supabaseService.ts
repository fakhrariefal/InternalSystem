import type { User as SupabaseUser } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { sanitizeAuthProfileFields } from '../models/erpLogic';
import { normalizeUserRole } from '../models/rbac';
import { createEmptyErpState, createInitialSeedState } from '../models/seedData';
import { remapSeedStateForCompany } from '../models/seedRemapper';
import {
  compressImageFile,
  ERP_STORAGE_BUCKET,
  extractStoragePathFromUrl,
  fileToCompressedDataUrl,
  isCompressibleImageFile,
} from '../utils/mediaUtils';
import {
  buildPublicCompanyProfile,
  loadPublicCatalogCache,
  type PublicCatalogSnapshot,
} from '../models/catalogModel';
import type {
  AccountingInvoice,
  AccountingPeriod,
  AccountingPeriodLock,
  AppNotification,
  AuditLog,
  CatalogBrand,
  CatalogCategory,
  CatalogItem,
  CatalogVariation,
  Category,
  ChartAccount,
  CompanySettings,
  Customer,
  DeliveryOrder,
  DeliveryOrderItem,
  DeliveryOrderStatus,
  ErpState,
  GlAccountDetermination,
  GoodsReceipt,
  GoodsReceiptItem,
  GoodsReceiptStatus,
  GoodsReturn,
  InventoryBatch,
  InventoryCostLayer,
  InventoryValuationMethod,
  InvoicePayment,
  JournalEntry,
  LandedCost,
  LandedCostAllocation,
  LandedCostAllocationMethod,
  LandedCostChargeLine,
  LandedCostCreditAccountType,
  LandedCostStatus,
  MonthlyBudget,
  OrderLog,
  PostingPeriodStatus,
  Product,
  PurchaseOrder,
  SalesOrder,
  SalesQuotation,
  StockMovement,
  Supplier,
  Uom,
  UserProfile,
  VendorRfq,
  Warehouse,
} from '../models/types';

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

const COLLECTION_TO_TABLE: Record<LogicalCollectionKey, ErpTableName> = {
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function toNullableUuid(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function num(val: unknown, fallback: number = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function str(val: unknown, fallback: string = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

function iso(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function throwIfError(error: { message: string; code?: string; details?: string } | null, context: string): void {
  if (!error) return;
  const msg = error.details ? `${error.message} (${error.details})` : error.message;
  throw new Error(`[${context}] ${msg}`);
}

// ============================================================================
// Upload Helpers (Supabase Storage bucket 'erp-documents' + Data URL fallback)
// ============================================================================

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
        console.warn('[Storage cleanup warning]', error.message);
      }
    } catch (err) {
      console.warn('[Storage cleanup warning]', err);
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

// ============================================================================
// Row <-> Domain Model Mappers
// ============================================================================

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    uid: str(row.id),
    authUserId: row.auth_user_id ? str(row.auth_user_id) : undefined,
    companyId: str(row.company_id),
    email: str(row.email),
    displayName: str(row.display_name),
    role: normalizeUserRole(str(row.role)),
    department: str(row.department, 'Umum'),
    active: row.active !== false,
    photoURL: str(row.photo_url),
    claimedFromUserId: row.claimed_from_user_id ? str(row.claimed_from_user_id) : undefined,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapCompanyRow(row: Record<string, unknown>): CompanySettings {
  return {
    id: str(row.id),
    companyName: str(row.company_name, 'PT Domestiq Hub Indonesia'),
    tagline: str(row.tagline, 'General Supplier ERP'),
    npwp: str(row.npwp),
    address: str(row.address),
    phone: str(row.phone),
    email: str(row.email),
    logoUrl: str(row.logo_url),
    bankName: str(row.bank_name),
    bankAccountNumber: str(row.bank_account_number),
    bankAccountHolder: str(row.bank_account_holder),
    managerApprovalLimitIdr: num(row.manager_approval_limit_idr, 25_000_000),
    defaultExchangeRateUsdIdr: num(row.default_exchange_rate_usd_idr, 16250),
    taxRatePercent: num(row.tax_rate_percent, 11),
    isPkp: row.is_pkp === true,
    supplierCategories: Array.isArray(row.supplier_categories)
      ? (row.supplier_categories as string[])
      : ['IT', 'Safety/MRO', 'Packaging', 'ATK'],
    catalogBrands: Array.isArray(row.catalog_brands)
      ? (row.catalog_brands as CatalogBrand[])
      : [],
    initialSeedCompleted: row.initial_seed_completed !== false,
    updatedBy: str(row.updated_by),
    updatedAt: iso(row.updated_at),
  };
}

function mapWarehouseRow(row: Record<string, unknown>): Warehouse {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    address: str(row.address),
    picName: str(row.pic_name),
    phone: str(row.phone),
    active: row.active !== false,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    description: str(row.description),
    createdAt: iso(row.created_at),
  };
}

function mapUomRow(row: Record<string, unknown>): Uom {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    createdAt: iso(row.created_at),
  };
}

function mapSupplierRow(row: Record<string, unknown>): Supplier {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    vendorCategory: str(row.vendor_category, 'Safety/MRO'),
    nib: str(row.nib),
    npwp: str(row.npwp),
    taxStatus: (row.tax_status as Supplier['taxStatus']) || 'PKP',
    address: str(row.address),
    contactPerson: str(row.contact_person),
    phone: str(row.phone),
    email: str(row.email),
    bankName: str(row.bank_name),
    bankAccount: str(row.bank_account),
    paymentScheme: (row.payment_scheme as Supplier['paymentScheme']) || 'TOP',
    paymentTermDays: num(row.payment_term_days, 30),
    defaultCurrency: (row.default_currency as Supplier['defaultCurrency']) || 'IDR',
    ...(row.nib_doc_url ? { nibDocUrl: str(row.nib_doc_url), nibFileName: str(row.nib_file_name) } : {}),
    ...(row.npwp_doc_url ? { npwpDocUrl: str(row.npwp_doc_url), npwpFileName: str(row.npwp_file_name) } : {}),
    ...(row.ktp_director_doc_url
      ? { ktpDirectorDocUrl: str(row.ktp_director_doc_url), ktpDirectorFileName: str(row.ktp_director_file_name) }
      : {}),
    verificationStatus: (row.verification_status as Supplier['verificationStatus']) || 'Pending',
    ...(row.verified_by ? { verifiedBy: str(row.verified_by) } : {}),
    ...(row.verified_at ? { verifiedAt: iso(row.verified_at) } : {}),
    active: row.active !== false,
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapCustomerRow(row: Record<string, unknown>): Customer {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    nib: str(row.nib),
    npwp: str(row.npwp),
    taxStatus: (row.tax_status as Customer['taxStatus']) || 'PKP',
    address: str(row.address),
    billingAddress: str(row.billing_address),
    shippingAddress: str(row.shipping_address),
    contactPerson: str(row.contact_person),
    phone: str(row.phone),
    email: str(row.email),
    picPurchasingName: str(row.pic_purchasing_name),
    picPurchasingPhone: str(row.pic_purchasing_phone),
    picWarehouseName: str(row.pic_warehouse_name),
    picWarehousePhone: str(row.pic_warehouse_phone),
    picFinanceName: str(row.pic_finance_name),
    picFinancePhone: str(row.pic_finance_phone),
    paymentScheme: (row.payment_scheme as Customer['paymentScheme']) || 'CBD',
    creditLimit: num(row.credit_limit, 0),
    paymentTermDays: num(row.payment_term_days, 0),
    contractPrices: Array.isArray(row.contract_prices) ? (row.contract_prices as Customer['contractPrices']) : [],
    ...(row.nib_doc_url ? { nibDocUrl: str(row.nib_doc_url), nibFileName: str(row.nib_file_name) } : {}),
    ...(row.npwp_doc_url ? { npwpDocUrl: str(row.npwp_doc_url), npwpFileName: str(row.npwp_file_name) } : {}),
    verificationStatus: (row.verification_status as Customer['verificationStatus']) || 'Pending',
    ...(row.verified_by ? { verifiedBy: str(row.verified_by) } : {}),
    ...(row.verified_at ? { verifiedAt: iso(row.verified_at) } : {}),
    active: row.active !== false,
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapProductRow(row: Record<string, unknown>): Product {
  return {
    id: str(row.id),
    sku: str(row.sku),
    name: str(row.name),
    categoryId: str(row.category_id),
    categoryName: str(row.category_name),
    ...(row.catalog_category_id ? { catalogCategoryId: str(row.catalog_category_id) } : {}),
    ...(row.sub_category_id ? { subCategoryId: str(row.sub_category_id) } : {}),
    ...(row.sub_category_name ? { subCategoryName: str(row.sub_category_name) } : {}),
    ...(row.sub_sub_category_id ? { subSubCategoryId: str(row.sub_sub_category_id) } : {}),
    ...(row.sub_sub_category_name ? { subSubCategoryName: str(row.sub_sub_category_name) } : {}),
    ...(row.brand ? { brand: str(row.brand) } : {}),
    uomCode: str(row.uom_code),
    description: str(row.description),
    ...(row.description_html ? { descriptionHtml: str(row.description_html) } : {}),
    ...(row.highlights ? { highlights: str(row.highlights) } : {}),
    imageUrl: str(row.image_url),
    galleryImages: Array.isArray(row.gallery_images)
      ? (row.gallery_images as string[]).filter(Boolean)
      : [],
    variants: Array.isArray(row.variants) ? (row.variants as CatalogVariation[]) : [],
    buyPrice: num(row.buy_price, 0),
    sellPrice: num(row.sell_price, 0),
    currency: (row.currency as Product['currency']) || 'IDR',
    minStock: num(row.min_stock, 0),
    maxStock: num(row.max_stock, 0),
    ...(row.valuation_method
      ? { valuationMethod: str(row.valuation_method) as InventoryValuationMethod }
      : {}),
    ...(row.unit_weight_kg !== undefined && row.unit_weight_kg !== null
      ? { unitWeightKg: num(row.unit_weight_kg, 1) }
      : {}),
    ...(row.moving_avg_cost_idr !== undefined && row.moving_avg_cost_idr !== null
      ? { movingAvgCostIdr: num(row.moving_avg_cost_idr, 0) }
      : {}),
    trackSerialOrExpiry: row.track_serial_or_expiry === true,
    isService: row.is_service === true,
    warehouseStocks:
      row.warehouse_stocks && typeof row.warehouse_stocks === 'object' && !Array.isArray(row.warehouse_stocks)
        ? (row.warehouse_stocks as Record<string, number>)
        : {},
    active: row.active !== false,
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapPoLogRow(row: Record<string, unknown>): OrderLog {
  return {
    id: str(row.id),
    action: str(row.action),
    actorId: str(row.actor_id),
    actorName: str(row.actor_name),
    ...(row.note ? { note: str(row.note) } : {}),
    timestamp: iso(row.timestamp),
  };
}

function mapPoRow(row: Record<string, unknown>, logsByPo: Map<string, OrderLog[]>): PurchaseOrder {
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
    ...(row.director_approved_by ? { directorApprovedBy: str(row.director_approved_by) } : {}),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    ...(row.approved_by ? { approvedBy: str(row.approved_by) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    logs: logsByPo.get(id) || [],
  };
}

function mapQuotationRow(row: Record<string, unknown>): SalesQuotation {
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

function mapSoRow(row: Record<string, unknown>): SalesOrder {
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
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapRfqRow(row: Record<string, unknown>): VendorRfq {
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

function mapGoodsReturnRow(row: Record<string, unknown>): GoodsReturn {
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

function mapBatchRow(row: Record<string, unknown>): InventoryBatch {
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

function mapStockMovementRow(row: Record<string, unknown>): StockMovement {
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

function mapInvoicePaymentRow(row: Record<string, unknown>): InvoicePayment {
  return {
    id: str(row.id),
    amount: num(row.amount, 0),
    currency: (row.currency as InvoicePayment['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16250),
    paymentMethod: str(row.payment_method),
    referenceNo: str(row.reference_no),
    notes: str(row.notes),
    recordedBy: str(row.recorded_by),
    recordedByName: str(row.recorded_by_name),
    paidAt: iso(row.paid_at),
  };
}

function mapInvoiceRow(
  row: Record<string, unknown>,
  paymentsByInvoice: Map<string, InvoicePayment[]>
): AccountingInvoice {
  const id = str(row.id);
  return {
    id,
    invoiceNumber: str(row.invoice_number),
    ledgerType: row.ledger_type as AccountingInvoice['ledgerType'],
    counterpartyId: str(row.counterparty_id),
    counterpartyName: str(row.counterparty_name),
    ...(row.reference_order_id ? { referenceOrderId: str(row.reference_order_id) } : {}),
    ...(row.reference_order_number ? { referenceOrderNumber: str(row.reference_order_number) } : {}),
    ...(row.tax_invoice_number ? { taxInvoiceNumber: str(row.tax_invoice_number) } : {}),
    currency: (row.currency as AccountingInvoice['currency']) || 'IDR',
    exchangeRate: num(row.exchange_rate, 16250),
    totalAmount: num(row.total_amount, 0),
    paidAmount: num(row.paid_amount, 0),
    balanceDue: num(row.balance_due, 0),
    status: row.status as AccountingInvoice['status'],
    issueDate: str(row.issue_date),
    dueDate: str(row.due_date),
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    payments: paymentsByInvoice.get(id) || [],
  };
}

function mapCoaRow(row: Record<string, unknown>): ChartAccount {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    category: row.category as ChartAccount['category'],
    normalBalance: row.normal_balance as ChartAccount['normalBalance'],
    openingBalanceIdr: num(row.opening_balance_idr, 0),
    description: str(row.description),
    active: row.active !== false,
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapJournalRow(row: Record<string, unknown>): JournalEntry {
  return {
    id: str(row.id),
    entryNumber: str(row.entry_number),
    entryDate: str(row.entry_date),
    ...(row.posting_date ? { postingDate: str(row.posting_date).slice(0, 10) } : {}),
    journalType: row.journal_type as JournalEntry['journalType'],
    ...(row.reference_type ? { referenceType: str(row.reference_type) } : {}),
    ...(row.reference_id ? { referenceId: str(row.reference_id) } : {}),
    ...(row.reference_number ? { referenceNumber: str(row.reference_number) } : {}),
    description: str(row.description),
    lines: Array.isArray(row.lines) ? (row.lines as JournalEntry['lines']) : [],
    totalDebitIdr: num(row.total_debit_idr, 0),
    totalCreditIdr: num(row.total_credit_idr, 0),
    status: row.status as JournalEntry['status'],
    ...(row.is_auto_generated === true ? { isAutoGenerated: true } : {}),
    ...(row.source_module ? { sourceModule: str(row.source_module) } : {}),
    createdBy: str(row.created_by),
    createdByName: str(row.created_by_name),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapPeriodClosingRow(row: Record<string, unknown>): AccountingPeriodLock {
  return {
    id: str(row.id),
    periodKey: str(row.period_key),
    locked: row.locked === true,
    ...(row.notes ? { notes: str(row.notes) } : {}),
    lockedBy: str(row.locked_by),
    lockedByName: str(row.locked_by_name),
    lockedAt: iso(row.locked_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapAccountingPeriodRow(row: Record<string, unknown>): AccountingPeriod {
  return {
    id: str(row.id),
    companyId: str(row.company_id),
    periodCode: str(row.period_code),
    periodName: str(row.period_name),
    startDate: str(row.start_date).slice(0, 10),
    endDate: str(row.end_date).slice(0, 10),
    status: (str(row.status) as PostingPeriodStatus) || 'Open',
    notes: str(row.notes),
    lockedBy: row.locked_by ? str(row.locked_by) : null,
    lockedByName: str(row.locked_by_name),
    lockedAt: row.locked_at ? iso(row.locked_at) : null,
    closedBy: row.closed_by ? str(row.closed_by) : null,
    closedByName: str(row.closed_by_name),
    closedAt: row.closed_at ? iso(row.closed_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapGlDeterminationRow(row: Record<string, unknown>): GlAccountDetermination {
  return {
    id: str(row.id),
    companyId: str(row.company_id),
    inventoryAccountId: row.inventory_account_id ? str(row.inventory_account_id) : null,
    grniAccountId: row.grni_account_id ? str(row.grni_account_id) : null,
    cogsAccountId: row.cogs_account_id ? str(row.cogs_account_id) : null,
    revenueAccountId: row.revenue_account_id ? str(row.revenue_account_id) : null,
    arAccountId: row.ar_account_id ? str(row.ar_account_id) : null,
    apAccountId: row.ap_account_id ? str(row.ap_account_id) : null,
    ppnMasukanAccountId: row.ppn_masukan_account_id ? str(row.ppn_masukan_account_id) : null,
    ppnKeluaranAccountId: row.ppn_keluaran_account_id ? str(row.ppn_keluaran_account_id) : null,
    realizedFxGainAccountId: row.realized_fx_gain_account_id ? str(row.realized_fx_gain_account_id) : null,
    realizedFxLossAccountId: row.realized_fx_loss_account_id ? str(row.realized_fx_loss_account_id) : null,
    unrealizedFxGainAccountId: row.unrealized_fx_gain_account_id ? str(row.unrealized_fx_gain_account_id) : null,
    unrealizedFxLossAccountId: row.unrealized_fx_loss_account_id ? str(row.unrealized_fx_loss_account_id) : null,
    defaultCashBankAccountId: row.default_cash_bank_account_id ? str(row.default_cash_bank_account_id) : null,
    updatedBy: row.updated_by ? str(row.updated_by) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapGoodsReceiptItemRow(row: Record<string, unknown>): GoodsReceiptItem {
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

function mapGoodsReceiptRow(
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

function mapDeliveryOrderItemRow(row: Record<string, unknown>): DeliveryOrderItem {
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

function mapDeliveryOrderRow(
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

function mapInventoryCostLayerRow(row: Record<string, unknown>): InventoryCostLayer {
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

function mapLandedCostAllocationRow(row: Record<string, unknown>): LandedCostAllocation {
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

function mapLandedCostRow(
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

function mapBudgetRow(row: Record<string, unknown>): MonthlyBudget {
  return {
    id: str(row.id),
    periodKey: str(row.period_key),
    targetRevenueIdr: num(row.target_revenue_idr, 0),
    maxCogsIdr: num(row.max_cogs_idr, 0),
    maxOpexIdr: num(row.max_opex_idr, 0),
    ...(row.notes ? { notes: str(row.notes) } : {}),
    updatedBy: str(row.updated_by),
    updatedAt: iso(row.updated_at),
  };
}

function mapAuditRow(row: Record<string, unknown>): AuditLog {
  return {
    id: str(row.id),
    module: str(row.module),
    action: str(row.action),
    ...(row.target_id ? { targetId: str(row.target_id) } : {}),
    ...(row.target_label ? { targetLabel: str(row.target_label) } : {}),
    actorId: str(row.actor_id),
    actorEmail: str(row.actor_email),
    actorRole: str(row.actor_role),
    details: str(row.details),
    createdAt: iso(row.created_at),
  };
}

function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: str(row.id),
    title: str(row.title),
    message: str(row.message),
    severity: (row.severity as AppNotification['severity']) || 'info',
    targetRoles: Array.isArray(row.target_roles)
      ? (row.target_roles as string[]).map((r) => normalizeUserRole(r))
      : [],
    readBy: Array.isArray(row.read_by) ? (row.read_by as string[]) : [],
    ...(row.link_module ? { linkModule: row.link_module as AppNotification['linkModule'] } : {}),
    createdAt: iso(row.created_at),
  };
}

function mapCatalogCategoryRow(row: Record<string, unknown>): CatalogCategory {
  const rawLevel = num(row.level, row.parent_id ? 2 : 1);
  const level: 1 | 2 | 3 = rawLevel === 2 ? 2 : rawLevel === 3 ? 3 : 1;
  return {
    id: str(row.id),
    name: str(row.name),
    description: str(row.description),
    parentId: row.parent_id ? str(row.parent_id) : null,
    level,
    sortOrder: num(row.sort_order, 1),
    active: row.active !== false,
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapCatalogItemRow(row: Record<string, unknown>): CatalogItem {
  return {
    id: str(row.id),
    categoryId: str(row.category_id),
    categoryName: str(row.category_name),
    ...(row.sub_category_id ? { subCategoryId: str(row.sub_category_id) } : {}),
    ...(row.sub_category_name ? { subCategoryName: str(row.sub_category_name) } : {}),
    ...(row.sub_sub_category_id ? { subSubCategoryId: str(row.sub_sub_category_id) } : {}),
    ...(row.sub_sub_category_name ? { subSubCategoryName: str(row.sub_sub_category_name) } : {}),
    ...(row.brand ? { brand: str(row.brand) } : {}),
    ...(row.source_product_id ? { sourceProductId: str(row.source_product_id) } : {}),
    name: str(row.name),
    ...(row.sku ? { sku: str(row.sku) } : {}),
    description: str(row.description),
    ...(row.description_html ? { descriptionHtml: str(row.description_html) } : {}),
    ...(row.highlights ? { highlights: str(row.highlights) } : {}),
    ...(row.unit_label ? { unitLabel: str(row.unit_label) } : {}),
    ...(row.price_display ? { priceDisplay: str(row.price_display) } : {}),
    ...(row.image_url ? { imageUrl: str(row.image_url) } : {}),
    galleryImages: Array.isArray(row.gallery_images)
      ? (row.gallery_images as string[]).filter(Boolean)
      : [],
    variants: Array.isArray(row.variants) ? (row.variants as CatalogVariation[]) : [],
    isFeatured: row.is_featured === true,
    published: row.published !== false,
    sortOrder: num(row.sort_order, 1),
    createdBy: str(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

// ============================================================================
// Domain Model -> PostgreSQL Snake-Case Row Serializers
// ============================================================================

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
    'max_stock', 'track_serial_or_expiry', 'is_service', 'warehouse_stocks', 'active',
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

// ============================================================================
// Auth Profile Hydration & Seed Marker
// ============================================================================

export async function ensureAuthenticatedUserProfile(user: SupabaseUser): Promise<UserProfile> {
  const { emailLower, displayName, photoURL } = sanitizeAuthProfileFields({
    email: user.email || '',
    displayName:
      (user.user_metadata?.display_name as string | undefined) ||
      (user.user_metadata?.full_name as string | undefined) ||
      'User Domestiq',
    photoURL:
      (user.user_metadata?.avatar_url as string | undefined) ||
      (user.user_metadata?.picture as string | undefined) ||
      '',
  });

  const fetchProfileAndMember = async () => {
    const [profileRes, memberRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('auth_user_id', user.id).maybeSingle(),
      supabase.from('company_members').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    throwIfError(profileRes.error, 'profiles.select');
    throwIfError(memberRes.error, 'company_members.select');
    return { profileRow: profileRes.data, memberRow: memberRes.data };
  };

  let { profileRow, memberRow } = await fetchProfileAndMember();

  if (!profileRow && !memberRow) {
    // Micro-wait in case on_auth_user_created trigger just ran concurrently
    await new Promise((r) => setTimeout(r, 350));
    const retry = await fetchProfileAndMember();
    profileRow = retry.profileRow;
    memberRow = retry.memberRow;
  }

  if (!profileRow && !memberRow) {
    // Fallback untuk akun yang terlanjur login sebelum tabel/trigger dibuat
    const { error: bootstrapError } = await supabase.rpc('bootstrap_current_user');
    if (bootstrapError) {
      throwIfError(bootstrapError, 'bootstrap_current_user');
    }
    const afterBootstrap = await fetchProfileAndMember();
    profileRow = afterBootstrap.profileRow;
    memberRow = afterBootstrap.memberRow;
  }

  if (!profileRow && !memberRow) {
    throw new Error(
      'Profil & keanggotaan perusahaan belum ditemukan di tabel profiles / company_members. Pastikan migrasi SQL Supabase sudah dijalankan.'
    );
  }

  const baseRow = (profileRow || memberRow) as Record<string, unknown>;
  const profile = profileRow
    ? mapProfileRow(baseRow)
    : {
        uid: str(baseRow.profile_id || baseRow.id),
        authUserId: user.id,
        companyId: str(baseRow.company_id),
        email: str(baseRow.email),
        displayName: str(baseRow.display_name),
        role: normalizeUserRole(str(baseRow.role)),
        department: str(baseRow.department, 'Umum'),
        active: baseRow.active !== false,
        photoURL: str(baseRow.photo_url),
        createdAt: iso(baseRow.created_at),
        updatedAt: iso(baseRow.updated_at),
      };

  // Authoritative role & active check from company_members when available
  if (memberRow) {
    const member = memberRow as Record<string, unknown>;
    return {
      ...profile,
      companyId: str(member.company_id) || profile.companyId,
      role: normalizeUserRole(str(member.role)),
      active: member.active !== false && profile.active,
      department: str(member.department) || profile.department,
      email: profile.email || emailLower,
      displayName: profile.displayName || str(member.display_name) || displayName,
      photoURL: profile.photoURL || str(member.photo_url) || photoURL,
    };
  }

  return {
    ...profile,
    email: profile.email || emailLower,
    displayName: profile.displayName || displayName,
    photoURL: profile.photoURL || photoURL,
  };
}

export async function markSeedCompletedInSupabase(
  companyId: string,
  actorUid: string
): Promise<void> {
  const { error } = await supabase
    .from('companies')
    .update({
      initial_seed_completed: true,
      updated_by: toNullableUuid(actorUid),
      updated_at: new Date().toISOString(),
    })
    .eq('id', companyId);
  throwIfError(error, 'companies.mark_seed');
}

// ============================================================================
// Initial Fetch + Realtime Sync Subscription
// ============================================================================

export async function fetchAllErpData(
  companyId: string,
  options?: { includeUsers?: boolean; currentUserUid?: string }
): Promise<Partial<ErpState>> {
  const [
    companyRes,
    profilesRes,
    warehousesRes,
    categoriesRes,
    uomsRes,
    suppliersRes,
    customersRes,
    productsRes,
    posRes,
    poLogsRes,
    quotationsRes,
    sosRes,
    rfqsRes,
    returnsRes,
    batchesRes,
    movementsRes,
    invoicesRes,
    paymentsRes,
    coaRes,
    journalsRes,
    periodsRes,
    budgetsRes,
    auditsRes,
    notifsRes,
    catalogCatsRes,
    catalogItemsRes,
    sapPeriodsRes,
    glDetRes,
    grpoRes,
    grpoItemsRes,
    doRes,
    doItemsRes,
    costLayersRes,
    landedCostsRes,
    landedAllocsRes,
  ] = await Promise.all([
    supabase.from('companies').select('*').eq('id', companyId).maybeSingle(),
    options?.includeUsers
      ? supabase.from('profiles').select('*').eq('company_id', companyId).order('created_at', { ascending: false })
      : supabase.from('profiles').select('*').eq('id', options?.currentUserUid || ''),
    supabase.from('warehouses').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('categories').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('uoms').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('suppliers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('customers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('products').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('purchase_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('purchase_order_logs').select('*').eq('company_id', companyId).order('timestamp', { ascending: true }),
    supabase.from('sales_quotations').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('sales_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('vendor_rfqs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('goods_returns').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('inventory_batches').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('stock_movements').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('invoices').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('invoice_payments').select('*').eq('company_id', companyId).order('paid_at', { ascending: true }),
    supabase.from('chart_of_accounts').select('*').eq('company_id', companyId).order('code', { ascending: true }),
    supabase.from('journal_entries').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('accounting_period_locks').select('*').eq('company_id', companyId).order('period_key', { ascending: false }),
    supabase.from('monthly_budgets').select('*').eq('company_id', companyId).order('period_key', { ascending: false }),
    supabase.from('audit_logs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(500),
    supabase.from('notifications').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200),
    supabase.from('catalog_categories').select('*').eq('company_id', companyId).order('sort_order', { ascending: true }),
    supabase.from('catalog_items').select('*').eq('company_id', companyId).order('sort_order', { ascending: true }),
    supabase.from('accounting_periods').select('*').eq('company_id', companyId).order('start_date', { ascending: false }),
    supabase.from('gl_account_determinations').select('*').eq('company_id', companyId).maybeSingle(),
    supabase.from('goods_receipts').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('goods_receipt_items').select('*').eq('company_id', companyId).order('po_item_index', { ascending: true }),
    supabase.from('delivery_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('delivery_order_items').select('*').eq('company_id', companyId).order('so_item_index', { ascending: true }),
    supabase.from('inventory_cost_layers').select('*').eq('company_id', companyId).order('layer_date', { ascending: true }),
    supabase.from('landed_costs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
    supabase.from('landed_cost_allocations').select('*').eq('company_id', companyId),
  ]);

  throwIfError(companyRes.error, 'companies');
  throwIfError(profilesRes.error, 'profiles');
  throwIfError(warehousesRes.error, 'warehouses');
  throwIfError(categoriesRes.error, 'categories');
  throwIfError(uomsRes.error, 'uoms');
  throwIfError(suppliersRes.error, 'suppliers');
  throwIfError(customersRes.error, 'customers');
  throwIfError(productsRes.error, 'products');
  throwIfError(posRes.error, 'purchase_orders');
  throwIfError(poLogsRes.error, 'purchase_order_logs');
  throwIfError(quotationsRes.error, 'sales_quotations');
  throwIfError(sosRes.error, 'sales_orders');
  throwIfError(rfqsRes.error, 'vendor_rfqs');
  throwIfError(returnsRes.error, 'goods_returns');
  throwIfError(batchesRes.error, 'inventory_batches');
  throwIfError(movementsRes.error, 'stock_movements');
  throwIfError(invoicesRes.error, 'invoices');
  throwIfError(paymentsRes.error, 'invoice_payments');
  throwIfError(coaRes.error, 'chart_of_accounts');
  throwIfError(journalsRes.error, 'journal_entries');
  throwIfError(periodsRes.error, 'accounting_period_locks');
  throwIfError(budgetsRes.error, 'monthly_budgets');
  throwIfError(auditsRes.error, 'audit_logs');
  throwIfError(notifsRes.error, 'notifications');
  if (catalogCatsRes.error && !isTableMissingError(catalogCatsRes.error)) {
    throwIfError(catalogCatsRes.error, 'catalog_categories');
  }
  if (catalogItemsRes.error && !isTableMissingError(catalogItemsRes.error)) {
    throwIfError(catalogItemsRes.error, 'catalog_items');
  }
  if (sapPeriodsRes.error && !isTableMissingError(sapPeriodsRes.error)) {
    throwIfError(sapPeriodsRes.error, 'accounting_periods');
  }
  if (glDetRes.error && !isTableMissingError(glDetRes.error)) {
    throwIfError(glDetRes.error, 'gl_account_determinations');
  }
  if (grpoRes.error && !isTableMissingError(grpoRes.error)) {
    throwIfError(grpoRes.error, 'goods_receipts');
  }
  if (grpoItemsRes.error && !isTableMissingError(grpoItemsRes.error)) {
    throwIfError(grpoItemsRes.error, 'goods_receipt_items');
  }
  if (doRes.error && !isTableMissingError(doRes.error)) {
    throwIfError(doRes.error, 'delivery_orders');
  }
  if (doItemsRes.error && !isTableMissingError(doItemsRes.error)) {
    throwIfError(doItemsRes.error, 'delivery_order_items');
  }
  if (costLayersRes.error && !isTableMissingError(costLayersRes.error)) {
    throwIfError(costLayersRes.error, 'inventory_cost_layers');
  }
  if (landedCostsRes.error && !isTableMissingError(landedCostsRes.error)) {
    throwIfError(landedCostsRes.error, 'landed_costs');
  }
  if (landedAllocsRes.error && !isTableMissingError(landedAllocsRes.error)) {
    throwIfError(landedAllocsRes.error, 'landed_cost_allocations');
  }

  const logsByPo = new Map<string, OrderLog[]>();
  for (const row of poLogsRes.data || []) {
    const poId = str((row as Record<string, unknown>).purchase_order_id);
    const list = logsByPo.get(poId) || [];
    list.push(mapPoLogRow(row as Record<string, unknown>));
    logsByPo.set(poId, list);
  }

  const paymentsByInvoice = new Map<string, InvoicePayment[]>();
  for (const row of paymentsRes.data || []) {
    const invId = str((row as Record<string, unknown>).invoice_id);
    const list = paymentsByInvoice.get(invId) || [];
    list.push(mapInvoicePaymentRow(row as Record<string, unknown>));
    paymentsByInvoice.set(invId, list);
  }

  const itemsByGrpo = new Map<string, GoodsReceiptItem[]>();
  if (!grpoItemsRes.error) {
    for (const row of grpoItemsRes.data || []) {
      const grId = str((row as Record<string, unknown>).goods_receipt_id);
      const list = itemsByGrpo.get(grId) || [];
      list.push(mapGoodsReceiptItemRow(row as Record<string, unknown>));
      itemsByGrpo.set(grId, list);
    }
  }

  const itemsByDo = new Map<string, DeliveryOrderItem[]>();
  if (!doItemsRes.error) {
    for (const row of doItemsRes.data || []) {
      const doId = str((row as Record<string, unknown>).delivery_order_id);
      const list = itemsByDo.get(doId) || [];
      list.push(mapDeliveryOrderItemRow(row as Record<string, unknown>));
      itemsByDo.set(doId, list);
    }
  }

  const allocsByLc = new Map<string, LandedCostAllocation[]>();
  if (!landedAllocsRes.error) {
    for (const row of landedAllocsRes.data || []) {
      const lcId = str((row as Record<string, unknown>).landed_cost_id);
      const list = allocsByLc.get(lcId) || [];
      list.push(mapLandedCostAllocationRow(row as Record<string, unknown>));
      allocsByLc.set(lcId, list);
    }
  }

  const empty = createEmptyErpState();
  return {
    settings: companyRes.data ? mapCompanyRow(companyRes.data as Record<string, unknown>) : empty.settings,
    users: (profilesRes.data || []).map((r) => mapProfileRow(r as Record<string, unknown>)),
    warehouses: (warehousesRes.data || []).map((r) => mapWarehouseRow(r as Record<string, unknown>)),
    categories: (categoriesRes.data || []).map((r) => mapCategoryRow(r as Record<string, unknown>)),
    uoms: (uomsRes.data || []).map((r) => mapUomRow(r as Record<string, unknown>)),
    suppliers: (suppliersRes.data || []).map((r) => mapSupplierRow(r as Record<string, unknown>)),
    customers: (customersRes.data || []).map((r) => mapCustomerRow(r as Record<string, unknown>)),
    products: (productsRes.data || []).map((r) => mapProductRow(r as Record<string, unknown>)),
    catalogCategories: (catalogCatsRes.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>)),
    catalogItems: (catalogItemsRes.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>)),
    purchaseOrders: (posRes.data || []).map((r) => mapPoRow(r as Record<string, unknown>, logsByPo)),
    salesQuotations: (quotationsRes.data || []).map((r) => mapQuotationRow(r as Record<string, unknown>)),
    salesOrders: (sosRes.data || []).map((r) => mapSoRow(r as Record<string, unknown>)),
    vendorRfqs: (rfqsRes.data || []).map((r) => mapRfqRow(r as Record<string, unknown>)),
    goodsReturns: (returnsRes.data || []).map((r) => mapGoodsReturnRow(r as Record<string, unknown>)),
    inventoryBatches: (batchesRes.data || []).map((r) => mapBatchRow(r as Record<string, unknown>)),
    goodsReceipts: grpoRes.error
      ? []
      : (grpoRes.data || []).map((r) => mapGoodsReceiptRow(r as Record<string, unknown>, itemsByGrpo)),
    deliveryOrders: doRes.error
      ? []
      : (doRes.data || []).map((r) => mapDeliveryOrderRow(r as Record<string, unknown>, itemsByDo)),
    inventoryCostLayers: costLayersRes.error
      ? []
      : (costLayersRes.data || []).map((r) => mapInventoryCostLayerRow(r as Record<string, unknown>)),
    landedCosts: landedCostsRes.error
      ? []
      : (landedCostsRes.data || []).map((r) => mapLandedCostRow(r as Record<string, unknown>, allocsByLc)),
    stockMovements: (movementsRes.data || []).map((r) => mapStockMovementRow(r as Record<string, unknown>)),
    invoices: (invoicesRes.data || []).map((r) => mapInvoiceRow(r as Record<string, unknown>, paymentsByInvoice)),
    chartOfAccounts: (coaRes.data || []).map((r) => mapCoaRow(r as Record<string, unknown>)),
    journalEntries: (journalsRes.data || []).map((r) => mapJournalRow(r as Record<string, unknown>)),
    periodClosings: (periodsRes.data || []).map((r) => mapPeriodClosingRow(r as Record<string, unknown>)),
    accountingPeriods: sapPeriodsRes.error
      ? []
      : (sapPeriodsRes.data || []).map((r) => mapAccountingPeriodRow(r as Record<string, unknown>)),
    glAccountDeterminations:
      !glDetRes.error && glDetRes.data
        ? mapGlDeterminationRow(glDetRes.data as Record<string, unknown>)
        : null,
    budgets: (budgetsRes.data || []).map((r) => mapBudgetRow(r as Record<string, unknown>)),
    auditLogs: (auditsRes.data || []).map((r) => mapAuditRow(r as Record<string, unknown>)),
    notifications: (notifsRes.data || []).map((r) => mapNotificationRow(r as Record<string, unknown>)),
  };
}

export async function refreshErpTables(
  companyId: string,
  tables: ErpTableName[],
  options?: { includeUsers?: boolean; currentUserUid?: string }
): Promise<Partial<ErpState>> {
  const tableSet = new Set<ErpTableName>(tables);
  const partial: Partial<ErpState> = {};
  const tasks: Promise<void>[] = [];

  if (tableSet.has('companies')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('companies').select('*').eq('id', companyId).maybeSingle();
        throwIfError(res.error, 'companies');
        if (res.data) partial.settings = mapCompanyRow(res.data as Record<string, unknown>);
      })()
    );
  }
  if (tableSet.has('profiles')) {
    tasks.push(
      (async () => {
        const res = options?.includeUsers
          ? await supabase.from('profiles').select('*').eq('company_id', companyId).order('created_at', { ascending: false })
          : await supabase.from('profiles').select('*').eq('id', options?.currentUserUid || '');
        throwIfError(res.error, 'profiles');
        partial.users = (res.data || []).map((r) => mapProfileRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('warehouses')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('warehouses').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'warehouses');
        partial.warehouses = (res.data || []).map((r) => mapWarehouseRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('categories')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('categories').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'categories');
        partial.categories = (res.data || []).map((r) => mapCategoryRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('uoms')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('uoms').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'uoms');
        partial.uoms = (res.data || []).map((r) => mapUomRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('suppliers')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('suppliers').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'suppliers');
        partial.suppliers = (res.data || []).map((r) => mapSupplierRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('customers')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('customers').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'customers');
        partial.customers = (res.data || []).map((r) => mapCustomerRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('products')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('products').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'products');
        partial.products = (res.data || []).map((r) => mapProductRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('purchase_orders') || tableSet.has('purchase_order_logs')) {
    tasks.push(
      (async () => {
        const [posRes, poLogsRes] = await Promise.all([
          supabase.from('purchase_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
          supabase.from('purchase_order_logs').select('*').eq('company_id', companyId).order('timestamp', { ascending: true }),
        ]);
        throwIfError(posRes.error, 'purchase_orders');
        throwIfError(poLogsRes.error, 'purchase_order_logs');
        const logsByPo = new Map<string, OrderLog[]>();
        for (const row of poLogsRes.data || []) {
          const poId = str((row as Record<string, unknown>).purchase_order_id);
          const list = logsByPo.get(poId) || [];
          list.push(mapPoLogRow(row as Record<string, unknown>));
          logsByPo.set(poId, list);
        }
        partial.purchaseOrders = (posRes.data || []).map((r) => mapPoRow(r as Record<string, unknown>, logsByPo));
      })()
    );
  }
  if (tableSet.has('sales_quotations')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('sales_quotations').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'sales_quotations');
        partial.salesQuotations = (res.data || []).map((r) => mapQuotationRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('sales_orders')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('sales_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'sales_orders');
        partial.salesOrders = (res.data || []).map((r) => mapSoRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('vendor_rfqs')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('vendor_rfqs').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'vendor_rfqs');
        partial.vendorRfqs = (res.data || []).map((r) => mapRfqRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('goods_returns')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('goods_returns').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'goods_returns');
        partial.goodsReturns = (res.data || []).map((r) => mapGoodsReturnRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('inventory_batches')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('inventory_batches').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'inventory_batches');
        partial.inventoryBatches = (res.data || []).map((r) => mapBatchRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('stock_movements')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('stock_movements').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'stock_movements');
        partial.stockMovements = (res.data || []).map((r) => mapStockMovementRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('invoices') || tableSet.has('invoice_payments')) {
    tasks.push(
      (async () => {
        const [invRes, payRes] = await Promise.all([
          supabase.from('invoices').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
          supabase.from('invoice_payments').select('*').eq('company_id', companyId).order('paid_at', { ascending: true }),
        ]);
        throwIfError(invRes.error, 'invoices');
        throwIfError(payRes.error, 'invoice_payments');
        const paymentsByInvoice = new Map<string, InvoicePayment[]>();
        for (const row of payRes.data || []) {
          const invId = str((row as Record<string, unknown>).invoice_id);
          const list = paymentsByInvoice.get(invId) || [];
          list.push(mapInvoicePaymentRow(row as Record<string, unknown>));
          paymentsByInvoice.set(invId, list);
        }
        partial.invoices = (invRes.data || []).map((r) => mapInvoiceRow(r as Record<string, unknown>, paymentsByInvoice));
      })()
    );
  }
  if (tableSet.has('chart_of_accounts')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('chart_of_accounts').select('*').eq('company_id', companyId).order('code', { ascending: true });
        throwIfError(res.error, 'chart_of_accounts');
        partial.chartOfAccounts = (res.data || []).map((r) => mapCoaRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('journal_entries')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('journal_entries').select('*').eq('company_id', companyId).order('created_at', { ascending: false });
        throwIfError(res.error, 'journal_entries');
        partial.journalEntries = (res.data || []).map((r) => mapJournalRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('accounting_period_locks')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('accounting_period_locks').select('*').eq('company_id', companyId).order('period_key', { ascending: false });
        throwIfError(res.error, 'accounting_period_locks');
        partial.periodClosings = (res.data || []).map((r) => mapPeriodClosingRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('monthly_budgets')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('monthly_budgets').select('*').eq('company_id', companyId).order('period_key', { ascending: false });
        throwIfError(res.error, 'monthly_budgets');
        partial.budgets = (res.data || []).map((r) => mapBudgetRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('audit_logs')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('audit_logs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(500);
        throwIfError(res.error, 'audit_logs');
        partial.auditLogs = (res.data || []).map((r) => mapAuditRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('notifications')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('notifications').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200);
        throwIfError(res.error, 'notifications');
        partial.notifications = (res.data || []).map((r) => mapNotificationRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('catalog_categories')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('catalog_categories').select('*').eq('company_id', companyId).order('sort_order', { ascending: true });
        if (res.error && !isTableMissingError(res.error)) throwIfError(res.error, 'catalog_categories');
        if (!res.error) {
          partial.catalogCategories = (res.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>));
        }
      })()
    );
  }
  if (tableSet.has('catalog_items')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('catalog_items').select('*').eq('company_id', companyId).order('sort_order', { ascending: true });
        if (res.error && !isTableMissingError(res.error)) throwIfError(res.error, 'catalog_items');
        if (!res.error) {
          partial.catalogItems = (res.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>));
        }
      })()
    );
  }

  await Promise.all(tasks);
  return partial;
}

export function subscribeErpCollections(
  companyId: string,
  onUpdate: (partial: Partial<ErpState>) => void,
  onError: (err: Error) => void,
  options?: { includeUsers?: boolean; currentUserUid?: string }
): () => void {
  let cancelled = false;
  let refreshTimer: number | null = null;
  const pendingTables = new Set<ErpTableName>();
  let forceFullSnapshot = false;

  const loadSnapshot = async () => {
    try {
      const partial = await fetchAllErpData(companyId, options);
      if (!cancelled) {
        onUpdate(partial);
      }
    } catch (err) {
      if (!cancelled) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  void loadSnapshot();

  const flushSelectiveRefresh = async () => {
    if (cancelled) return;
    if (forceFullSnapshot || pendingTables.size === 0) {
      pendingTables.clear();
      forceFullSnapshot = false;
      await loadSnapshot();
      return;
    }
    const tablesToFetch = Array.from(pendingTables);
    pendingTables.clear();
    try {
      const partial = await refreshErpTables(companyId, tablesToFetch, options);
      if (!cancelled && Object.keys(partial).length > 0) {
        onUpdate(partial);
      }
    } catch (err) {
      if (!cancelled) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  const scheduleRefresh = (tableName?: string) => {
    if (cancelled) return;
    if (tableName && Object.values(COLLECTION_TO_TABLE).includes(tableName as ErpTableName)) {
      pendingTables.add(tableName as ErpTableName);
    } else if (tableName === 'purchase_order_logs' || tableName === 'invoice_payments') {
      pendingTables.add(tableName as ErpTableName);
    } else {
      forceFullSnapshot = true;
    }
    if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null;
      void flushSelectiveRefresh();
    }, 320);
  };

  const channel = supabase
    .channel(`erp_tenant_${companyId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public' },
      (payload) => {
        const record = (payload.new || payload.old) as Record<string, unknown> | undefined;
        if (!record) {
          scheduleRefresh(payload.table);
          return;
        }
        if (
          record.company_id === companyId ||
          (payload.table === 'companies' && record.id === companyId)
        ) {
          scheduleRefresh(payload.table);
        }
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    void supabase.removeChannel(channel);
  };
}

function isTableMissingError(error: { code?: string; message: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|schema cache/i.test(error.message)
  );
}

function isRpcMissingError(error: { code?: string; message: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /could not find the function|does not exist/i.test(error.message)
  );
}

export async function fetchPublicCatalogSnapshot(
  companyId?: string
): Promise<PublicCatalogSnapshot> {
  const cached = loadPublicCatalogCache();
  const isPreviewCustomized =
    typeof window !== 'undefined' &&
    window.localStorage?.getItem('domestiq_preview_catalog_customized') === '1';

  if (!companyId && isPreviewCustomized && cached) {
    return cached;
  }

  const empty = createEmptyErpState();
  const fallbackProfile = buildPublicCompanyProfile(empty.settings);
  let resolvedCompany = cached?.company;

  try {
    const rpcRes = await supabase.rpc('get_public_catalog', {
      p_company_id: companyId || null,
    });
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
      const payload = rpcRes.data as {
        company?: Record<string, unknown> | null;
        categories?: Array<Record<string, unknown>>;
        items?: Array<Record<string, unknown>>;
        brands?: Array<CatalogBrand>;
      };
      if (payload.company) {
        resolvedCompany = {
          id: str(payload.company.id, fallbackProfile.id),
          companyName: str(payload.company.companyName, fallbackProfile.companyName),
          tagline: str(payload.company.tagline, fallbackProfile.tagline),
          address: str(payload.company.address, fallbackProfile.address),
          phone: str(payload.company.phone, fallbackProfile.phone),
          email: str(payload.company.email, fallbackProfile.email),
          logoUrl: str(payload.company.logoUrl, fallbackProfile.logoUrl),
        };
      }
      const categories = Array.isArray(payload.categories)
        ? payload.categories.map((r) => mapCatalogCategoryRow(r))
        : [];
      const items = Array.isArray(payload.items)
        ? payload.items.map((r) => mapCatalogItemRow(r))
        : [];
      const brands = Array.isArray(payload.brands) ? payload.brands : cached?.brands;
      if (items.length > 0) {
        return {
          company: resolvedCompany || fallbackProfile,
          categories,
          items,
          ...(brands ? { brands } : {}),
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore anonymous RPC failure when running preview or un-migrated project
  }

  try {
    let catQuery = supabase
      .from('catalog_categories')
      .select('*')
      .eq('active', true)
      .order('sort_order', { ascending: true });
    let itemQuery = supabase
      .from('catalog_items')
      .select('*')
      .eq('published', true)
      .order('sort_order', { ascending: true });
    if (companyId) {
      catQuery = catQuery.eq('company_id', companyId);
      itemQuery = itemQuery.eq('company_id', companyId);
    }
    const [catRes, itemRes] = await Promise.all([catQuery, itemQuery]);
    if (!catRes.error && !itemRes.error && (itemRes.data?.length || 0) > 0) {
      return {
        company: resolvedCompany || fallbackProfile,
        categories: (catRes.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>)),
        items: (itemRes.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>)),
        ...(cached?.brands ? { brands: cached.brands } : {}),
        updatedAt: new Date().toISOString(),
      };
    }
  } catch {
    // Fallback cleanly to local cache or default corporate showcase
  }

  if (cached && cached.items.length > 0) {
    return cached;
  }

  const seed = createInitialSeedState();
  return {
    company: resolvedCompany || buildPublicCompanyProfile(seed.settings),
    categories: seed.catalogCategories,
    items: seed.catalogItems,
    brands: seed.settings.catalogBrands || [],
    updatedAt: new Date().toISOString(),
  };
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
  throwIfError(error, 'auth.resetPasswordForEmail');
}

export async function postJournalAtomicRpc(
  journal: JournalEntry,
  companyId: string
): Promise<void> {
  const serialized = serializePayload('journal_entries', { ...journal }, companyId);
  const { error } = await supabase.rpc('rpc_post_journal_atomic', {
    p_journal: serialized,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      await saveSupabaseRecord('journalEntries', journal.id, { ...journal }, true, companyId);
      return;
    }
    throwIfError(error, 'rpc_post_journal_atomic');
  }
}

export async function recordInvoicePaymentAtomicRpc(params: {
  invoiceId: string;
  companyId: string;
  payment: InvoicePayment;
  nextPaidAmount: number;
  nextBalanceDue: number;
  nextStatus: AccountingInvoice['status'];
  journal?: JournalEntry | null;
}): Promise<void> {
  const payPayload = serializePayload(
    'invoice_payments',
    {
      id: params.payment.id,
      amount: params.payment.amount,
      currency: params.payment.currency,
      exchangeRate: params.payment.exchangeRate ?? 16250,
      paymentMethod: params.payment.paymentMethod,
      referenceNo: params.payment.referenceNo ?? '',
      notes: params.payment.notes ?? '',
      recordedBy: params.payment.recordedBy,
      recordedByName: params.payment.recordedByName ?? '',
      paidAt: params.payment.paidAt,
    },
    params.companyId
  );
  const journalPayload = params.journal
    ? serializePayload('journal_entries', { ...params.journal }, params.companyId)
    : null;

  const { error } = await supabase.rpc('rpc_record_invoice_payment_atomic', {
    p_invoice_id: params.invoiceId,
    p_payment: payPayload,
    p_journal: journalPayload,
  });

  if (error) {
    if (isRpcMissingError(error)) {
      await saveSupabaseRecord(
        'invoices',
        params.invoiceId,
        {
          paidAmount: params.nextPaidAmount,
          balanceDue: params.nextBalanceDue,
          status: params.nextStatus,
        },
        false,
        params.companyId
      );
      await appendInvoicePayment(params.invoiceId, params.payment, params.companyId);
      if (params.journal) {
        await saveSupabaseRecord('journalEntries', params.journal.id, { ...params.journal }, true, params.companyId);
      }
      return;
    }
    throwIfError(error, 'rpc_record_invoice_payment_atomic');
  }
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
      await saveSupabaseRecord('products', params.productId, { warehouseStocks: params.warehouseStocks }, false, params.companyId);
      await createImmutableRecord('stockMovements', params.movement.id, { ...params.movement }, params.companyId);
      return;
    }
    throwIfError(error, 'rpc_stock_movement_atomic');
  }
}

export async function managePostingPeriodRpc(params: {
  companyId: string;
  periodId?: string;
  periodCode: string;
  periodName?: string;
  startDate: string;
  endDate: string;
  status: PostingPeriodStatus;
  notes?: string;
}): Promise<{ id: string } | null> {
  const { data, error } = await supabase.rpc('rpc_manage_posting_period', {
    p_period_id: toNullableUuid(params.periodId),
    p_period_code: params.periodCode,
    p_period_name: params.periodName || '',
    p_start_date: params.startDate,
    p_end_date: params.endDate,
    p_status: params.status,
    p_notes: params.notes || '',
  });
  if (error) {
    if (isRpcMissingError(error)) {
      const res = await supabase
        .from('accounting_periods')
        .upsert(
          {
            ...(params.periodId ? { id: params.periodId } : {}),
            company_id: params.companyId,
            period_code: params.periodCode,
            period_name: params.periodName || `Periode ${params.periodCode}`,
            start_date: params.startDate,
            end_date: params.endDate,
            status: params.status,
            notes: params.notes || '',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'company_id,period_code' }
        )
        .select('id')
        .maybeSingle();
      if (res.error && !isTableMissingError(res.error)) {
        throwIfError(res.error, 'accounting_periods.upsert');
      }
      return res.data ? { id: str((res.data as Record<string, unknown>).id) } : null;
    }
    throwIfError(error, 'rpc_manage_posting_period');
  }
  const obj = data as Record<string, unknown> | null;
  return obj && obj.id ? { id: str(obj.id) } : null;
}

export async function deletePostingPeriodInSupabase(
  companyId: string,
  periodId: string
): Promise<void> {
  const { error } = await supabase
    .from('accounting_periods')
    .delete()
    .eq('id', periodId)
    .eq('company_id', companyId);
  if (error && !isTableMissingError(error)) {
    throwIfError(error, 'accounting_periods.delete');
  }
}

export async function upsertGlDeterminationRpc(
  companyId: string,
  config: Partial<GlAccountDetermination>
): Promise<void> {
  const payload = {
    inventory_account_id: toNullableUuid(config.inventoryAccountId || undefined),
    grni_account_id: toNullableUuid(config.grniAccountId || undefined),
    cogs_account_id: toNullableUuid(config.cogsAccountId || undefined),
    revenue_account_id: toNullableUuid(config.revenueAccountId || undefined),
    ar_account_id: toNullableUuid(config.arAccountId || undefined),
    ap_account_id: toNullableUuid(config.apAccountId || undefined),
    ppn_masukan_account_id: toNullableUuid(config.ppnMasukanAccountId || undefined),
    ppn_keluaran_account_id: toNullableUuid(config.ppnKeluaranAccountId || undefined),
    realized_fx_gain_account_id: toNullableUuid(config.realizedFxGainAccountId || undefined),
    realized_fx_loss_account_id: toNullableUuid(config.realizedFxLossAccountId || undefined),
    unrealized_fx_gain_account_id: toNullableUuid(config.unrealizedFxGainAccountId || undefined),
    unrealized_fx_loss_account_id: toNullableUuid(config.unrealizedFxLossAccountId || undefined),
    default_cash_bank_account_id: toNullableUuid(config.defaultCashBankAccountId || undefined),
  };
  const { error } = await supabase.rpc('rpc_upsert_gl_account_determination', {
    p_config: payload,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      const res = await supabase
        .from('gl_account_determinations')
        .upsert(
          {
            company_id: companyId,
            ...payload,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'company_id' }
        );
      if (res.error && !isTableMissingError(res.error)) {
        throwIfError(res.error, 'gl_account_determinations.upsert');
      }
      return;
    }
    throwIfError(error, 'rpc_upsert_gl_account_determination');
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

// ============================================================================
// CRUD Operations (Direct PostgreSQL via Supabase JS Client)
// ============================================================================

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
    const { error } = await supabase.from(table).insert(row);
    throwIfError(error, `${table}.insert`);
  } else {
    delete row.id;
    delete row.company_id;
    delete row.created_by;
    delete row.created_at;
    if (allowedCols.has('updated_at')) {
      row.updated_at = now;
    }
    const { error } = await supabase.from(table).update(row).eq('id', docId).eq('company_id', companyId);
    throwIfError(error, `${table}.update`);
  }
}

export async function upsertPeriodOrBudget(
  collection: 'periodClosings' | 'budgets',
  docId: string,
  payload: Record<string, unknown>,
  companyId: string
): Promise<void> {
  const table = COLLECTION_TO_TABLE[collection];
  const row = serializePayload(table, payload, companyId);
  row.updated_at = new Date().toISOString();
  const periodKey = str(payload.periodKey || row.period_key);

  const { data: existingRow, error: lookupError } = await supabase
    .from(table)
    .select('id')
    .eq('company_id', companyId)
    .eq('period_key', periodKey)
    .maybeSingle();
  throwIfError(lookupError, `${table}.lookup`);

  if (existingRow?.id) {
    delete row.id;
    delete row.company_id;
    const { error } = await supabase
      .from(table)
      .update(row)
      .eq('id', existingRow.id)
      .eq('company_id', companyId);
    throwIfError(error, `${table}.update`);
  } else {
    row.id = UUID_REGEX.test(docId) ? docId : makeUuid();
    const { error } = await supabase.from(table).insert(row);
    throwIfError(error, `${table}.insert`);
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

export async function deletePurchaseOrdersWithLogs(
  poIds: string[],
  companyId: string
): Promise<void> {
  // purchase_order_logs has ON DELETE CASCADE
  await deleteSupabaseRecordsBatch('purchaseOrders', poIds, companyId);
}

export async function deleteInvoicesWithPayments(
  invoiceIds: string[],
  companyId: string
): Promise<void> {
  // invoice_payments has ON DELETE CASCADE
  await deleteSupabaseRecordsBatch('invoices', invoiceIds, companyId);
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

export async function appendInvoicePayment(
  invoiceId: string,
  payment: InvoicePayment,
  companyId: string
): Promise<void> {
  const row = serializePayload(
    'invoice_payments',
    {
      id: payment.id,
      invoice_id: invoiceId,
      amount: payment.amount,
      currency: payment.currency,
      exchangeRate: payment.exchangeRate ?? 16250,
      paymentMethod: payment.paymentMethod,
      referenceNo: payment.referenceNo ?? '',
      notes: payment.notes ?? '',
      recordedBy: payment.recordedBy,
      recordedByName: payment.recordedByName ?? '',
      paidAt: payment.paidAt || new Date().toISOString(),
    },
    companyId
  );
  const { error } = await supabase.from('invoice_payments').insert(row);
  throwIfError(error, 'invoice_payments.insert');
}

export async function createImmutableRecord(
  collection: 'stockMovements' | 'auditLogs' | 'notifications' | 'categories' | 'uoms',
  docId: string,
  payload: Record<string, unknown>,
  companyId: string
): Promise<void> {
  await saveSupabaseRecord(collection, docId, payload, true, companyId);
}

export async function markNotificationReadInSupabase(
  notifId: string,
  readBy: string[],
  companyId: string
): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_by: readBy })
    .eq('id', notifId)
    .eq('company_id', companyId);
  throwIfError(error, 'notifications.markRead');
}

export async function resetTotalDatabaseInSupabase(
  companyId: string,
  actorUid: string,
  currentSettings: CompanySettings
): Promise<void> {
  // Collect all attached storage file URLs before wiping records
  const [prdMedia, supMedia, cusMedia, poMedia, soMedia, catMedia] = await Promise.all([
    supabase.from('products').select('image_url, gallery_images').eq('company_id', companyId),
    supabase.from('suppliers').select('nib_doc_url, npwp_doc_url, ktp_director_doc_url').eq('company_id', companyId),
    supabase.from('customers').select('nib_doc_url, npwp_doc_url').eq('company_id', companyId),
    supabase.from('purchase_orders').select('attachment_urls').eq('company_id', companyId),
    supabase.from('sales_orders').select('pod_image_url').eq('company_id', companyId),
    supabase.from('catalog_items').select('image_url, gallery_images').eq('company_id', companyId),
  ]);

  const mediaUrlsToDelete: string[] = [];
  for (const r of prdMedia.data || []) {
    if (r.image_url) mediaUrlsToDelete.push(str(r.image_url));
    if (Array.isArray(r.gallery_images)) {
      for (const u of r.gallery_images) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of catMedia.data || []) {
    if (r.image_url) mediaUrlsToDelete.push(str(r.image_url));
    if (Array.isArray(r.gallery_images)) {
      for (const u of r.gallery_images) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of supMedia.data || []) {
    if (r.nib_doc_url) mediaUrlsToDelete.push(str(r.nib_doc_url));
    if (r.npwp_doc_url) mediaUrlsToDelete.push(str(r.npwp_doc_url));
    if (r.ktp_director_doc_url) mediaUrlsToDelete.push(str(r.ktp_director_doc_url));
  }
  for (const r of cusMedia.data || []) {
    if (r.nib_doc_url) mediaUrlsToDelete.push(str(r.nib_doc_url));
    if (r.npwp_doc_url) mediaUrlsToDelete.push(str(r.npwp_doc_url));
  }
  for (const r of poMedia.data || []) {
    if (Array.isArray(r.attachment_urls)) {
      for (const u of r.attachment_urls) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of soMedia.data || []) {
    if (r.pod_image_url) mediaUrlsToDelete.push(str(r.pod_image_url));
  }

  const tablesToClear: ErpTableName[] = [
    'catalog_items',
    'catalog_categories',
    'purchase_order_logs',
    'invoice_payments',
    'purchase_orders',
    'invoices',
    'sales_orders',
    'sales_quotations',
    'vendor_rfqs',
    'goods_returns',
    'inventory_batches',
    'accounting_period_locks',
    'monthly_budgets',
    'stock_movements',
    'journal_entries',
    'chart_of_accounts',
    'products',
    'suppliers',
    'customers',
    'warehouses',
    'categories',
    'uoms',
    'notifications',
    'audit_logs',
  ];

  for (const tbl of tablesToClear) {
    const { error } = await supabase.from(tbl).delete().eq('company_id', companyId);
    if ((tbl === 'catalog_items' || tbl === 'catalog_categories') && isTableMissingError(error)) {
      continue;
    }
    throwIfError(error, `${tbl}.reset`);
  }

  await deleteStorageFilesByUrls(mediaUrlsToDelete);

  await saveSupabaseRecord(
    'settings',
    companyId,
    {
      ...currentSettings,
      initialSeedCompleted: true,
      updatedBy: actorUid,
    },
    false,
    companyId
  );
}

export async function seedInitialDataToSupabase(
  companyId: string,
  actorUid: string,
  currentSettings: CompanySettings
): Promise<boolean> {
  // Cek apakah database sudah memiliki CoA / Gudang / Produk agar idempotent
  const [coaCheck, whCheck, prodCheck] = await Promise.all([
    supabase.from('chart_of_accounts').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('warehouses').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
  ]);
  throwIfError(coaCheck.error, 'seed.check.coa');
  throwIfError(whCheck.error, 'seed.check.warehouses');
  throwIfError(prodCheck.error, 'seed.check.products');

  if ((coaCheck.count || 0) > 0 || (whCheck.count || 0) > 0 || (prodCheck.count || 0) > 0) {
    await markSeedCompletedInSupabase(companyId, actorUid);
    return false;
  }

  const seed = remapSeedStateForCompany(createInitialSeedState(), companyId, actorUid);

  const upsertBatch = async (
    table: ErpTableName,
    items: Array<Record<string, unknown>>
  ): Promise<void> => {
    if (items.length === 0) return;
    const rows = items.map((item) => serializePayload(table, item, companyId));
    const { error } = await supabase.from(table).upsert(rows, { onConflict: 'id' });
    throwIfError(error, `${table}.seed`);
  };

  // 1. Master Data & Chart of Accounts (parent rows first for FKs)
  await upsertBatch('warehouses', seed.warehouses as unknown as Array<Record<string, unknown>>);
  await upsertBatch('categories', seed.categories as unknown as Array<Record<string, unknown>>);
  await upsertBatch('uoms', seed.uoms as unknown as Array<Record<string, unknown>>);
  await upsertBatch('suppliers', seed.suppliers as unknown as Array<Record<string, unknown>>);
  await upsertBatch('customers', seed.customers as unknown as Array<Record<string, unknown>>);
  await upsertBatch('products', seed.products as unknown as Array<Record<string, unknown>>);
  await upsertBatch('chart_of_accounts', seed.chartOfAccounts as unknown as Array<Record<string, unknown>>);

  // 2. Quotations, Purchase Orders + Logs, Sales Orders, RFQs, Goods Returns
  await upsertBatch('sales_quotations', seed.salesQuotations as unknown as Array<Record<string, unknown>>);
  await upsertBatch('purchase_orders', seed.purchaseOrders as unknown as Array<Record<string, unknown>>);

  const poLogRows: Array<Record<string, unknown>> = [];
  for (const po of seed.purchaseOrders) {
    for (const log of po.logs || []) {
      poLogRows.push({
        id: log.id,
        purchase_order_id: po.id,
        action: log.action,
        actorId: log.actorId,
        actorName: log.actorName,
        note: log.note ?? null,
        timestamp: log.timestamp,
      });
    }
  }
  await upsertBatch('purchase_order_logs', poLogRows);

  await upsertBatch('sales_orders', seed.salesOrders as unknown as Array<Record<string, unknown>>);
  await upsertBatch('vendor_rfqs', seed.vendorRfqs as unknown as Array<Record<string, unknown>>);
  await upsertBatch('goods_returns', seed.goodsReturns as unknown as Array<Record<string, unknown>>);

  // 3. Inventory Batches & Stock Movements
  await upsertBatch('inventory_batches', seed.inventoryBatches as unknown as Array<Record<string, unknown>>);
  await upsertBatch('stock_movements', seed.stockMovements as unknown as Array<Record<string, unknown>>);

  // 4. Invoices + Payments, Journal Entries, Period Locks, Budgets
  await upsertBatch('invoices', seed.invoices as unknown as Array<Record<string, unknown>>);

  const paymentRows: Array<Record<string, unknown>> = [];
  for (const inv of seed.invoices) {
    for (const pay of inv.payments || []) {
      paymentRows.push({
        id: pay.id,
        invoice_id: inv.id,
        amount: pay.amount,
        currency: pay.currency,
        exchangeRate: pay.exchangeRate ?? 16250,
        paymentMethod: pay.paymentMethod,
        referenceNo: pay.referenceNo ?? '',
        notes: pay.notes ?? '',
        recordedBy: pay.recordedBy,
        recordedByName: pay.recordedByName ?? '',
        paidAt: pay.paidAt,
      });
    }
  }
  await upsertBatch('invoice_payments', paymentRows);

  await upsertBatch('journal_entries', seed.journalEntries as unknown as Array<Record<string, unknown>>);
  await upsertBatch('accounting_period_locks', seed.periodClosings as unknown as Array<Record<string, unknown>>);
  await upsertBatch('monthly_budgets', seed.budgets as unknown as Array<Record<string, unknown>>);

  // 5. Audit Logs, Notifications & E-Katalog Showcase
  await upsertBatch('audit_logs', seed.auditLogs as unknown as Array<Record<string, unknown>>);
  await upsertBatch('notifications', seed.notifications as unknown as Array<Record<string, unknown>>);
  try {
    await upsertBatch('catalog_categories', seed.catalogCategories as unknown as Array<Record<string, unknown>>);
    await upsertBatch('catalog_items', seed.catalogItems as unknown as Array<Record<string, unknown>>);
  } catch (err) {
    console.warn('[Seed catalog warning]', err);
  }

  // 6. Update company metadata & mark initial seed complete
  await saveSupabaseRecord(
    'settings',
    companyId,
    {
      ...seed.settings,
      companyName: currentSettings.companyName || seed.settings.companyName,
      email: currentSettings.email || seed.settings.email,
      initialSeedCompleted: true,
      updatedBy: actorUid,
    },
    false,
    companyId
  );

  return true;
}

