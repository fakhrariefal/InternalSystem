import { richHtmlToPlainText } from './richTextSanitizer';
import type {
  CatalogBrand,
  CatalogCategory,
  CatalogItem,
  CatalogVariation,
  CompanySettings,
  Product,
} from './types';

export const PUBLIC_CATALOG_CACHE_KEY = 'domestiq_public_catalog_v1';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PublicCompanyProfile {
  id: string;
  companyName: string;
  tagline?: string;
  address?: string;
  phone?: string;
  email?: string;
  logoUrl?: string;
}

export interface PublicCatalogSnapshot {
  company: PublicCompanyProfile;
  categories: CatalogCategory[];
  items: CatalogItem[];
  brands?: CatalogBrand[];
  updatedAt: string;
}

export interface CatalogCategoryGroup {
  category: CatalogCategory;
  indexNumber: number;
  items: CatalogItem[];
}

export const CATALOG_VALUE_PILLARS = [
  {
    title: 'Custom Sesuai Kebutuhan',
    description:
      'Spesifikasi teknis, kemasan, hingga volume pengadaan fleksibel mengikuti standar proyek dan operasional perusahaan Anda.',
  },
  {
    title: 'Kualitas Terjamin & Profesional',
    description:
      'Setiap produk melalui kurasi mutu standar industri dengan dukungan garansi resmi dan dokumentasi lengkap.',
  },
  {
    title: 'Proses Mudah & Tepat Waktu',
    description:
      'Satu pintu pengadaan B2B dengan penawaran transparan, pemrosesan cepat, dan pengiriman terjadwal ke berbagai lokasi.',
  },
] as const;

export function isPublicCatalogLocation(search: string, hash: string = ''): boolean {
  const params = new URLSearchParams(search || '');
  const catalogFlag = (params.get('catalog') || '').trim().toLowerCase();
  const modeFlag = (params.get('mode') || '').trim().toLowerCase();
  if (catalogFlag === '1' || catalogFlag === 'true' || modeFlag === 'catalog') {
    return true;
  }
  const cleanHash = (hash || '').trim().toLowerCase();
  return cleanHash === '#/catalog' || cleanHash === '#catalog';
}

export function extractPublicCatalogCompanyId(search: string): string | undefined {
  const params = new URLSearchParams(search || '');
  const raw = (params.get('c') || params.get('company') || '').trim();
  return UUID_REGEX.test(raw) ? raw : undefined;
}

export function buildPublicCatalogUrl(baseHref: string, companyId?: string): string {
  const url = new URL(baseHref);
  url.searchParams.delete('autostart');
  url.searchParams.delete('mode');
  url.searchParams.set('catalog', '1');
  if (companyId && UUID_REGEX.test(companyId.trim())) {
    url.searchParams.set('c', companyId.trim());
  } else {
    url.searchParams.delete('c');
  }
  url.hash = '';
  return url.toString();
}

export function sortCatalogCategories(categories: CatalogCategory[]): CatalogCategory[] {
  return [...categories].sort((a, b) => {
    const orderDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name, 'id');
  });
}

export function sortCatalogItems(items: CatalogItem[]): CatalogItem[] {
  return [...items].sort((a, b) => {
    if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
    const orderDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name, 'id');
  });
}

export function getCategoriesByLevel(
  categories: CatalogCategory[],
  level: 1 | 2 | 3,
  parentId?: string | null,
  options: { onlyActive?: boolean } = {}
): CatalogCategory[] {
  const { onlyActive = false } = options;
  return sortCatalogCategories(categories).filter((cat) => {
    if (onlyActive && !cat.active) return false;
    const effectiveLevel: 1 | 2 | 3 =
      cat.level === 2 || cat.level === 3 ? cat.level : cat.parentId ? 2 : 1;
    if (effectiveLevel !== level) return false;
    if (level === 1) return true;
    if (parentId !== undefined) {
      return (cat.parentId || null) === (parentId || null);
    }
    return true;
  });
}

export function getCategoryPathLabels(
  categories: CatalogCategory[],
  categoryId?: string | null,
  subCategoryId?: string | null,
  subSubCategoryId?: string | null,
  fallbacks?: { categoryName?: string; subCategoryName?: string; subSubCategoryName?: string }
): string[] {
  const byId = new Map(categories.map((c) => [c.id, c.name]));
  const parts: string[] = [];
  const l1 = (categoryId ? byId.get(categoryId) : '') || fallbacks?.categoryName || '';
  const l2 = (subCategoryId ? byId.get(subCategoryId) : '') || fallbacks?.subCategoryName || '';
  const l3 =
    (subSubCategoryId ? byId.get(subSubCategoryId) : '') || fallbacks?.subSubCategoryName || '';
  if (l1.trim()) parts.push(l1.trim());
  if (l2.trim()) parts.push(l2.trim());
  if (l3.trim()) parts.push(l3.trim());
  return parts;
}

export function getEffectiveCatalogBrands(
  settingsBrands: CatalogBrand[] | undefined,
  items: Array<Pick<CatalogItem, 'brand'>> = [],
  products: Array<Pick<Product, 'brand'>> = []
): CatalogBrand[] {
  const map = new Map<string, CatalogBrand>();
  const usedIds = new Set<string>();
  for (const b of settingsBrands || []) {
    const clean = (b.name || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    let id = (b.id || '').trim() || `brand_${key.replace(/[^a-z0-9]+/g, '_')}`;
    while (usedIds.has(id)) {
      id = `${id}_dup`;
    }
    usedIds.add(id);
    map.set(key, { ...b, id, name: clean });
  }
  for (const entry of [...items, ...products]) {
    const clean = (entry.brand || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!map.has(key)) {
      const baseId = `brand_${key.replace(/[^a-z0-9]+/g, '_')}`;
      let id = baseId;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `${baseId}_${suffix++}`;
      }
      usedIds.add(id);
      map.set(key, {
        id,
        name: clean,
        active: true,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export function computeMissingLegacyL1Categories<
  TLegacy extends { id: string; name: string; description?: string },
>(
  legacyCategories: readonly TLegacy[],
  existingCatalogCategories: readonly CatalogCategory[]
): TLegacy[] {
  const existingNames = new Set(
    existingCatalogCategories
      .filter((c) => (c.level ?? (c.parentId ? 2 : 1)) === 1)
      .map((c) => c.name.trim().toLowerCase())
      .filter(Boolean)
  );
  const seenBatch = new Set<string>();
  const missing: TLegacy[] = [];
  for (const cat of legacyCategories) {
    const key = (cat.name || '').trim().toLowerCase();
    if (!key || existingNames.has(key) || seenBatch.has(key)) continue;
    seenBatch.add(key);
    missing.push(cat);
  }
  return missing;
}

export function resolveUnifiedProductCategoryFields(params: {
  catalogCategoryId?: string;
  subCategoryId?: string | null;
  subSubCategoryId?: string | null;
  legacyCategoryId?: string;
  legacyCategoryName?: string;
  catalogCategories: readonly CatalogCategory[];
  legacyCategories: ReadonlyArray<{ id: string; name: string }>;
}): {
  categoryId: string;
  categoryName: string;
  catalogCategoryId?: string;
  subCategoryId: string | null;
  subCategoryName: string;
  subSubCategoryId: string | null;
  subSubCategoryName: string;
} {
  const l1Cat = params.catalogCategoryId
    ? params.catalogCategories.find((c) => c.id === params.catalogCategoryId)
    : undefined;
  const l2Cat = params.subCategoryId
    ? params.catalogCategories.find((c) => c.id === params.subCategoryId)
    : undefined;
  const l3Cat = params.subSubCategoryId
    ? params.catalogCategories.find((c) => c.id === params.subSubCategoryId)
    : undefined;

  const fallbackLegacyById = params.legacyCategoryId
    ? params.legacyCategories.find((c) => c.id === params.legacyCategoryId)
    : undefined;
  const resolvedName =
    l1Cat?.name || fallbackLegacyById?.name || (params.legacyCategoryName || '').trim();
  const matchedLegacyByName = resolvedName
    ? params.legacyCategories.find(
        (c) => c.name.trim().toLowerCase() === resolvedName.trim().toLowerCase()
      )
    : undefined;

  return {
    categoryId: fallbackLegacyById?.id || matchedLegacyByName?.id || '',
    categoryName: resolvedName,
    catalogCategoryId: l1Cat?.id || params.catalogCategoryId || undefined,
    subCategoryId: l2Cat?.id || params.subCategoryId || null,
    subCategoryName: l2Cat?.name || '',
    subSubCategoryId: l3Cat?.id || params.subSubCategoryId || null,
    subSubCategoryName: l3Cat?.name || '',
  };
}

export function findMatchingCatalogItemForProduct(
  product: Pick<Product, 'id' | 'sku'>,
  catalogItems: readonly CatalogItem[]
): CatalogItem | undefined {
  const bySource = catalogItems.find(
    (item) => item.sourceProductId && item.sourceProductId === product.id
  );
  if (bySource) return bySource;
  const cleanSku = (product.sku || '').trim().toLowerCase();
  if (!cleanSku) return undefined;
  return catalogItems.find((item) => (item.sku || '').trim().toLowerCase() === cleanSku);
}

export function buildCatalogItemPayloadFromProduct(params: {
  product: Product;
  catalogCategories: readonly CatalogCategory[];
  existingItem?: CatalogItem;
  published?: boolean;
  isFeatured?: boolean;
  sortOrder?: number;
}): {
  id?: string;
  isNew: boolean;
  categoryId: string;
  subCategoryId: string | null;
  subSubCategoryId: string | null;
  brand: string;
  sourceProductId: string;
  name: string;
  sku: string;
  description: string;
  descriptionHtml: string;
  highlights: string;
  unitLabel: string;
  priceDisplay: string;
  imageUrl: string;
  galleryImages: string[];
  variants: CatalogVariation[];
  isFeatured: boolean;
  published: boolean;
  sortOrder: number;
} {
  const { product, catalogCategories, existingItem } = params;
  const l1List = catalogCategories.filter(
    (c) => (c.level ?? (c.parentId ? 2 : 1)) === 1
  );
  const matchedL1 =
    (product.catalogCategoryId
      ? l1List.find((c) => c.id === product.catalogCategoryId)
      : undefined) ||
    ((product.categoryName || '').trim()
      ? l1List.find(
          (c) =>
            c.name.trim().toLowerCase() ===
            (product.categoryName || '').trim().toLowerCase()
        )
      : undefined) ||
    (existingItem?.categoryId
      ? l1List.find((c) => c.id === existingItem.categoryId)
      : undefined) ||
    l1List[0];

  const resolvedL1Id = matchedL1?.id || '';
  const validL2 =
    product.subCategoryId &&
    catalogCategories.some(
      (c) => c.id === product.subCategoryId && (!resolvedL1Id || c.parentId === resolvedL1Id)
    )
      ? product.subCategoryId
      : null;
  const validL3 =
    validL2 &&
    product.subSubCategoryId &&
    catalogCategories.some(
      (c) => c.id === product.subSubCategoryId && c.parentId === validL2
    )
      ? product.subSubCategoryId
      : null;

  const gallery = getItemGalleryImages({
    imageUrl: product.imageUrl,
    galleryImages: product.galleryImages,
  });
  const html = (product.descriptionHtml || '').trim();
  const plainFromHtml = html ? richHtmlToPlainText(html) : '';
  const rawDesc = (product.description || '').trim() || plainFromHtml;
  const safeDesc =
    rawDesc.length >= 4
      ? rawDesc
      : `${product.name}${product.sku ? ` (${product.sku})` : ''}${product.uomCode ? ` · ${product.uomCode}` : ''}`.trim();

  return {
    ...(existingItem ? { id: existingItem.id } : {}),
    isNew: !existingItem,
    categoryId: resolvedL1Id,
    subCategoryId: validL2,
    subSubCategoryId: validL3,
    brand: (product.brand || '').trim(),
    sourceProductId: product.id,
    name: product.name.trim(),
    sku: (product.sku || '').trim(),
    description: safeDesc,
    descriptionHtml: html || (rawDesc ? `<p>${rawDesc}</p>` : ''),
    highlights: (product.highlights || '').trim(),
    unitLabel: (product.uomCode || '').trim(),
    priceDisplay: '',
    imageUrl: gallery[0] || '',
    galleryImages: gallery,
    variants: (product.variants || []).map((v, idx) => ({
      id: v.id || `var_${idx}_${product.id}`,
      attributeType: (v.attributeType || 'Tipe').trim(),
      name: (v.name || '').trim(),
      ...(v.sku?.trim() ? { sku: v.sku.trim() } : {}),
      ...(v.note?.trim() ? { note: v.note.trim() } : {}),
    })),
    isFeatured: params.isFeatured ?? existingItem?.isFeatured ?? false,
    published: params.published ?? existingItem?.published ?? true,
    sortOrder: params.sortOrder ?? existingItem?.sortOrder ?? 1,
  };
}

export function isCatalogItemOutOfSyncWithProduct(
  item: CatalogItem,
  product: Product,
  catalogCategories: readonly CatalogCategory[]
): boolean {
  const next = buildCatalogItemPayloadFromProduct({
    product,
    catalogCategories,
    existingItem: item,
  });
  const curGallery = getItemGalleryImages(item);
  const nextGallery = getItemGalleryImages({
    imageUrl: next.imageUrl,
    galleryImages: next.galleryImages,
  });
  const curVariants = JSON.stringify(
    (item.variants || []).map((v) => ({
      attributeType: (v.attributeType || '').trim(),
      name: (v.name || '').trim(),
      sku: (v.sku || '').trim(),
    }))
  );
  const nextVariants = JSON.stringify(
    next.variants.map((v) => ({
      attributeType: (v.attributeType || '').trim(),
      name: (v.name || '').trim(),
      sku: (v.sku || '').trim(),
    }))
  );
  return (
    item.name.trim() !== next.name ||
    (item.sku || '').trim().toUpperCase() !== next.sku.toUpperCase() ||
    (item.brand || '').trim() !== next.brand ||
    (item.unitLabel || '').trim().toUpperCase() !== next.unitLabel.toUpperCase() ||
    (item.categoryId || '') !== next.categoryId ||
    (item.subCategoryId || null) !== next.subCategoryId ||
    (item.subSubCategoryId || null) !== next.subSubCategoryId ||
    (item.highlights || '').trim() !== next.highlights ||
    (item.descriptionHtml || '').trim() !== next.descriptionHtml ||
    (item.imageUrl || '').trim() !== next.imageUrl ||
    JSON.stringify(curGallery) !== JSON.stringify(nextGallery) ||
    curVariants !== nextVariants
  );
}

export function getAvailableMasterProductsForCatalog(
  products: readonly Product[],
  catalogItems: readonly CatalogItem[]
): Array<{ product: Product; linkedCatalogItem?: CatalogItem }> {
  return [...products]
    .filter((p) => p.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .map((product) => ({
      product,
      linkedCatalogItem: findMatchingCatalogItemForProduct(product, catalogItems),
    }));
}

export function getItemGalleryImages(
  item: Pick<CatalogItem, 'imageUrl' | 'galleryImages'>
): string[] {
  const list: string[] = [];
  const seen = new Set<string>();
  const push = (val?: string) => {
    const clean = (val || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    list.push(clean);
  };
  push(item.imageUrl);
  for (const img of item.galleryImages || []) {
    push(img);
  }
  return list;
}

export function formatVariantsSummary(variants?: CatalogVariation[]): string {
  if (!Array.isArray(variants) || variants.length === 0) return '';
  return variants
    .map((v) => {
      const t = (v.attributeType || '').trim();
      const n = (v.name || '').trim();
      if (!n) return '';
      return t ? `${t}: ${n}` : n;
    })
    .filter(Boolean)
    .join(' · ');
}

export function groupCatalogByCategories(
  categories: CatalogCategory[],
  items: CatalogItem[],
  options: {
    onlyPublished?: boolean;
    onlyActiveCategories?: boolean;
    categoryId?: string;
    subCategoryId?: string;
    subSubCategoryId?: string;
    brand?: string;
    searchQuery?: string;
    includeEmptyCategories?: boolean;
  } = {}
): CatalogCategoryGroup[] {
  const {
    onlyPublished = true,
    onlyActiveCategories = true,
    categoryId = 'ALL',
    subCategoryId = 'ALL',
    subSubCategoryId = 'ALL',
    brand = 'ALL',
    searchQuery = '',
    includeEmptyCategories = false,
  } = options;

  const q = searchQuery.trim().toLowerCase();
  const brandFilter = brand.trim().toLowerCase();

  const filteredItems = sortCatalogItems(items).filter((item) => {
    if (onlyPublished && !item.published) return false;
    if (categoryId !== 'ALL' && item.categoryId !== categoryId) return false;
    if (subCategoryId !== 'ALL' && (item.subCategoryId || '') !== subCategoryId) return false;
    if (subSubCategoryId !== 'ALL' && (item.subSubCategoryId || '') !== subSubCategoryId) {
      return false;
    }
    if (brand !== 'ALL' && (item.brand || '').trim().toLowerCase() !== brandFilter) {
      return false;
    }
    if (q) {
      const variantsHay = (item.variants || [])
        .map((v) => `${v.attributeType} ${v.name} ${v.sku || ''}`)
        .join(' ');
      const hay =
        `${item.name} ${item.sku || ''} ${item.brand || ''} ${item.description} ${item.highlights || ''} ${item.categoryName} ${item.subCategoryName || ''} ${item.subSubCategoryName || ''} ${variantsHay}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Group under Level 1 root categories (fall back to non-sub categories for legacy items)
  const sortedCategories = sortCatalogCategories(categories).filter((cat) => {
    if (onlyActiveCategories && !cat.active) return false;
    const isRoot = (cat.level ?? (cat.parentId ? 2 : 1)) === 1;
    if (!isRoot) return false;
    if (categoryId !== 'ALL' && cat.id !== categoryId) return false;
    return true;
  });

  const itemsByCategory = new Map<string, CatalogItem[]>();
  const matchedIds = new Set<string>();
  for (const cat of sortedCategories) {
    itemsByCategory.set(cat.id, []);
    matchedIds.add(cat.id);
  }

  const uncategorized: CatalogItem[] = [];
  for (const item of filteredItems) {
    if (matchedIds.has(item.categoryId)) {
      itemsByCategory.get(item.categoryId)!.push(item);
    } else if (categoryId === 'ALL') {
      uncategorized.push(item);
    }
  }

  const groups: CatalogCategoryGroup[] = [];
  let indexCounter = 1;

  for (const cat of sortedCategories) {
    const catItems = itemsByCategory.get(cat.id) || [];
    if (!includeEmptyCategories && catItems.length === 0) continue;
    groups.push({
      category: cat,
      indexNumber: indexCounter++,
      items: catItems,
    });
  }

  if (uncategorized.length > 0) {
    groups.push({
      category: {
        id: 'uncategorized',
        name: 'Produk Lainnya',
        description: 'Produk pilihan PT Domestiq Hub Indonesia',
        level: 1,
        sortOrder: 999,
        active: true,
        createdBy: '',
        createdAt: '',
        updatedAt: '',
      },
      indexNumber: indexCounter,
      items: uncategorized,
    });
  }

  return groups;
}

export function validateCatalogCategoryInput(input: {
  name: string;
  description?: string;
}): string | null {
  const name = (input.name || '').trim();
  if (name.length < 2) {
    return 'Nama kategori katalog minimal 2 karakter.';
  }
  if (name.length > 100) {
    return 'Nama kategori katalog maksimal 100 karakter.';
  }
  return null;
}

export function validateCatalogItemInput(input: {
  name: string;
  categoryId: string;
  description: string;
}): string | null {
  if (!(input.categoryId || '').trim()) {
    return 'Pilih kategori katalog terlebih dahulu.';
  }
  const name = (input.name || '').trim();
  if (name.length < 2) {
    return 'Nama barang katalog minimal 2 karakter.';
  }
  if (name.length > 180) {
    return 'Nama barang katalog maksimal 180 karakter.';
  }
  const desc = (input.description || '').trim();
  if (desc.length < 4) {
    return 'Deskripsi barang minimal 4 karakter agar informatif di katalog & PDF.';
  }
  return null;
}

export function buildPublicCompanyProfile(settings: CompanySettings): PublicCompanyProfile {
  return {
    id: settings.id || 'company',
    companyName: settings.companyName || 'PT Domestiq Hub Indonesia',
    tagline: settings.tagline || 'One Stop B2B Industrial Supply Solution',
    address:
      settings.address ||
      'Jl. Danau Sunter Selatan Blok O-4 No. 18, Sunter, Jakarta Utara 14350',
    phone: settings.phone || '+62 21 6518 2200',
    email: settings.email || 'sales@domestiqhub.co.id',
    logoUrl: settings.logoUrl || '/assets/aistudio/image_21c89ab0.png',
  };
}

export function savePublicCatalogCache(snapshot: PublicCatalogSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PUBLIC_CATALOG_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadPublicCatalogCache(): PublicCatalogSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicCatalogSnapshot;
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getCatalogMonogram(name: string): string {
  const words = (name || 'DH').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'DH';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

export function formatCatalogMetaLine(
  item: Pick<CatalogItem, 'sku' | 'unitLabel' | 'priceDisplay'>,
  options: { includePrice?: boolean } = {}
): string {
  const { includePrice = false } = options;
  return [item.sku, item.unitLabel, includePrice ? item.priceDisplay : '']
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join(' · ');
}

export interface CatalogSelectionEntry {
  itemId: string;
  qty: number;
  variantLabel?: string;
}

export interface CustomRfqItem {
  id: string;
  name: string;
  qty: number;
  unitLabel: string;
  notes?: string;
}

export function sanitizeCatalogQty(raw: unknown, fallback: number = 1): number {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(num) || num < 1) return Math.max(1, Math.floor(fallback));
  return Math.min(999999, Math.floor(num));
}

export function upsertCatalogSelectionEntry(
  entries: CatalogSelectionEntry[],
  itemId: string,
  options: { qty?: number; variantLabel?: string } = {}
): CatalogSelectionEntry[] {
  const cleanId = (itemId || '').trim();
  if (!cleanId) return entries;
  const idx = entries.findIndex((e) => e.itemId === cleanId);
  if (idx === -1) {
    return [
      ...entries,
      {
        itemId: cleanId,
        qty: sanitizeCatalogQty(options.qty, 1),
        ...(options.variantLabel?.trim() ? { variantLabel: options.variantLabel.trim() } : {}),
      },
    ];
  }
  return entries.map((e, i) =>
    i === idx
      ? {
          ...e,
          qty: options.qty !== undefined ? sanitizeCatalogQty(options.qty, e.qty) : e.qty,
          ...(options.variantLabel !== undefined
            ? options.variantLabel.trim()
              ? { variantLabel: options.variantLabel.trim() }
              : { variantLabel: undefined }
            : {}),
        }
      : e
  );
}

export function toggleCatalogSelectionEntry(
  entries: CatalogSelectionEntry[],
  itemId: string,
  options: { defaultQty?: number; variantLabel?: string } = {}
): CatalogSelectionEntry[] {
  const cleanId = (itemId || '').trim();
  if (!cleanId) return entries;
  if (entries.some((e) => e.itemId === cleanId)) {
    return entries.filter((e) => e.itemId !== cleanId);
  }
  return upsertCatalogSelectionEntry(entries, cleanId, {
    qty: options.defaultQty ?? 1,
    variantLabel: options.variantLabel,
  });
}

export function setCatalogSelectionEntryQty(
  entries: CatalogSelectionEntry[],
  itemId: string,
  qty: number
): CatalogSelectionEntry[] {
  const cleanId = (itemId || '').trim();
  if (!cleanId) return entries;
  const nextQty = sanitizeCatalogQty(qty, 1);
  return entries.map((e) => (e.itemId === cleanId ? { ...e, qty: nextQty } : e));
}

export function toggleCatalogCategorySelectionEntries(
  entries: CatalogSelectionEntry[],
  categoryItems: Array<Pick<CatalogItem, 'id'>>
): CatalogSelectionEntry[] {
  if (categoryItems.length === 0) return entries;
  const currentMap = new Map(entries.map((e) => [e.itemId, e]));
  const categoryIds = categoryItems.map((item) => item.id);
  const allSelected = categoryIds.every((id) => currentMap.has(id));

  if (allSelected) {
    const removeSet = new Set(categoryIds);
    return entries.filter((e) => !removeSet.has(e.itemId));
  }

  const next = [...entries];
  for (const id of categoryIds) {
    if (!currentMap.has(id)) {
      const added: CatalogSelectionEntry = { itemId: id, qty: 1 };
      next.push(added);
      currentMap.set(id, added);
    }
  }
  return next;
}

export function getTotalSelectionUnits(
  entries: readonly Pick<CatalogSelectionEntry, 'qty'>[],
  customItems: readonly Pick<CustomRfqItem, 'qty'>[] = []
): number {
  let total = 0;
  for (const entry of entries) total += sanitizeCatalogQty(entry.qty, 1);
  for (const custom of customItems) total += sanitizeCatalogQty(custom.qty, 1);
  return total;
}

export function validateCustomRfqItemInput(input: {
  name: string;
  qty: unknown;
}): string | null {
  if ((input.name || '').trim().length < 2) {
    return 'Nama atau spesifikasi barang minimal 2 karakter.';
  }
  const num = Number(input.qty);
  if (!Number.isFinite(num) || num < 1) {
    return 'Qty harus minimal 1.';
  }
  return null;
}

export function toggleCatalogSelectionId(
  selectedIds: string[],
  itemId: string
): string[] {
  const cleanId = (itemId || '').trim();
  if (!cleanId) return selectedIds;
  if (selectedIds.includes(cleanId)) {
    return selectedIds.filter((id) => id !== cleanId);
  }
  return [...selectedIds, cleanId];
}

export function toggleCatalogCategorySelection(
  selectedIds: string[],
  categoryItems: Array<Pick<CatalogItem, 'id'>>
): string[] {
  if (categoryItems.length === 0) return selectedIds;
  const currentSet = new Set(selectedIds);
  const categoryIds = categoryItems.map((item) => item.id);
  const allSelected = categoryIds.every((id) => currentSet.has(id));

  if (allSelected) {
    const removeSet = new Set(categoryIds);
    return selectedIds.filter((id) => !removeSet.has(id));
  }

  const next = [...selectedIds];
  for (const id of categoryIds) {
    if (!currentSet.has(id)) {
      next.push(id);
      currentSet.add(id);
    }
  }
  return next;
}

export function countSelectedInCategory(
  selectedSet: ReadonlySet<string>,
  categoryItems: Array<Pick<CatalogItem, 'id'>>
): number {
  let count = 0;
  for (const item of categoryItems) {
    if (selectedSet.has(item.id)) count += 1;
  }
  return count;
}

export function filterCatalogGroupsBySelectedIds(
  groups: CatalogCategoryGroup[],
  selectedIds: ReadonlySet<string> | string[]
): CatalogCategoryGroup[] {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  if (idSet.size === 0) return [];

  const filtered: CatalogCategoryGroup[] = [];
  let nextIndex = 1;
  for (const group of groups) {
    const pickedItems = group.items.filter((item) => idSet.has(item.id));
    if (pickedItems.length === 0) continue;
    filtered.push({
      category: group.category,
      indexNumber: nextIndex++,
      items: pickedItems,
    });
  }
  return filtered;
}

export interface BulkRfqFormValues {
  name: string;
  companyName: string;
  whatsapp: string;
  email: string;
  notes: string;
}

export type BulkRfqFieldKey = 'name' | 'companyName' | 'whatsapp' | 'email';
export type BulkRfqFieldErrors = Partial<Record<BulkRfqFieldKey, string>>;

const EMAIL_SIMPLE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateBulkRfqForm(values: BulkRfqFormValues): BulkRfqFieldErrors {
  const errors: BulkRfqFieldErrors = {};

  if ((values.name || '').trim().length < 2) {
    errors.name = 'Nama lengkap wajib diisi (minimal 2 karakter).';
  }

  if ((values.companyName || '').trim().length < 2) {
    errors.companyName = 'Nama perusahaan wajib diisi.';
  }

  const digits = (values.whatsapp || '').replace(/[^\d]/g, '');
  if (!digits) {
    errors.whatsapp = 'Nomor WhatsApp wajib diisi.';
  } else if (digits.length < 9 || digits.length > 15) {
    errors.whatsapp = 'Nomor WhatsApp harus 9–15 digit.';
  }

  const email = (values.email || '').trim();
  if (!email) {
    errors.email = 'Alamat email wajib diisi.';
  } else if (!EMAIL_SIMPLE_REGEX.test(email)) {
    errors.email = 'Format alamat email belum valid.';
  }

  return errors;
}

export function normalizeWhatsappPhoneForWaMe(phone?: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '');
  if (!digits) return '622165182200';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

export function buildBulkRfqWhatsappMessage(params: {
  refCode: string;
  recipientCompany: string;
  sender: {
    name: string;
    companyName: string;
    whatsapp: string;
    email: string;
    notes?: string;
  };
  items: Array<{
    name: string;
    brand?: string;
    sku?: string;
    unitLabel?: string;
    qty?: number;
    variantLabel?: string;
  }>;
  customItems?: Array<{
    name: string;
    qty: number;
    unitLabel?: string;
    notes?: string;
  }>;
}): string {
  const { refCode, recipientCompany, sender, items, customItems = [] } = params;
  const totalCount = items.length + customItems.length;
  const lines = [
    `Halo Tim Sales ${recipientCompany},`,
    `Saya ingin meminta penawaran resmi (${refCode}) untuk ${totalCount} produk berikut:`,
    '',
  ];

  if (items.length > 0) {
    lines.push('*Daftar Produk Dipilih:*');
    items.forEach((item, idx) => {
      const meta = [item.brand, item.sku, item.variantLabel, !item.qty ? item.unitLabel : '']
        .filter(Boolean)
        .join(' · ');
      const qtyPart =
        item.qty && item.qty > 0
          ? ` — Qty: ${item.qty}${item.unitLabel ? ` ${item.unitLabel}` : ''}`
          : '';
      lines.push(`${idx + 1}. ${item.name}${meta ? ` (${meta})` : ''}${qtyPart}`);
    });
  }

  if (customItems.length > 0) {
    if (items.length > 0) lines.push('');
    lines.push('*Barang Tambahan / Di Luar Katalog:*');
    customItems.forEach((custom, idx) => {
      const unitPart = (custom.unitLabel || '').trim();
      const qtyPart = ` — Qty: ${sanitizeCatalogQty(custom.qty, 1)}${unitPart ? ` ${unitPart}` : ''}`;
      const notePart = (custom.notes || '').trim() ? ` (${custom.notes!.trim()})` : '';
      lines.push(`${idx + 1}. ${custom.name}${qtyPart}${notePart}`);
    });
  }

  lines.push(
    '',
    '*Data Pengirim:*',
    `- Nama: ${sender.name}`,
    `- Perusahaan: ${sender.companyName}`,
    `- WhatsApp: ${sender.whatsapp}`,
    `- Email: ${sender.email}`
  );

  const cleanNotes = (sender.notes || '').trim();
  if (cleanNotes) {
    lines.push('', `*Catatan:* ${cleanNotes}`);
  }

  lines.push('', 'Mohon informasi harga dan ketersediaannya. Terima kasih.');
  return lines.join('\n');
}

export function buildBulkRfqWhatsappUrl(
  targetPhone: string | undefined,
  message: string
): string {
  const waPhone = normalizeWhatsappPhoneForWaMe(targetPhone);
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
}

export interface BulkRfqEmailItem {
  name: string;
  brand?: string;
  sku?: string;
  unitLabel?: string;
  qty?: number;
  variantLabel?: string;
}

export interface BulkRfqEmailCustomItem {
  name: string;
  qty: number;
  unitLabel?: string;
  notes?: string;
}

export interface BulkRfqEmailParams {
  refCode?: string;
  submittedAt?: string;
  recipientCompany: string;
  catalogUrl?: string;
  sender: {
    name?: string;
    companyName?: string;
    whatsapp?: string;
    email?: string;
    notes?: string;
  };
  items: BulkRfqEmailItem[];
  customItems?: BulkRfqEmailCustomItem[];
}

function escapeEmailHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildBulkRfqEmailSubject(params: {
  refCode?: string;
  senderCompany?: string;
  senderName?: string;
  totalCount: number;
}): string {
  const refPrefix = params.refCode?.trim() ? `[${params.refCode.trim()}] ` : '';
  const clientLabel = (params.senderCompany || params.senderName || '').trim();
  const countLabel = `${Math.max(1, params.totalCount)} Item`;
  return clientLabel
    ? `${refPrefix}Permintaan Penawaran Harga (${countLabel}) — ${clientLabel}`
    : `${refPrefix}Permintaan Penawaran Harga Produk E-Katalog (${countLabel})`;
}

export function buildBulkRfqEmailMessage(params: BulkRfqEmailParams): string {
  const {
    refCode,
    submittedAt,
    recipientCompany,
    catalogUrl,
    sender,
    items,
    customItems = [],
  } = params;
  const totalCount = items.length + customItems.length;
  const totalUnits = getTotalSelectionUnits(
    items.map((it) => ({ qty: sanitizeCatalogQty(it.qty, 1) })),
    customItems
  );
  const cleanName = (sender.name || '').trim();
  const cleanCompany = (sender.companyName || '').trim();
  const cleanWhatsapp = (sender.whatsapp || '').trim();
  const cleanEmail = (sender.email || '').trim();
  const cleanNotes = (sender.notes || '').trim();
  const dateDisplay =
    (submittedAt || '').trim() ||
    new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  const sepMajor = '==================================================';
  const sepMinor = '--------------------------------------------------';

  const lines: string[] = [
    'Kepada Yth.',
    `Tim Sales & Procurement — ${recipientCompany}`,
    '',
    'Dengan hormat,',
    '',
    'Melalui email ini kami mengajukan permintaan penawaran harga resmi (Request for Quotation) untuk kebutuhan pengadaan berikut:',
    '',
    'RINGKASAN PERMINTAAN PENAWARAN',
    sepMajor,
  ];

  if (refCode?.trim()) {
    lines.push(`No. Referensi  : ${refCode.trim()}`);
  }
  lines.push(`Tanggal        : ${dateDisplay}`);
  if (cleanCompany) {
    lines.push(`Perusahaan     : ${cleanCompany}`);
  }
  if (cleanName) {
    lines.push(`Nama PIC       : ${cleanName}`);
  }
  lines.push(`Total Barang   : ${totalCount} Item (${totalUnits} Total Qty)`);

  if (items.length > 0) {
    lines.push('', 'I. DAFTAR PRODUK KATALOG', sepMinor);
    items.forEach((item, idx) => {
      const qtyNum = sanitizeCatalogQty(item.qty, 1);
      const unitStr = (item.unitLabel || 'Unit').trim();
      const brandSku = [item.brand, item.sku].filter(Boolean).join(' · ');
      lines.push(`${idx + 1}. ${item.name}`);
      if (brandSku) {
        lines.push(`   Brand / SKU : ${brandSku}`);
      }
      if (item.variantLabel?.trim()) {
        lines.push(`   Varian      : ${item.variantLabel.trim()}`);
      }
      lines.push(`   Kebutuhan   : ${qtyNum} ${unitStr}`);
      if (idx < items.length - 1) lines.push('');
    });
  }

  if (customItems.length > 0) {
    lines.push('', 'II. BARANG KHUSUS / DI LUAR KATALOG', sepMinor);
    customItems.forEach((custom, idx) => {
      const qtyNum = sanitizeCatalogQty(custom.qty, 1);
      const unitStr = (custom.unitLabel || 'Unit').trim();
      lines.push(`${idx + 1}. ${custom.name}`);
      lines.push(`   Kebutuhan   : ${qtyNum} ${unitStr}`);
      if (custom.notes?.trim()) {
        lines.push(`   Spesifikasi : ${custom.notes.trim()}`);
      }
      if (idx < customItems.length - 1) lines.push('');
    });
  }

  if (cleanNotes) {
    lines.push('', 'CATATAN KEBUTUHAN & PENGIRIMAN', sepMinor, cleanNotes);
  }

  if (cleanName || cleanCompany || cleanWhatsapp || cleanEmail) {
    lines.push('', 'IDENTITAS PEMOHON', sepMinor);
    if (cleanName) lines.push(`Nama PIC       : ${cleanName}`);
    if (cleanCompany) lines.push(`Perusahaan     : ${cleanCompany}`);
    if (cleanWhatsapp) lines.push(`No. WhatsApp   : ${cleanWhatsapp}`);
    if (cleanEmail) lines.push(`Email          : ${cleanEmail}`);
  }

  if (catalogUrl?.trim()) {
    lines.push('', `Referensi E-Katalog: ${catalogUrl.trim()}`);
  }

  lines.push(
    '',
    'Mohon kesediaannya untuk mengirimkan surat penawaran resmi (Quotation) beserta informasi harga terbaik, ketersediaan stok, dan estimasi waktu pengiriman.',
    '',
    'Atas perhatian dan kerja samanya, kami ucapkan terima kasih.',
    '',
    'Hormat kami,',
    ''
  );

  if (cleanName) lines.push(cleanName);
  if (cleanCompany) lines.push(cleanCompany);
  const footerContacts = [
    cleanWhatsapp ? `WA: ${cleanWhatsapp}` : '',
    cleanEmail ? `Email: ${cleanEmail}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  if (footerContacts) lines.push(footerContacts);

  return lines.join('\n');
}

export function buildBulkRfqEmailHtml(params: BulkRfqEmailParams): string {
  const {
    refCode,
    submittedAt,
    recipientCompany,
    catalogUrl,
    sender,
    items,
    customItems = [],
  } = params;
  const totalCount = items.length + customItems.length;
  const totalUnits = getTotalSelectionUnits(
    items.map((it) => ({ qty: sanitizeCatalogQty(it.qty, 1) })),
    customItems
  );
  const dateDisplay =
    (submittedAt || '').trim() ||
    new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  const itemRowsHtml = items
    .map((item, idx) => {
      const qtyNum = sanitizeCatalogQty(item.qty, 1);
      const unitStr = escapeEmailHtml((item.unitLabel || 'Unit').trim());
      const meta = [item.brand, item.sku, item.variantLabel]
        .filter(Boolean)
        .map((m) => escapeEmailHtml(String(m)))
        .join(' &middot; ');
      const rowBg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      return `<tr style="background:${rowBg};">
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;color:#64748B;font-size:12px;vertical-align:top;">${idx + 1}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;vertical-align:top;">
          <div style="font-weight:600;color:#0B1B3A;font-size:13px;line-height:1.35;">${escapeEmailHtml(item.name)}</div>
          ${meta ? `<div style="margin-top:3px;color:#475569;font-size:11px;">${meta}</div>` : ''}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;text-align:right;font-weight:700;color:#0B1B3A;font-size:13px;white-space:nowrap;vertical-align:top;">${qtyNum}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;color:#475569;font-size:12px;white-space:nowrap;vertical-align:top;">${unitStr}</td>
      </tr>`;
    })
    .join('');

  const customRowsHtml = customItems
    .map((custom, idx) => {
      const qtyNum = sanitizeCatalogQty(custom.qty, 1);
      const unitStr = escapeEmailHtml((custom.unitLabel || 'Unit').trim());
      const rowBg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      return `<tr style="background:${rowBg};">
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;color:#64748B;font-size:12px;vertical-align:top;">${idx + 1}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;vertical-align:top;">
          <div style="font-weight:600;color:#0B1B3A;font-size:13px;line-height:1.35;">${escapeEmailHtml(custom.name)}</div>
          ${custom.notes?.trim() ? `<div style="margin-top:3px;color:#1B5E99;font-size:11px;">Spek: ${escapeEmailHtml(custom.notes.trim())}</div>` : ''}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;text-align:right;font-weight:700;color:#0B1B3A;font-size:13px;white-space:nowrap;vertical-align:top;">${qtyNum}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;color:#475569;font-size:12px;white-space:nowrap;vertical-align:top;">${unitStr}</td>
      </tr>`;
    })
    .join('');

  const cleanName = escapeEmailHtml((sender.name || '-').trim());
  const cleanCompany = escapeEmailHtml((sender.companyName || '-').trim());
  const cleanWhatsapp = escapeEmailHtml((sender.whatsapp || '-').trim());
  const cleanEmail = escapeEmailHtml((sender.email || '-').trim());
  const cleanNotes = (sender.notes || '').trim();

  return `<div style="font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;max-width:680px;color:#0F172A;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
  <div style="background:#0B1B3A;padding:18px 22px;border-bottom:3px solid #D9AA32;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#D9AA32;">Permintaan Penawaran Harga (RFQ)</div>
    <div style="margin-top:4px;font-size:17px;font-weight:700;color:#FFFFFF;">${escapeEmailHtml(recipientCompany)}</div>
    <div style="margin-top:6px;font-size:12px;color:#CBD5E1;">
      ${refCode?.trim() ? `Ref: <strong style="color:#FFFFFF;">${escapeEmailHtml(refCode.trim())}</strong> &middot; ` : ''}${escapeEmailHtml(dateDisplay)} &middot; ${totalCount} Item (${totalUnits} Unit)
    </div>
  </div>
  <div style="padding:20px 22px;font-size:13px;line-height:1.6;color:#334155;">
    <p style="margin:0 0 10px 0;">Kepada Yth. <strong>Tim Sales &amp; Procurement ${escapeEmailHtml(recipientCompany)}</strong>,</p>
    <p style="margin:0 0 16px 0;">Dengan hormat, kami mengajukan permintaan penawaran harga resmi untuk kebutuhan pengadaan berikut:</p>
    ${items.length > 0 ? `<div style="margin-bottom:16px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#1B5E99;margin-bottom:6px;">Daftar Produk Katalog (${items.length})</div>
      <table style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;">
        <thead>
          <tr style="background:#F1F5F9;">
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:36px;">No</th>
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;">Produk &amp; Spesifikasi</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:64px;">Qty</th>
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:80px;">Satuan</th>
          </tr>
        </thead>
        <tbody>${itemRowsHtml}</tbody>
      </table>
    </div>` : ''}
    ${customItems.length > 0 ? `<div style="margin-bottom:16px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#1B5E99;margin-bottom:6px;">Barang Khusus / Di Luar Katalog (${customItems.length})</div>
      <table style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;">
        <thead>
          <tr style="background:#F1F5F9;">
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:36px;">No</th>
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;">Nama / Spesifikasi Barang</th>
            <th style="padding:8px 12px;text-align:right;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:64px;">Qty</th>
            <th style="padding:8px 12px;text-align:left;font-size:11px;color:#0B1B3A;border-bottom:1px solid #CBD5E1;width:80px;">Satuan</th>
          </tr>
        </thead>
        <tbody>${customRowsHtml}</tbody>
      </table>
    </div>` : ''}
    ${cleanNotes ? `<div style="margin-bottom:16px;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;">
      <div style="font-size:11px;font-weight:700;color:#0B1B3A;margin-bottom:4px;">Catatan Kebutuhan &amp; Pengiriman</div>
      <div style="font-size:12.5px;color:#334155;">${escapeEmailHtml(cleanNotes)}</div>
    </div>` : ''}
    <div style="padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;margin-bottom:16px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#0B1B3A;margin-bottom:6px;">Identitas Pemohon</div>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
        <tr><td style="padding:2px 0;color:#64748B;width:110px;">Nama PIC</td><td style="padding:2px 0;font-weight:600;color:#0B1B3A;">${cleanName}</td></tr>
        <tr><td style="padding:2px 0;color:#64748B;">Perusahaan</td><td style="padding:2px 0;font-weight:600;color:#0B1B3A;">${cleanCompany}</td></tr>
        <tr><td style="padding:2px 0;color:#64748B;">No. WhatsApp</td><td style="padding:2px 0;color:#0F172A;">${cleanWhatsapp}</td></tr>
        <tr><td style="padding:2px 0;color:#64748B;">Email</td><td style="padding:2px 0;color:#0F172A;">${cleanEmail}</td></tr>
      </table>
    </div>
    <p style="margin:0 0 14px 0;">Mohon kesediaannya untuk mengirimkan penawaran resmi beserta estimasi ketersediaan stok dan lead time pengiriman.${catalogUrl?.trim() ? ` Referensi katalog: <a href="${escapeEmailHtml(catalogUrl.trim())}" style="color:#1B5E99;">Buka E-Katalog</a>.` : ''}</p>
    <p style="margin:0;">Hormat kami,<br/><strong>${cleanName}</strong> — ${cleanCompany}</p>
  </div>
</div>`;
}

export function buildBulkRfqCompactEmailMessage(params: BulkRfqEmailParams): string {
  const {
    refCode,
    submittedAt,
    recipientCompany,
    sender,
    items,
    customItems = [],
  } = params;
  const totalCount = items.length + customItems.length;
  const totalUnits = getTotalSelectionUnits(
    items.map((it) => ({ qty: sanitizeCatalogQty(it.qty, 1) })),
    customItems
  );
  const cleanName = (sender.name || '').trim();
  const cleanCompany = (sender.companyName || '').trim();
  const cleanWhatsapp = (sender.whatsapp || '').trim();
  const cleanEmail = (sender.email || '').trim();
  const cleanNotes = (sender.notes || '').trim();
  const dateDisplay =
    (submittedAt || '').trim() ||
    new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  const lines: string[] = [
    `Kepada Yth. Tim Sales & Procurement ${recipientCompany},`,
    '',
    `Dengan hormat, mohon penawaran harga resmi untuk kebutuhan berikut:`,
    refCode?.trim()
      ? `Ref: ${refCode.trim()} | Tanggal: ${dateDisplay} | Total: ${totalCount} Item (${totalUnits} Qty)`
      : `Tanggal: ${dateDisplay} | Total: ${totalCount} Item (${totalUnits} Qty)`,
  ];

  const maxNameLen = totalCount > 5 ? 52 : 78;

  if (items.length > 0) {
    lines.push('', 'DAFTAR PRODUK KATALOG:');
    items.forEach((item, idx) => {
      const qtyNum = sanitizeCatalogQty(item.qty, 1);
      const unitStr = (item.unitLabel || 'Unit').trim();
      const meta = totalCount > 5
        ? [item.sku || item.brand, item.variantLabel].filter(Boolean).join(' / ')
        : [item.brand, item.sku, item.variantLabel].filter(Boolean).join(' / ');
      const shortName =
        item.name.length > maxNameLen
          ? `${item.name.slice(0, maxNameLen - 3).trim()}...`
          : item.name;
      lines.push(
        `${idx + 1}. ${shortName}${meta ? ` [${meta}]` : ''} - Qty: ${qtyNum} ${unitStr}`
      );
    });
  }

  if (customItems.length > 0) {
    lines.push('', 'BARANG KHUSUS / DI LUAR KATALOG:');
    customItems.forEach((custom, idx) => {
      const qtyNum = sanitizeCatalogQty(custom.qty, 1);
      const unitStr = (custom.unitLabel || 'Unit').trim();
      const noteSuffix = custom.notes?.trim() ? ` (${custom.notes.trim()})` : '';
      lines.push(`${idx + 1}. ${custom.name}${noteSuffix} - Qty: ${qtyNum} ${unitStr}`);
    });
  }

  if (cleanNotes) {
    lines.push('', `Catatan: ${cleanNotes}`);
  }

  lines.push('', 'Hormat kami,');
  if (cleanName || cleanCompany) {
    lines.push([cleanName, cleanCompany].filter(Boolean).join(' - '));
  }
  const contacts = [cleanWhatsapp ? `WA: ${cleanWhatsapp}` : '', cleanEmail ? `Email: ${cleanEmail}` : '']
    .filter(Boolean)
    .join(' | ');
  if (contacts) {
    lines.push(contacts);
  }

  return lines.join('\n');
}

export function buildBulkRfqMailtoUrl(params: {
  toEmail?: string;
  subject: string;
  body: string;
}): string {
  const email = (params.toEmail || '').trim() || 'sales@domestiqhub.co.id';
  const normalizedBody = params.body.replace(/\r?\n/g, '\r\n');
  let encodedBody = encodeURIComponent(normalizedBody);
  const maxBodyEncodedLength = 2100;
  if (encodedBody.length > maxBodyEncodedLength) {
    const truncatedNotice = encodeURIComponent(
      '\r\n\r\n[Sebagian daftar dipersingkat untuk tautan mailto — gunakan tombol "Salin Email" di e-katalog untuk menempel tabel lengkap.]'
    );
    const sliceLen = Math.max(200, maxBodyEncodedLength - truncatedNotice.length);
    let safeSlice = encodedBody.slice(0, sliceLen);
    // Avoid cutting inside a percent-encoded sequence or mid-line
    safeSlice = safeSlice.replace(/%[0-9A-Fa-f]{0,2}$/, '');
    const lastLineBreak = safeSlice.lastIndexOf('%0D%0A');
    if (lastLineBreak > 180) {
      safeSlice = safeSlice.slice(0, lastLineBreak);
    }
    encodedBody = `${safeSlice}${truncatedNotice}`;
  }
  return `mailto:${email}?subject=${encodeURIComponent(params.subject)}&body=${encodedBody}`;
}

export function buildBulkRfqGmailComposeUrl(params: {
  toEmail?: string;
  subject: string;
  body: string;
}): string {
  const email = (params.toEmail || '').trim() || 'sales@domestiqhub.co.id';
  const normalizedBody = params.body.replace(/\r\n/g, '\n');
  let encodedBody = encodeURIComponent(normalizedBody);
  const maxBodyEncodedLength = 5000;
  if (encodedBody.length > maxBodyEncodedLength) {
    const truncatedNotice = encodeURIComponent(
      '\n\n[Sebagian daftar dipersingkat — gunakan "Salin Email" di e-katalog untuk tabel lengkap.]'
    );
    const sliceLen = Math.max(300, maxBodyEncodedLength - truncatedNotice.length);
    let safeSlice = encodedBody.slice(0, sliceLen).replace(/%[0-9A-Fa-f]{0,2}$/, '');
    const lastLineBreak = safeSlice.lastIndexOf('%0A');
    if (lastLineBreak > 300) {
      safeSlice = safeSlice.slice(0, lastLineBreak);
    }
    encodedBody = `${safeSlice}${truncatedNotice}`;
  }
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(params.subject)}&body=${encodedBody}`;
}
