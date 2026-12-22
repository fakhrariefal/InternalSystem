import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TABLE_ALLOWED_COLUMNS,
  serializePayload,
  type ErpTableName,
} from './supabaseService';

function parseSchemaTables(sql: string): Record<string, string[]> {
  const normalizedSql = sql.replace(/\r\n/g, '\n');
  const tables: Record<string, string[]> = {};
  const tableRegex = /CREATE TABLE IF NOT EXISTS public\.([a-z0-9_]+)\s*\(([\s\S]*?)\n\);/gi;
  let match: RegExpExecArray | null;

  while ((match = tableRegex.exec(normalizedSql)) !== null) {
    const tableName = match[1];
    const body = match[2];
    const cols: string[] = [];

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('--')) continue;
      if (/^(UNIQUE|PRIMARY|CHECK|CONSTRAINT|FOREIGN)\b/i.test(line)) continue;
      const colMatch = line.match(/^([a-z_][a-z0-9_]*)\s+/i);
      if (colMatch) {
        cols.push(colMatch[1]);
      }
    }
    tables[tableName] = cols;
  }

  return tables;
}

test('TABLE_ALLOWED_COLUMNS matches all 28 ERP tables and every SQL column in supabase/schema.sql', () => {
  const schemaPath = path.resolve(process.cwd(), 'supabase/schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const parsedTables = parseSchemaTables(sql);

  const erpTables = Object.keys(TABLE_ALLOWED_COLUMNS) as ErpTableName[];
  assert.equal(erpTables.length, 28, 'Expected 28 tables in TABLE_ALLOWED_COLUMNS');

  for (const table of erpTables) {
    const sqlCols = parsedTables[table];
    assert.ok(sqlCols && sqlCols.length > 0, `Table public.${table} missing from schema.sql`);

    const allowed = TABLE_ALLOWED_COLUMNS[table];
    for (const col of sqlCols) {
      assert.ok(
        allowed.has(col),
        `SQL column public.${table}.${col} missing from TABLE_ALLOWED_COLUMNS.${table}`
      );
    }
    for (const col of allowed) {
      assert.ok(
        sqlCols.includes(col),
        `Allowed column ${table}.${col} does not exist in supabase/schema.sql`
      );
    }
  }
});

test('serializePayload maps purchase_order_logs camelCase fields and strips unknown UI fields', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';
  const poId = '22222222-2222-4222-8222-222222222222';
  const logId = '33333333-3333-4333-8333-333333333333';

  const row = serializePayload(
    'purchase_order_logs',
    {
      id: logId,
      purchaseOrderId: poId,
      action: 'PO Dibuat (Draft)',
      actorId: 'not-a-uuid',
      actorName: 'Budi Purchasing',
      note: 'Catatan awal',
      timestamp: '2026-11-30T08:00:00.000Z',
      temporaryUiFlag: true,
    },
    companyId
  );

  assert.equal(row.id, logId);
  assert.equal(row.company_id, companyId);
  assert.equal(row.purchase_order_id, poId);
  assert.equal(row.action, 'PO Dibuat (Draft)');
  assert.equal(row.actor_id, null);
  assert.equal(row.actor_name, 'Budi Purchasing');
  assert.equal(row.note, 'Catatan awal');
  assert.equal(row.timestamp, '2026-11-30T08:00:00.000Z');
  assert.equal('actorName' in row, false);
  assert.equal('temporaryUiFlag' in row, false);
});

test('serializePayload preserves invoice_payments payment_method and reference_no', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';
  const invoiceId = '44444444-4444-4444-8444-444444444444';

  const row = serializePayload(
    'invoice_payments',
    {
      id: '55555555-5555-4555-8555-555555555555',
      invoiceId,
      amount: 1500000,
      currency: 'IDR',
      exchangeRate: 16250,
      paymentMethod: 'Transfer BCA',
      referenceNo: 'TRF-2026-009',
      notes: 'Pelunasan PO',
      recordedBy: '',
      recordedByName: 'Siti Finance',
      paidAt: '2026-11-30T09:00:00.000Z',
    },
    companyId
  );

  assert.equal(row.invoice_id, invoiceId);
  assert.equal(row.payment_method, 'Transfer BCA');
  assert.equal(row.reference_no, 'TRF-2026-009');
  assert.equal(row.recorded_by, null);
  assert.equal(row.recorded_by_name, 'Siti Finance');
  assert.equal(row.paid_at, '2026-11-30T09:00:00.000Z');
});

test('serializePayload handles virtual collections, profile uid mapping, and text audit targetId', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';

  const poRow = serializePayload(
    'purchase_orders',
    {
      poNumber: 'PO-2026-0099',
      supplierId: '',
      warehouseId: '66666666-6666-4666-8666-666666666666',
      approvalTierRequired: 'Manager',
      directorApprovedBy: '',
      logs: [{ id: 'log1' }],
    },
    companyId
  );
  assert.equal('logs' in poRow, false);
  assert.equal(poRow.po_number, 'PO-2026-0099');
  assert.equal(poRow.supplier_id, null);
  assert.equal(poRow.director_approved_by, null);
  assert.equal(poRow.approval_tier_required, 'Manager');

  const invRow = serializePayload(
    'invoices',
    {
      invoiceNumber: 'INV-AP-2026-001',
      ledgerType: 'AP',
      referenceOrderId: '',
      payments: [{ id: 'pay1' }],
    },
    companyId
  );
  assert.equal('payments' in invRow, false);
  assert.equal(invRow.ledger_type, 'AP');
  assert.equal(invRow.reference_order_id, null);

  const profileRow = serializePayload(
    'profiles',
    {
      uid: '77777777-7777-4777-8777-777777777777',
      authUserId: '',
      displayName: 'Andi',
      photoURL: 'https://example.com/a.png',
    },
    companyId
  );
  assert.equal(profileRow.id, '77777777-7777-4777-8777-777777777777');
  assert.equal(profileRow.auth_user_id, null);
  assert.equal(profileRow.photo_url, 'https://example.com/a.png');

  const auditRow = serializePayload(
    'audit_logs',
    {
      module: 'Accounting',
      action: 'Audit & Sync',
      targetId: 'sync_erp_all',
      targetLabel: 'Sync',
      actorId: '77777777-7777-4777-8777-777777777777',
      actorEmail: 'finance@domestiq.id',
      actorRole: 'Finance',
      details: 'OK',
    },
    companyId
  );
  assert.equal(auditRow.target_id, 'sync_erp_all');
});

test('atomic ERP RPC SQL expectations align with serialized column names', () => {
  const rpcPath = path.resolve(process.cwd(), 'supabase/migrations/20261129000001_atomic_erp_rpcs.sql');
  const rpcSql = fs.readFileSync(rpcPath, 'utf8');

  for (const key of ['entry_number', 'entry_date', 'total_debit_idr', 'total_credit_idr']) {
    assert.ok(rpcSql.includes(`'${key}'`), `RPC SQL missing journal key ${key}`);
  }
  for (const key of ['payment_method', 'reference_no', 'recorded_by', 'recorded_by_name', 'paid_at']) {
    assert.ok(rpcSql.includes(`'${key}'`), `RPC SQL missing payment key ${key}`);
  }
  for (const key of [
    'movement_number',
    'product_sku',
    'product_name',
    'warehouse_id',
    'target_warehouse_id',
    'quantity_delta',
    'before_qty',
    'after_qty',
    'unit_cost',
  ]) {
    assert.ok(rpcSql.includes(`'${key}'`), `RPC SQL missing stock movement key ${key}`);
  }
});

test('serializePayload maps catalog_categories and catalog_items fields accurately', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';
  const catId = '22222222-2222-4222-8222-222222222222';
  const itemId = '33333333-3333-4333-8333-333333333333';

  const catRow = serializePayload(
    'catalog_categories',
    {
      id: catId,
      name: 'Safety & APD',
      description: 'Perlengkapan K3 proyek',
      sortOrder: 2,
      active: true,
      createdBy: 'usr_superadmin_01',
    },
    companyId
  );
  assert.equal(catRow.id, catId);
  assert.equal(catRow.company_id, companyId);
  assert.equal(catRow.sort_order, 2);
  assert.equal(catRow.created_by, null);

  const itemRow = serializePayload(
    'catalog_items',
    {
      id: itemId,
      categoryId: catId,
      categoryName: 'Safety & APD',
      name: 'Helm Proyek MSA',
      sku: 'APD-001',
      description: 'Helm safety industri',
      highlights: 'SNI & ANSI',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 135.000 / Pcs',
      imageUrl: 'data:image/png;base64,AAA',
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: '77777777-7777-4777-8777-777777777777',
    },
    companyId
  );
  assert.equal(itemRow.id, itemId);
  assert.equal(itemRow.category_id, catId);
  assert.equal(itemRow.category_name, 'Safety & APD');
  assert.equal(itemRow.unit_label, 'PCS');
  assert.equal(itemRow.price_display, 'Rp 135.000 / Pcs');
  assert.equal(itemRow.image_url, 'data:image/png;base64,AAA');
  assert.equal(itemRow.is_featured, true);
  assert.equal(itemRow.published, true);
  assert.equal(itemRow.sort_order, 1);
  assert.equal(itemRow.created_by, '77777777-7777-4777-8777-777777777777');
});

test('serializePayload maps Master Product and E-Catalog hierarchy, brand, rich HTML, gallery, and variants fields accurately', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';
  const l1Id = '22222222-2222-4222-8222-222222222222';
  const l2Id = '33333333-3333-4333-8333-333333333333';
  const l3Id = '44444444-4444-4444-8444-444444444444';

  const catL2 = serializePayload(
    'catalog_categories',
    {
      id: l2Id,
      name: 'Pelindung Kepala',
      parentId: l1Id,
      level: 2,
      sortOrder: 2,
      active: true,
    },
    companyId
  );
  assert.equal(catL2.parent_id, l1Id);
  assert.equal(catL2.level, 2);

  const prdRow = serializePayload(
    'products',
    {
      sku: 'APD-100',
      name: 'Helm Proyek V-Gard',
      catalogCategoryId: l1Id,
      subCategoryId: l2Id,
      subCategoryName: 'Pelindung Kepala',
      subSubCategoryId: l3Id,
      subSubCategoryName: 'Helm MSA',
      brand: 'MSA Safety',
      descriptionHtml: '<p>Tahan benturan SNI</p>',
      highlights: 'ANSI Z89.1',
      galleryImages: ['https://example.com/1.webp'],
      variants: [{ id: 'v1', attributeType: 'Warna', name: 'Kuning' }],
    },
    companyId
  );
  assert.equal(prdRow.catalog_category_id, l1Id);
  assert.equal(prdRow.sub_category_id, l2Id);
  assert.equal(prdRow.sub_sub_category_id, l3Id);
  assert.equal(prdRow.brand, 'MSA Safety');
  assert.equal(prdRow.description_html, '<p>Tahan benturan SNI</p>');
  assert.deepEqual(prdRow.gallery_images, ['https://example.com/1.webp']);
  assert.equal(Array.isArray(prdRow.variants), true);

  const compRow = serializePayload(
    'companies',
    {
      catalogBrands: [{ id: 'b1', name: 'MSA Safety', active: true }],
    },
    companyId
  );
  assert.equal(Array.isArray(compRow.catalog_brands), true);
});

test('serializePayload maps crm_leads and crm_activities fields accurately', () => {
  const companyId = '11111111-1111-4111-8111-111111111111';
  const leadId = '22222222-2222-4222-8222-222222222222';

  const leadRow = serializePayload(
    'crm_leads',
    {
      id: leadId,
      leadCode: 'CRM-2026-0099',
      companyName: 'PT Prospek Jaya',
      contactName: 'Fajar',
      source: 'CATALOG_RFQ',
      stage: 'NEW',
      estimatedValueIdr: 55000000,
      probabilityPercent: 15,
      nextFollowUpDate: '2026-12-22',
      ownerId: '',
      ownerName: 'Rina',
      customerId: '',
      externalRefCode: 'RFQ-20261220-001',
      items: [{ id: 'i1', name: 'Helm Safety', qty: 10 }],
    },
    companyId
  );
  assert.equal(leadRow.company_id, companyId);
  assert.equal(leadRow.lead_code, 'CRM-2026-0099');
  assert.equal(leadRow.company_name, 'PT Prospek Jaya');
  assert.equal(leadRow.contact_name, 'Fajar');
  assert.equal(leadRow.estimated_value_idr, 55000000);
  assert.equal(leadRow.owner_id, null);
  assert.equal(leadRow.customer_id, null);
  assert.equal(leadRow.external_ref_code, 'RFQ-20261220-001');

  // Test fallback when contactName is missing, empty string, or dash
  const fallbackLeadRow = serializePayload(
    'crm_leads',
    {
      id: leadId,
      leadCode: 'CRM-2026-0100',
      companyName: 'PT Kopkar Indonesia Epson Industry',
      contactName: '-',
      source: 'WHATSAPP',
      stage: 'QUALIFIED',
    },
    companyId
  );
  assert.equal(fallbackLeadRow.contact_name, 'PIC Purchasing');
  assert.equal(fallbackLeadRow.company_name, 'PT Kopkar Indonesia Epson Industry');

  // Partial updates must NEVER inject default company_name or contact_name
  const partialLeadUpdate = serializePayload(
    'crm_leads',
    {
      stage: 'NEGOTIATION',
      probabilityPercent: 80,
      updatedAt: '2026-12-22T05:00:00.000Z',
    },
    companyId
  );
  assert.equal('company_name' in partialLeadUpdate, false);
  assert.equal('contact_name' in partialLeadUpdate, false);
  assert.equal(partialLeadUpdate.stage, 'NEGOTIATION');

  // Empty string on products.primarySupplierId must serialize as null (UUID column)
  const productRow = serializePayload(
    'products',
    {
      id: '44444444-4444-4444-8444-444444444444',
      sku: 'SKU-TEST',
      name: 'Test Item',
      uomCode: 'PCS',
      primarySupplierId: '',
    },
    companyId
  );
  assert.equal(productRow.primary_supplier_id, null);

  const actRow = serializePayload(
    'crm_activities',
    {
      id: '33333333-3333-4333-8333-333333333333',
      leadId,
      customerId: '',
      activityType: 'WHATSAPP',
      summary: 'Kirim katalog PDF',
      followUpDate: '2026-12-23',
      completed: false,
    },
    companyId
  );
  assert.equal(actRow.lead_id, leadId);
  assert.equal(actRow.customer_id, null);
  assert.equal(actRow.activity_type, 'WHATSAPP');
  assert.equal(actRow.follow_up_date, '2026-12-23');
});


