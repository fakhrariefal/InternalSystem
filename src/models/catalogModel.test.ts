import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBulkRfqCompactEmailMessage,
  buildBulkRfqEmailHtml,
  buildBulkRfqEmailMessage,
  buildBulkRfqEmailSubject,
  buildBulkRfqGmailComposeUrl,
  buildBulkRfqMailtoUrl,
  buildBulkRfqWhatsappMessage,
  buildBulkRfqWhatsappUrl,
  buildCatalogItemPayloadFromProduct,
  buildPublicCatalogUrl,
  computeMissingLegacyL1Categories,
  countSelectedInCategory,
  extractPublicCatalogCompanyId,
  filterCatalogGroupsBySelectedIds,
  findMatchingCatalogItemForProduct,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getAvailableMasterProductsForCatalog,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  getTotalSelectionUnits,
  groupCatalogByCategories,
  isCatalogItemOutOfSyncWithProduct,
  isPublicCatalogLocation,
  normalizeWhatsappPhoneForWaMe,
  resolveUnifiedProductCategoryFields,
  sanitizeCatalogQty,
  setCatalogSelectionEntryQty,
  toggleCatalogCategorySelection,
  toggleCatalogCategorySelectionEntries,
  toggleCatalogSelectionEntry,
  toggleCatalogSelectionId,
  upsertCatalogSelectionEntry,
  validateBulkRfqForm,
  validateCatalogCategoryInput,
  validateCatalogItemInput,
  validateCustomRfqItemInput,
} from './catalogModel';
import {
  richHtmlToPlainText,
  richHtmlToStructuredLines,
  sanitizeRichHtml,
} from './richTextSanitizer';
import { formatFileSizeLabel } from '../utils/mediaUtils';
import type { CatalogCategory, CatalogItem, Product } from './types';

test('buildPublicCatalogUrl strips autostart and appends company UUID only when valid', () => {
  const cleanPreview = buildPublicCatalogUrl('http://localhost:3000/?autostart=1#dashboard', 'company');
  assert.equal(cleanPreview, 'http://localhost:3000/?catalog=1');

  const uuid = '11111111-2222-4333-8444-555555555555';
  const liveUrl = buildPublicCatalogUrl('https://erp.domestiqhub.id/?autostart=1', uuid);
  assert.equal(liveUrl, `https://erp.domestiqhub.id/?catalog=1&c=${uuid}`);
});

test('isPublicCatalogLocation and extractPublicCatalogCompanyId detect public routes cleanly', () => {
  assert.equal(isPublicCatalogLocation('?catalog=1'), true);
  assert.equal(isPublicCatalogLocation('?mode=catalog'), true);
  assert.equal(isPublicCatalogLocation('', '#/catalog'), true);
  assert.equal(isPublicCatalogLocation('?autostart=1'), false);

  const uuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  assert.equal(extractPublicCatalogCompanyId(`?catalog=1&c=${uuid}`), uuid);
  assert.equal(extractPublicCatalogCompanyId('?catalog=1&c=not-a-uuid'), undefined);
});

test('groupCatalogByCategories filters published items, searches, and orders numerically', () => {
  const categories: CatalogCategory[] = [
    {
      id: 'cat-2',
      name: 'Elektrikal',
      description: 'Panel & Kabel',
      sortOrder: 2,
      active: true,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
    {
      id: 'cat-1',
      name: 'Safety APD',
      description: 'Perlindungan Kerja',
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
    {
      id: 'cat-hidden',
      name: 'Arsip',
      description: 'Nonaktif',
      sortOrder: 3,
      active: false,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
  ];

  const items: CatalogItem[] = [
    {
      id: 'item-1',
      categoryId: 'cat-1',
      categoryName: 'Safety APD',
      name: 'Helm Proyek MSA V-Gard',
      sku: 'APD-01',
      description: 'Helm safety standar ANSI',
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
    {
      id: 'item-draft',
      categoryId: 'cat-2',
      categoryName: 'Elektrikal',
      name: 'Kabel Internal Draft',
      description: 'Belum dipublikasikan',
      isFeatured: false,
      published: false,
      sortOrder: 1,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
    {
      id: 'item-2',
      categoryId: 'cat-2',
      categoryName: 'Elektrikal',
      name: 'MCB Schneider 3 Phase',
      description: 'Proteksi panel industri',
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'u1',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
  ];

  const publicGroups = groupCatalogByCategories(categories, items, { onlyPublished: true });
  assert.equal(publicGroups.length, 2);
  assert.equal(publicGroups[0].category.id, 'cat-1');
  assert.equal(publicGroups[0].indexNumber, 1);
  assert.equal(publicGroups[1].category.id, 'cat-2');
  assert.equal(publicGroups[1].items.length, 1);
  assert.equal(publicGroups[1].items[0].id, 'item-2');

  const searched = groupCatalogByCategories(categories, items, {
    onlyPublished: true,
    searchQuery: 'schneider',
  });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].items[0].name, 'MCB Schneider 3 Phase');
});

test('validateCatalogCategoryInput & validateCatalogItemInput enforce clean constraints', () => {
  assert.ok(validateCatalogCategoryInput({ name: 'A' }));
  assert.equal(validateCatalogCategoryInput({ name: 'Alat Safety' }), null);

  assert.ok(validateCatalogItemInput({ name: 'Helm', categoryId: '', description: 'Deskripsi' }));
  assert.ok(validateCatalogItemInput({ name: 'H', categoryId: 'cat-1', description: 'Deskripsi' }));
  assert.ok(validateCatalogItemInput({ name: 'Helm Safety', categoryId: 'cat-1', description: 'OK' }));
  assert.equal(
    validateCatalogItemInput({
      name: 'Helm Safety',
      categoryId: 'cat-1',
      description: 'Helm proyek industri tahan benturan',
    }),
    null
  );
});


test('formatCatalogMetaLine omits price by default for public views and PDFs', () => {
  const sample = {
    sku: 'PPE-001',
    unitLabel: 'PCS',
    priceDisplay: 'Rp 135.000 / Pcs',
  };
  assert.equal(formatCatalogMetaLine(sample), 'PPE-001 · PCS');
  assert.equal(formatCatalogMetaLine(sample, { includePrice: false }), 'PPE-001 · PCS');
  assert.equal(
    formatCatalogMetaLine(sample, { includePrice: true }),
    'PPE-001 · PCS · Rp 135.000 / Pcs'
  );
});

test('interactive item & category selection helpers and group renumbering work deterministically', () => {
  let picked = toggleCatalogSelectionId([], 'item-2');
  assert.deepEqual(picked, ['item-2']);
  picked = toggleCatalogSelectionId(picked, 'item-1');
  assert.deepEqual(picked, ['item-2', 'item-1']);
  picked = toggleCatalogSelectionId(picked, 'item-2');
  assert.deepEqual(picked, ['item-1']);

  const catItems = [{ id: 'item-1' }, { id: 'item-3' }];
  picked = toggleCatalogCategorySelection(picked, catItems);
  assert.deepEqual(picked, ['item-1', 'item-3']);
  assert.equal(countSelectedInCategory(new Set(picked), catItems), 2);

  // Toggling again when all items in category are selected clears only those category items
  picked = toggleCatalogCategorySelection(['item-2', ...picked], catItems);
  assert.deepEqual(picked, ['item-2']);

  const cat1: CatalogCategory = {
    id: 'c1',
    name: 'Safety',
    description: 'APD Industri',
    sortOrder: 1,
    active: true,
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };
  const cat2: CatalogCategory = {
    id: 'c2',
    name: 'Elektrikal',
    description: 'Panel Listrik',
    sortOrder: 2,
    active: true,
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };
  const groups = groupCatalogByCategories(
    [cat1, cat2],
    [
      {
        id: 'i1',
        categoryId: 'c1',
        categoryName: 'Safety',
        name: 'Helm',
        description: 'Helm safety',
        isFeatured: false,
        published: true,
        sortOrder: 1,
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'i2',
        categoryId: 'c2',
        categoryName: 'Elektrikal',
        name: 'Panel',
        description: 'Panel listrik',
        isFeatured: false,
        published: true,
        sortOrder: 1,
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    { onlyPublished: true }
  );

  // Picking only item from category 2 renumbers that section to index 1
  const customGroups = filterCatalogGroupsBySelectedIds(groups, ['i2']);
  assert.equal(customGroups.length, 1);
  assert.equal(customGroups[0].indexNumber, 1);
  assert.equal(customGroups[0].category.id, 'c2');
  assert.equal(customGroups[0].items.length, 1);
});

test('hierarchy L1/L2/L3 helpers, brand merging, gallery deduplication, and variant summaries work accurately', () => {
  const cats: CatalogCategory[] = [
    {
      id: 'l1-apd',
      name: 'Safety APD',
      description: 'Alat Pelindung Diri',
      level: 1,
      parentId: null,
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'l2-head',
      name: 'Pelindung Kepala',
      description: '',
      level: 2,
      parentId: 'l1-apd',
      sortOrder: 2,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'l3-vgard',
      name: 'Helm Proyek V-Gard',
      description: '',
      level: 3,
      parentId: 'l2-head',
      sortOrder: 3,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];

  assert.equal(getCategoriesByLevel(cats, 1).length, 1);
  assert.equal(getCategoriesByLevel(cats, 2, 'l1-apd').length, 1);
  assert.equal(getCategoriesByLevel(cats, 3, 'l2-head').length, 1);
  assert.deepEqual(getCategoryPathLabels(cats, 'l1-apd', 'l2-head', 'l3-vgard'), [
    'Safety APD',
    'Pelindung Kepala',
    'Helm Proyek V-Gard',
  ]);

  const brands = getEffectiveCatalogBrands(
    [{ id: 'b1', name: 'MSA Safety', active: true }],
    [{ brand: 'Schneider Electric' }],
    [{ brand: 'msa safety' }, { brand: '3M Indonesia' }]
  );
  assert.deepEqual(
    brands.map((b) => b.name),
    ['3M Indonesia', 'MSA Safety', 'Schneider Electric']
  );

  assert.deepEqual(
    getItemGalleryImages({
      imageUrl: 'https://cdn.example/cover.webp',
      galleryImages: ['https://cdn.example/cover.webp', 'https://cdn.example/side.webp', ''],
    }),
    ['https://cdn.example/cover.webp', 'https://cdn.example/side.webp']
  );

  assert.equal(
    formatVariantsSummary([
      { id: 'v1', attributeType: 'Warna', name: 'Kuning', sku: 'H-KNG' },
      { id: 'v2', attributeType: 'Warna', name: 'Putih' },
    ]),
    'Warna: Kuning · Warna: Putih'
  );

  const items: CatalogItem[] = [
    {
      id: 'it-1',
      categoryId: 'l1-apd',
      categoryName: 'Safety APD',
      subCategoryId: 'l2-head',
      subCategoryName: 'Pelindung Kepala',
      subSubCategoryId: 'l3-vgard',
      subSubCategoryName: 'Helm Proyek V-Gard',
      brand: 'MSA Safety',
      name: 'Helm V-Gard Kuning',
      description: 'Helm safety proyek',
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];

  assert.equal(
    groupCatalogByCategories(cats, items, {
      categoryId: 'l1-apd',
      subCategoryId: 'l2-head',
      subSubCategoryId: 'l3-vgard',
      brand: 'MSA Safety',
    }).length,
    1
  );
  assert.equal(
    groupCatalogByCategories(cats, items, { brand: '3M' }).length,
    0
  );
});

test('richTextSanitizer strips scripts/handlers/styles and handles large nested HTML quickly', () => {
  const dirty = '<style>.x{color:red}</style><!-- msword --><script>alert(1)</script><p onclick="evil()"><strong>Helm</strong> Proyek</p><ul><li>Tahan Benturan</li></ul>';
  const clean = sanitizeRichHtml(dirty);
  assert.equal(clean.includes('<script>'), false);
  assert.equal(clean.includes('<style>'), false);
  assert.equal(clean.includes('.x{color:red}'), false);
  assert.equal(clean.includes('msword'), false);
  assert.equal(clean.includes('onclick'), false);
  assert.ok(clean.includes('Helm'));

  // Large multi-paragraph HTML with nested div + allowed child elements (previously triggered DOM infinite loop)
  const longHtml = Array.from({ length: 200 }, (_, i) => `<div><span>Baris ${i}</span><br></div>`).join('');
  const t0 = Date.now();
  const cleanLong = sanitizeRichHtml(longHtml);
  assert.ok(cleanLong.includes('Baris 199'));
  assert.ok(Date.now() - t0 < 500);

  assert.equal(richHtmlToPlainText('<h3>Judul</h3><p>Spesifikasi utama</p><ul><li>Poin</li></ul>'), 'Judul Spesifikasi utama Poin');
  assert.deepEqual(richHtmlToStructuredLines('<p>Ringkas</p><ul><li>Poin A</li></ul>'), [
    'Ringkas',
    '• Poin A',
  ]);

  assert.equal(formatFileSizeLabel(512), '512 B');
  assert.equal(formatFileSizeLabel(86016), '84 KB');
  assert.equal(formatFileSizeLabel(1572864), '1.5 MB');
});

test('computeMissingLegacyL1Categories and resolveUnifiedProductCategoryFields unify legacy categories cleanly', () => {
  const legacy = [
    { id: 'cat_ppe', name: 'Alat Pelindung Diri (APD)', description: 'Helm & sepatu' },
    { id: 'cat_elk', name: 'Elektrikal & Penerangan', description: 'MCB & lampu' },
    { id: 'cat_dup', name: '  alat pelindung diri (apd) ', description: 'Duplikat' },
  ];
  const existingHierarchy: CatalogCategory[] = [
    {
      id: 'ecat_elk',
      name: 'Elektrikal & Penerangan',
      description: '',
      level: 1,
      parentId: null,
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'ecat_sub',
      name: 'Pelindung Kepala',
      description: '',
      level: 2,
      parentId: 'ecat_elk',
      sortOrder: 2,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const missing = computeMissingLegacyL1Categories(legacy, existingHierarchy);
  assert.deepEqual(
    missing.map((c) => c.id),
    ['cat_ppe']
  );

  const resolved = resolveUnifiedProductCategoryFields({
    catalogCategoryId: 'ecat_elk',
    subCategoryId: 'ecat_sub',
    subSubCategoryId: null,
    catalogCategories: existingHierarchy,
    legacyCategories: legacy,
  });
  assert.equal(resolved.catalogCategoryId, 'ecat_elk');
  assert.equal(resolved.categoryName, 'Elektrikal & Penerangan');
  assert.equal(resolved.categoryId, 'cat_elk');
  assert.equal(resolved.subCategoryName, 'Pelindung Kepala');
});

test('Master-to-Catalog sync helpers map hierarchy, gallery, variants, omit prices, and detect drift', () => {
  const cats: CatalogCategory[] = [
    {
      id: 'l1-apd',
      name: 'Safety APD',
      description: '',
      level: 1,
      parentId: null,
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'l2-head',
      name: 'Pelindung Kepala',
      description: '',
      level: 2,
      parentId: 'l1-apd',
      sortOrder: 2,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const masterProduct: Product = {
    id: 'prd-1',
    sku: 'APD-001',
    name: 'Helm V-Gard Kuning',
    categoryId: '',
    categoryName: 'Safety APD',
    catalogCategoryId: 'l1-apd',
    subCategoryId: 'l2-head',
    subCategoryName: 'Pelindung Kepala',
    brand: 'MSA Safety',
    uomCode: 'PCS',
    description: 'Helm safety proyek',
    descriptionHtml: '<p><strong>Helm safety</strong> proyek</p>',
    highlights: 'SNI & ANSI',
    imageUrl: 'https://cdn.example/cover.webp',
    galleryImages: ['https://cdn.example/cover.webp', 'https://cdn.example/side.webp'],
    variants: [{ id: 'v1', attributeType: 'Warna', name: 'Kuning', sku: 'APD-001-KNG' }],
    buyPrice: 95000,
    sellPrice: 135000,
    currency: 'IDR',
    minStock: 10,
    maxStock: 100,
    warehouseStocks: { wh1: 50 },
    active: true,
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };

  const payload = buildCatalogItemPayloadFromProduct({
    product: masterProduct,
    catalogCategories: cats,
    published: true,
    isFeatured: true,
    sortOrder: 3,
  });

  assert.equal(payload.isNew, true);
  assert.equal(payload.sourceProductId, 'prd-1');
  assert.equal(payload.categoryId, 'l1-apd');
  assert.equal(payload.subCategoryId, 'l2-head');
  assert.equal(payload.brand, 'MSA Safety');
  assert.equal(payload.priceDisplay, '');
  assert.deepEqual(payload.galleryImages, [
    'https://cdn.example/cover.webp',
    'https://cdn.example/side.webp',
  ]);
  assert.equal(payload.variants.length, 1);
  assert.equal(payload.isFeatured, true);
  assert.equal(payload.published, true);

  const syncedItem: CatalogItem = {
    ...payload,
    id: 'ecit-1',
    categoryName: 'Safety APD',
    subCategoryName: 'Pelindung Kepala',
    subSubCategoryName: '',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };

  assert.equal(findMatchingCatalogItemForProduct(masterProduct, [syncedItem])?.id, 'ecit-1');
  assert.equal(isCatalogItemOutOfSyncWithProduct(syncedItem, masterProduct, cats), false);

  const editedProduct: Product = { ...masterProduct, name: 'Helm V-Gard Pro' };
  assert.equal(isCatalogItemOutOfSyncWithProduct(syncedItem, editedProduct, cats), true);

  const available = getAvailableMasterProductsForCatalog(
    [masterProduct, { ...masterProduct, id: 'prd-2', sku: 'APD-002', name: 'Rompi', active: false }],
    [syncedItem]
  );
  assert.equal(available.length, 1);
  assert.equal(available[0].linkedCatalogItem?.id, 'ecit-1');
});

test('validateBulkRfqForm, normalizeWhatsappPhoneForWaMe, and WhatsApp message builders work accurately', () => {
  const emptyErrors = validateBulkRfqForm({
    name: '',
    companyName: '',
    whatsapp: '123',
    email: 'invalid-email',
    notes: '',
  });
  assert.ok(emptyErrors.name);
  assert.ok(emptyErrors.companyName);
  assert.ok(emptyErrors.whatsapp);
  assert.ok(emptyErrors.email);

  const validErrors = validateBulkRfqForm({
    name: 'Budi Santoso',
    companyName: 'PT Konstruksi Nusantara',
    whatsapp: '0812-3456-7890',
    email: 'budi@konstruksi.co.id',
    notes: 'Butuh 50 unit',
  });
  assert.deepEqual(validErrors, {});

  assert.equal(normalizeWhatsappPhoneForWaMe('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWhatsappPhoneForWaMe('+62 21 6518 2200'), '622165182200');
  assert.equal(normalizeWhatsappPhoneForWaMe(undefined), '622165182200');

  const msg = buildBulkRfqWhatsappMessage({
    refCode: 'RFQ-20261207-101',
    recipientCompany: 'PT Domestiq Hub Indonesia',
    sender: {
      name: 'Budi Santoso',
      companyName: 'PT Konstruksi Nusantara',
      whatsapp: '0812-3456-7890',
      email: 'budi@konstruksi.co.id',
      notes: 'Kirim minggu depan',
    },
    items: [
      { name: 'Helm Safety MSA V-Gard', brand: 'MSA', sku: 'PPE-01', unitLabel: 'PCS' },
      { name: 'Sarung Tangan Safety', brand: 'ENZO' },
    ],
  });

  assert.ok(msg.includes('RFQ-20261207-101'));
  assert.ok(msg.includes('Budi Santoso'));
  assert.ok(msg.includes('PT Konstruksi Nusantara'));
  assert.ok(msg.includes('0812-3456-7890'));
  assert.ok(msg.includes('budi@konstruksi.co.id'));
  assert.ok(msg.includes('1. Helm Safety MSA V-Gard (MSA · PPE-01 · PCS)'));
  assert.ok(msg.includes('2. Sarung Tangan Safety (ENZO)'));
  assert.ok(msg.includes('Kirim minggu depan'));

  const waUrl = buildBulkRfqWhatsappUrl('+62 812-3456-7890', msg);
  assert.ok(waUrl.startsWith('https://wa.me/6281234567890?text='));
  assert.ok(waUrl.includes(encodeURIComponent('Budi Santoso')));
});

test('per-item qty selection entries, category toggle, custom item validation, and qty WhatsApp output work accurately', () => {
  assert.equal(sanitizeCatalogQty('abc'), 1);
  assert.equal(sanitizeCatalogQty(0), 1);
  assert.equal(sanitizeCatalogQty('25'), 25);

  let entries = upsertCatalogSelectionEntry([], 'item-1', {
    qty: 10,
    variantLabel: 'Warna: Kuning',
  });
  entries = toggleCatalogSelectionEntry(entries, 'item-2', { defaultQty: 5 });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].qty, 10);
  assert.equal(entries[1].qty, 5);

  entries = setCatalogSelectionEntryQty(entries, 'item-1', 40);
  assert.equal(entries[0].qty, 40);

  entries = toggleCatalogCategorySelectionEntries(entries, [
    { id: 'item-1' },
    { id: 'item-3' },
  ]);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].qty, 40);
  assert.equal(entries[2].qty, 1);

  assert.equal(
    getTotalSelectionUnits(entries, [{ qty: 12 }]),
    40 + 5 + 1 + 12
  );

  assert.ok(validateCustomRfqItemInput({ name: 'A', qty: 5 }));
  assert.ok(validateCustomRfqItemInput({ name: 'Pompa Grundfos', qty: 0 }));
  assert.equal(validateCustomRfqItemInput({ name: 'Pompa Grundfos 3HP', qty: 2 }), null);

  const qtyMsg = buildBulkRfqWhatsappMessage({
    refCode: 'RFQ-20261209-999',
    recipientCompany: 'PT Domestiq Hub Indonesia',
    sender: {
      name: 'Andi Wijaya',
      companyName: 'PT Maju Karya',
      whatsapp: '081299988877',
      email: 'andi@majukarya.co.id',
    },
    items: [
      {
        name: 'Helm V-Gard',
        brand: 'MSA Safety',
        sku: 'PPE-01',
        unitLabel: 'PCS',
        qty: 40,
        variantLabel: 'Warna: Kuning',
      },
    ],
    customItems: [
      {
        name: 'Pompa Grundfos CR 5-8',
        qty: 2,
        unitLabel: 'UNIT',
        notes: '3 Phase',
      },
    ],
  });

  assert.ok(qtyMsg.includes('untuk 2 produk berikut'));
  assert.ok(qtyMsg.includes('1. Helm V-Gard (MSA Safety · PPE-01 · Warna: Kuning) — Qty: 40 PCS'));
  assert.ok(qtyMsg.includes('*Barang Tambahan / Di Luar Katalog:*'));
  assert.ok(qtyMsg.includes('1. Pompa Grundfos CR 5-8 — Qty: 2 UNIT (3 Phase)'));
});

test('formal B2B email RFQ builders generate structured subject, plain text, HTML, and CRLF-safe mailto URLs', () => {
  const subject = buildBulkRfqEmailSubject({
    refCode: 'RFQ-20261216-404',
    senderCompany: 'PT Konstruksi Nusantara',
    senderName: 'Budi Santoso',
    totalCount: 2,
  });
  assert.equal(
    subject,
    '[RFQ-20261216-404] Permintaan Penawaran Harga (2 Item) — PT Konstruksi Nusantara'
  );

  const emailParams = {
    refCode: 'RFQ-20261216-404',
    submittedAt: '16 Des 2026',
    recipientCompany: 'PT Domestiq Hub Indonesia',
    catalogUrl: 'https://erp.domestiqhub.id/?catalog=1',
    sender: {
      name: 'Budi Santoso',
      companyName: 'PT Konstruksi Nusantara',
      whatsapp: '0812-3456-7890',
      email: 'budi@konstruksi.co.id',
      notes: 'Mohon lampirkan TOP 30 hari & ongkir Cikarang.',
    },
    items: [
      {
        name: 'Helm Proyek Safety MSA V-Gard',
        brand: 'MSA Safety',
        sku: 'PPE-HLM-001',
        unitLabel: 'PCS',
        qty: 40,
        variantLabel: 'Warna: Kuning Proyek',
      },
    ],
    customItems: [
      {
        name: 'Pompa Grundfos CR 5-8',
        qty: 2,
        unitLabel: 'UNIT',
        notes: '3 Phase 380V',
      },
    ],
  };

  const plainBody = buildBulkRfqEmailMessage(emailParams);
  assert.ok(plainBody.includes('Kepada Yth.'));
  assert.ok(plainBody.includes('Tim Sales & Procurement — PT Domestiq Hub Indonesia'));
  assert.ok(plainBody.includes('No. Referensi  : RFQ-20261216-404'));
  assert.ok(plainBody.includes('I. DAFTAR PRODUK KATALOG'));
  assert.ok(plainBody.includes('Brand / SKU : MSA Safety · PPE-HLM-001'));
  assert.ok(plainBody.includes('Varian      : Warna: Kuning Proyek'));
  assert.ok(plainBody.includes('Kebutuhan   : 40 PCS'));
  assert.ok(plainBody.includes('II. BARANG KHUSUS / DI LUAR KATALOG'));
  assert.ok(plainBody.includes('1. Pompa Grundfos CR 5-8'));
  assert.ok(plainBody.includes('IDENTITAS PEMOHON'));
  assert.ok(plainBody.includes('Hormat kami,'));
  assert.equal(plainBody.includes('*Daftar Produk'), false);

  const htmlBody = buildBulkRfqEmailHtml({
    ...emailParams,
    sender: { ...emailParams.sender, name: 'Budi <Admin> & Tim' },
  });
  assert.ok(htmlBody.includes('<table'));
  assert.ok(htmlBody.includes('Permintaan Penawaran Harga (RFQ)'));
  assert.ok(htmlBody.includes('Budi &lt;Admin&gt; &amp; Tim'));
  assert.equal(htmlBody.includes('<Admin>'), false);

  const mailtoUrl = buildBulkRfqMailtoUrl({
    toEmail: 'sales@domestiqhub.co.id',
    subject,
    body: plainBody,
  });
  assert.ok(mailtoUrl.startsWith('mailto:sales@domestiqhub.co.id?subject='));
  assert.ok(mailtoUrl.includes('%0D%0A'));

  const hugeItems = Array.from({ length: 40 }, (_, i) => ({
    name: `Produk Industri Panjang Nomor ${i + 1} Spesifikasi Tinggi`,
    brand: 'Schneider',
    sku: `SKU-${i + 1}`,
    unitLabel: 'PCS',
    qty: 10,
  }));
  const hugeBody = buildBulkRfqEmailMessage({ ...emailParams, items: hugeItems });
  const cappedMailto = buildBulkRfqMailtoUrl({
    toEmail: 'sales@domestiqhub.co.id',
    subject,
    body: hugeBody,
  });
  assert.ok(cappedMailto.length < 2400);
  assert.ok(cappedMailto.includes(encodeURIComponent('Salin Email')));

  const nineItems = Array.from({ length: 9 }, (_, i) => ({
    name: `Produk Proyek ${i + 1}`,
    brand: 'ENZO',
    sku: `PRD-00${i + 1}`,
    unitLabel: 'PCS',
    qty: 1,
  }));
  const compactNineBody = buildBulkRfqCompactEmailMessage({ ...emailParams, items: nineItems });
  assert.ok(compactNineBody.includes('9. Produk Proyek 9 [PRD-009] - Qty: 1 PCS'));
  const nineMailto = buildBulkRfqMailtoUrl({
    toEmail: 'sales@domestiqhub.co.id',
    subject,
    body: compactNineBody,
  });
  assert.ok(nineMailto.includes(encodeURIComponent('9. Produk Proyek 9')));

  const gmailUrl = buildBulkRfqGmailComposeUrl({
    toEmail: 'sales@domestiqhub.co.id',
    subject,
    body: plainBody,
  });
  assert.ok(gmailUrl.startsWith('https://mail.google.com/mail/?view=cm&fs=1&to='));
  assert.ok(gmailUrl.includes('%0A'));
});
