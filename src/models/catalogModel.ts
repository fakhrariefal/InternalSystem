import type {
  CatalogBrand,
  CatalogCategory,
  CatalogItem,
  CatalogVariation,
  CompanySettings,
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

export function getCategoryLevel(cat: Pick<CatalogCategory, 'level'>): 1 | 2 | 3 {
  if (cat.level === 2) return 2;
  if (cat.level === 3) return 3;
  return 1;
}

export function getCategoriesByLevel(
  categories: CatalogCategory[],
  level: 1 | 2 | 3,
  parentId?: string | null,
  options: { onlyActive?: boolean } = {}
): CatalogCategory[] {
  const { onlyActive = false } = options;
  return sortCatalogCategories(categories).filter((cat) => {
    if (getCategoryLevel(cat) !== level) return false;
    if (onlyActive && !cat.active) return false;
    if (parentId !== undefined && parentId !== null && parentId !== 'ALL') {
      return (cat.parentId || '') === parentId;
    }
    return true;
  });
}

export function getCategoryPathLabels(
  categories: CatalogCategory[],
  item: Pick<
    CatalogItem,
    | 'categoryId'
    | 'categoryName'
    | 'subCategoryId'
    | 'subCategoryName'
    | 'subSubCategoryId'
    | 'subSubCategoryName'
  >
): string[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const l1 = byId.get(item.categoryId)?.name || item.categoryName || '';
  const l2 = item.subCategoryId
    ? byId.get(item.subCategoryId)?.name || item.subCategoryName || ''
    : item.subCategoryName || '';
  const l3 = item.subSubCategoryId
    ? byId.get(item.subSubCategoryId)?.name || item.subSubCategoryName || ''
    : item.subSubCategoryName || '';
  return [l1, l2, l3].map((v) => v.trim()).filter(Boolean);
}

export function getEffectiveCatalogBrands(
  brands: CatalogBrand[] = [],
  items: Pick<CatalogItem, 'brand'>[] = [],
  options: { onlyActive?: boolean } = {}
): string[] {
  const { onlyActive = true } = options;
  const seen = new Map<string, string>();
  const addBrand = (raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };

  for (const b of brands) {
    if (onlyActive && b.active === false) continue;
    addBrand(b.name);
  }
  for (const item of items) {
    addBrand(item.brand);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'id'));
}

export function getItemGalleryImages(
  item: Pick<CatalogItem, 'imageUrl' | 'galleryImages'>
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (url?: string) => {
    const clean = (url || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  if (Array.isArray(item.galleryImages)) {
    for (const img of item.galleryImages) {
      push(img);
    }
  }
  push(item.imageUrl);
  return out;
}

export function formatVariantsSummary(
  variants: CatalogVariation[] | undefined,
  maxItems: number = 4
): string {
  if (!Array.isArray(variants) || variants.length === 0) return '';
  const labels = variants
    .map((v) => `${(v.attributeType || 'Varian').trim()}: ${(v.name || '').trim()}`)
    .filter((s) => !s.endsWith(': '));
  if (labels.length === 0) return '';
  if (labels.length <= maxItems) return labels.join(' · ');
  return `${labels.slice(0, maxItems).join(' · ')} (+${labels.length - maxItems} lainnya)`;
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
  const brandLower = brand !== 'ALL' ? brand.trim().toLowerCase() : '';

  const filteredItems = sortCatalogItems(items).filter((item) => {
    if (onlyPublished && !item.published) return false;
    if (categoryId !== 'ALL' && item.categoryId !== categoryId) return false;
    if (subCategoryId !== 'ALL' && (item.subCategoryId || '') !== subCategoryId) return false;
    if (subSubCategoryId !== 'ALL' && (item.subSubCategoryId || '') !== subSubCategoryId) {
      return false;
    }
    if (brandLower && (item.brand || '').trim().toLowerCase() !== brandLower) return false;
    if (q) {
      const variantHay = Array.isArray(item.variants)
        ? item.variants.map((v) => `${v.attributeType} ${v.name} ${v.sku || ''}`).join(' ')
        : '';
      const hay = `${item.name} ${item.sku || ''} ${item.brand || ''} ${item.description} ${item.highlights || ''} ${item.categoryName} ${item.subCategoryName || ''} ${item.subSubCategoryName || ''} ${variantHay}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sortedCategories = sortCatalogCategories(categories).filter((cat) => {
    if (getCategoryLevel(cat) !== 1) return false;
    if (onlyActiveCategories && !cat.active) return false;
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

