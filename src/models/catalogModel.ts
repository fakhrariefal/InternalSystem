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
