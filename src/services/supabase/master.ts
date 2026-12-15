import { normalizeUserRole } from '../../models/rbac';
import type {
  CatalogBrand,
  CatalogCategory,
  CatalogItem,
  CatalogVariation,
  Category,
  CompanySettings,
  Customer,
  InventoryValuationMethod,
  Product,
  Supplier,
  Uom,
  UserProfile,
  Warehouse,
} from '../../models/types';
import { iso, num, str } from './shared';

export function mapProfileRow(row: Record<string, unknown>): UserProfile {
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

export function mapCompanyRow(row: Record<string, unknown>): CompanySettings {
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

export function mapWarehouseRow(row: Record<string, unknown>): Warehouse {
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

export function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    description: str(row.description),
    createdAt: iso(row.created_at),
  };
}

export function mapUomRow(row: Record<string, unknown>): Uom {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    createdAt: iso(row.created_at),
  };
}

export function mapSupplierRow(row: Record<string, unknown>): Supplier {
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
    ...(row.lead_time_days !== undefined && row.lead_time_days !== null
      ? { leadTimeDays: num(row.lead_time_days, 7) }
      : {}),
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

export function mapCustomerRow(row: Record<string, unknown>): Customer {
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

export function mapProductRow(row: Record<string, unknown>): Product {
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
    ...(row.primary_supplier_id ? { primarySupplierId: str(row.primary_supplier_id) } : {}),
    ...(row.moq !== undefined && row.moq !== null ? { moq: num(row.moq, 1) } : {}),
    ...(row.lead_time_days !== undefined && row.lead_time_days !== null
      ? { leadTimeDays: num(row.lead_time_days, 7) }
      : {}),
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
    stockPolicy:
      row.is_service === true || row.stock_policy === 'NON_STOCK'
        ? 'NON_STOCK'
        : 'STOCKED',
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

export function mapCatalogCategoryRow(row: Record<string, unknown>): CatalogCategory {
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

export function mapCatalogItemRow(row: Record<string, unknown>): CatalogItem {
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
