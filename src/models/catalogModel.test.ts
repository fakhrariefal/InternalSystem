import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCatalogUrl,
  extractPublicCatalogCompanyId,
  groupCatalogByCategories,
  isPublicCatalogLocation,
  validateCatalogCategoryInput,
  validateCatalogItemInput,
} from './catalogModel';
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
