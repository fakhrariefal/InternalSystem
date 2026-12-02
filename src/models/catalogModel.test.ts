import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCatalogUrl,
  countSelectedInCategory,
  extractPublicCatalogCompanyId,
  filterCatalogGroupsBySelectedIds,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  isPublicCatalogLocation,
  toggleCatalogCategorySelection,
  toggleCatalogSelectionId,
  validateCatalogCategoryInput,
  validateCatalogItemInput,
} from './catalogModel';
import {
  plainTextToRichHtml,
  richHtmlToPlainText,
  richHtmlToStructuredLines,
  sanitizeRichHtml,
} from './richTextSanitizer';
import type { CatalogCategory, CatalogItem } from './types';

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

test('multi-level Level 1/2/3 categories, brand filtering, gallery & variants work accurately', () => {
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
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'l2-hand',
      name: 'Pelindung Tangan',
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
      name: 'Helm ANSI Type I',
      description: '',
      level: 3,
      parentId: 'l2-head',
      sortOrder: 1,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];

  assert.equal(getCategoriesByLevel(cats, 1).length, 1);
  assert.equal(getCategoriesByLevel(cats, 2, 'l1-apd').length, 2);
  assert.equal(getCategoriesByLevel(cats, 3, 'l2-head').length, 1);

  const items: CatalogItem[] = [
    {
      id: 'it-1',
      categoryId: 'l1-apd',
      categoryName: 'Safety APD',
      subCategoryId: 'l2-head',
      subCategoryName: 'Pelindung Kepala',
      subSubCategoryId: 'l3-vgard',
      subSubCategoryName: 'Helm ANSI Type I',
      brand: 'MSA Safety',
      name: 'Helm Proyek V-Gard',
      description: 'Helm industri ABS',
      imageUrl: 'https://example.com/1.webp',
      galleryImages: ['https://example.com/1.webp', 'https://example.com/2.webp', 'https://example.com/1.webp'],
      variants: [
        { id: 'v1', attributeType: 'Warna', name: 'Kuning' },
        { id: 'v2', attributeType: 'Warna', name: 'Putih' },
      ],
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'it-2',
      categoryId: 'l1-apd',
      categoryName: 'Safety APD',
      subCategoryId: 'l2-hand',
      subCategoryName: 'Pelindung Tangan',
      brand: '3M Indonesia',
      name: 'Sarung Tangan Nitril',
      description: 'Sarung tangan kimia',
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];

  assert.deepEqual(getCategoryPathLabels(cats, items[0]), [
    'Safety APD',
    'Pelindung Kepala',
    'Helm ANSI Type I',
  ]);
  assert.deepEqual(getItemGalleryImages(items[0]), [
    'https://example.com/1.webp',
    'https://example.com/2.webp',
  ]);
  assert.equal(formatVariantsSummary(items[0].variants), 'Warna: Kuning · Warna: Putih');

  const brands = getEffectiveCatalogBrands([{ id: 'b1', name: 'Schneider Electric', active: true }], items);
  assert.deepEqual(brands, ['3M Indonesia', 'MSA Safety', 'Schneider Electric']);

  const subFiltered = groupCatalogByCategories(cats, items, {
    onlyPublished: true,
    categoryId: 'l1-apd',
    subCategoryId: 'l2-hand',
  });
  assert.equal(subFiltered.length, 1);
  assert.equal(subFiltered[0].items.length, 1);
  assert.equal(subFiltered[0].items[0].id, 'it-2');

  const brandFiltered = groupCatalogByCategories(cats, items, {
    onlyPublished: true,
    brand: 'MSA Safety',
  });
  assert.equal(brandFiltered.length, 1);
  assert.equal(brandFiltered[0].items[0].id, 'it-1');
});

test('richTextSanitizer strips XSS vectors and converts formatted HTML safely', () => {
  const dirty =
    '<h3>Keunggulan</h3><script>alert(1)</script><p onclick="evil()"><strong>Kuat</strong> &amp; <span style="color:#b45309;background-image:url(javascript:alert(1))">Tahan Lama</span></p><ul><li>SNI</li><li>Garansi 1 Tahun</li></ul><iframe src="https://evil.test"></iframe>';
  const safe = sanitizeRichHtml(dirty);
  assert.equal(safe.includes('<script'), false);
  assert.equal(safe.includes('<iframe'), false);
  assert.equal(safe.includes('onclick'), false);
  assert.equal(safe.includes('javascript:'), false);
  assert.ok(safe.includes('<h3>Keunggulan</h3>'));
  assert.ok(safe.includes('<strong>Kuat</strong>'));
  assert.ok(safe.includes('<span style="color:#b45309">Tahan Lama</span>'));
  assert.ok(safe.includes('<ul><li>SNI</li><li>Garansi 1 Tahun</li></ul>'));

  const plain = richHtmlToPlainText(safe);
  assert.ok(plain.includes('Keunggulan'));
  assert.ok(plain.includes('• SNI'));

  const lines = richHtmlToStructuredLines(safe);
  assert.equal(lines[0].kind, 'heading');
  assert.equal(lines[0].text, 'Keunggulan');
  assert.equal(lines.some((l) => l.kind === 'bullet' && l.text === 'SNI'), true);

  const fromPlain = plainTextToRichHtml('Paragraf satu\n- Butir satu\n- Butir dua');
  assert.equal(fromPlain, '<p>Paragraf satu</p><ul><li>Butir satu</li><li>Butir dua</li></ul>');
});

