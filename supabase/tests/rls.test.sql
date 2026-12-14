-- ============================================================================
-- DOMESTIQ HUB SYSTEM — pgTAP RLS & SECURITY HARDENING TEST SUITE
-- File: supabase/tests/rls.test.sql
-- Jalankan via: supabase test db
--
-- Menguji 12 skenario "Dirty Dozen" keamanan Supabase RLS, RBAC, Immutability,
-- Email Confirmation Guard, Katalog Publik, dan Isolasi Multi-Tenant.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(25);

-- ----------------------------------------------------------------------------
-- FIXTURE SETUP (DALAM TRANSAKSI ROLLBACK)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_comp_a UUID := '11111111-1111-1111-1111-111111111101';
  v_comp_b UUID := '22222222-2222-2222-2222-222222222202';

  v_uid_dir_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
  v_uid_mgr_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2';
  v_uid_pur_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
  v_uid_wh_a       UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4';
  v_uid_sls_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5';
  v_uid_fin_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa6';
  v_uid_view_a     UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7';
  v_uid_inv_a      UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8';
  v_uid_unconf_a   UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa9';
  v_uid_dir_b      UUID := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';

  v_prof_dir_a     UUID := '10000000-0000-0000-0000-000000000001';
  v_prof_mgr_a     UUID := '10000000-0000-0000-0000-000000000002';
  v_prof_pur_a     UUID := '10000000-0000-0000-0000-000000000003';
  v_prof_wh_a      UUID := '10000000-0000-0000-0000-000000000004';
  v_prof_sls_a     UUID := '10000000-0000-0000-0000-000000000005';
  v_prof_fin_a     UUID := '10000000-0000-0000-0000-000000000006';
  v_prof_view_a    UUID := '10000000-0000-0000-0000-000000000007';
  v_prof_inv_a     UUID := '10000000-0000-0000-0000-000000000008';
  v_prof_invite_a  UUID := '10000000-0000-0000-0000-000000000009';
  v_prof_dir_b     UUID := '20000000-0000-0000-0000-000000000001';

  v_wh_a           UUID := '30000000-0000-0000-0000-000000000001';
  v_prod_a         UUID := '40000000-0000-0000-0000-000000000001';
  v_po_draft_a     UUID := '50000000-0000-0000-0000-000000000001';
  v_po_closed_a    UUID := '50000000-0000-0000-0000-000000000002';
  v_po_log_a       UUID := '51000000-0000-0000-0000-000000000001';
  v_inv_a          UUID := '60000000-0000-0000-0000-000000000001';
  v_pay_a          UUID := '61000000-0000-0000-0000-000000000001';
  v_mov_a          UUID := '70000000-0000-0000-0000-000000000001';
  v_audit_a        UUID := '80000000-0000-0000-0000-000000000001';
  v_cat_a          UUID := '90000000-0000-0000-0000-000000000001';
  v_cat_item_a     UUID := '91000000-0000-0000-0000-000000000001';
BEGIN
  INSERT INTO public.companies (id, company_name, initial_seed_completed)
  VALUES
    (v_comp_a, 'PT Domestiq Alpha Test', TRUE),
    (v_comp_b, 'PT Kompetitor Beta Test', TRUE);

  -- Pre-create profile & company_member invites (auth_user_id NULL dulu)
  INSERT INTO public.profiles (id, auth_user_id, company_id, email, display_name, role, department, active)
  VALUES
    (v_prof_dir_a,    NULL, v_comp_a, 'direktur@alpha.test',   'Direktur Alpha', 'Direktur',       'Direksi',   TRUE),
    (v_prof_mgr_a,    NULL, v_comp_a, 'manager@alpha.test',    'Manager Alpha',  'Manager',        'Operasional', TRUE),
    (v_prof_pur_a,    NULL, v_comp_a, 'purchasing@alpha.test', 'Staff Pur',      'Purchasing',     'Pengadaan', TRUE),
    (v_prof_wh_a,     NULL, v_comp_a, 'warehouse@alpha.test',  'Staff Gudang',   'Warehouse',      'Gudang',    TRUE),
    (v_prof_sls_a,    NULL, v_comp_a, 'sales@alpha.test',      'Staff Sales',    'Sales',          'Penjualan', TRUE),
    (v_prof_fin_a,    NULL, v_comp_a, 'finance@alpha.test',    'Staff Finance',  'Finance',        'Keuangan',  TRUE),
    (v_prof_view_a,   NULL, v_comp_a, 'viewer@alpha.test',     'Staff Viewer',   'Viewer',         'Umum',      TRUE),
    (v_prof_inv_a,    NULL, v_comp_a, 'investor@alpha.test',   'Angel Investor', 'Angel Investor', 'Eksekutif', TRUE),
    (v_prof_invite_a, NULL, v_comp_a, 'invited.fin@alpha.test','Invited Fin',    'Finance',        'Keuangan',  TRUE),
    (v_prof_dir_b,    NULL, v_comp_b, 'direktur@beta.test',    'Direktur Beta',  'Direktur',       'Direksi',   TRUE);

  -- Insert confirmed auth.users (trigger on_auth_user_created mengklaim invite sesuai email)
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    (v_uid_dir_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'direktur@alpha.test',   'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_mgr_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'manager@alpha.test',    'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_pur_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'purchasing@alpha.test', 'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_wh_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'warehouse@alpha.test',  'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_sls_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sales@alpha.test',      'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_fin_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finance@alpha.test',    'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_view_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'viewer@alpha.test',     'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_inv_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'investor@alpha.test',   'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    (v_uid_dir_b,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'direktur@beta.test',    'x', NOW(), '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
    -- User dengan email belum terkonfirmasi (email_confirmed_at IS NULL) yang memakai email undangan Finance!
    (v_uid_unconf_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invited.fin@alpha.test', 'x', NULL, '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

  INSERT INTO public.warehouses (id, company_id, code, name)
  VALUES (v_wh_a, v_comp_a, 'WH-JKT', 'Gudang Jakarta');

  INSERT INTO public.products (id, company_id, sku, name, uom_code, warehouse_stocks)
  VALUES (v_prod_a, v_comp_a, 'SKU-TEST-01', 'Helm Safety Proyek', 'PCS', jsonb_build_object(v_wh_a::text, 100));

  INSERT INTO public.purchase_orders (id, company_id, po_number, warehouse_id, warehouse_name, status, approval_status, total_amount, created_by)
  VALUES
    (v_po_draft_a,  v_comp_a, 'PO-TEST-001', v_wh_a, 'Gudang Jakarta', 'Submitted', 'Pending Approval', 5000000, v_prof_pur_a),
    (v_po_closed_a, v_comp_a, 'PO-TEST-002', v_wh_a, 'Gudang Jakarta', 'Closed',    'Approved',         9000000, v_prof_pur_a);

  INSERT INTO public.purchase_order_logs (id, company_id, purchase_order_id, action, actor_id, actor_name, note)
  VALUES (v_po_log_a, v_comp_a, v_po_draft_a, 'SUBMITTED', v_prof_pur_a, 'Staff Pur', 'Log awal PO');

  INSERT INTO public.invoices (id, company_id, invoice_number, ledger_type, total_amount, paid_amount, balance_due, status, due_date, created_by)
  VALUES (v_inv_a, v_comp_a, 'INV-TEST-001', 'AR', 1000000, 200000, 800000, 'PARTIAL', '2026-12-31', v_prof_fin_a);

  INSERT INTO public.invoice_payments (id, company_id, invoice_id, amount, payment_method, recorded_by, recorded_by_name)
  VALUES (v_pay_a, v_comp_a, v_inv_a, 200000, 'Transfer Bank', v_prof_fin_a, 'Staff Finance');

  INSERT INTO public.stock_movements (id, company_id, movement_number, type, product_id, product_sku, product_name, warehouse_id, warehouse_name, quantity_delta, before_qty, after_qty, created_by)
  VALUES (v_mov_a, v_comp_a, 'MOV-TEST-001', 'STOCK_OPNAME', v_prod_a, 'SKU-TEST-01', 'Helm Safety Proyek', v_wh_a, 'Gudang Jakarta', 100, 0, 100, v_prof_wh_a);

  INSERT INTO public.audit_logs (id, company_id, module, action, target_id, target_label, actor_id, actor_email, actor_role, details, table_name, record_id, changed_fields)
  VALUES (v_audit_a, v_comp_a, 'Accounting', 'UPDATE invoices', v_inv_a::text, 'INV-TEST-001', v_prof_fin_a, 'finance@alpha.test', 'Finance', 'Field audit test', 'invoices', v_inv_a::text, '{"total_amount": {"old_value": 500000, "new_value": 1000000}}'::jsonb);

  INSERT INTO public.catalog_categories (id, company_id, name, description, sort_order, active, created_by)
  VALUES (v_cat_a, v_comp_a, 'Alat Keselamatan', 'Kategori APD', 1, TRUE, v_prof_dir_a);

  INSERT INTO public.catalog_items (id, company_id, category_id, category_name, name, sku, unit_label, price_display, published, source_product_id, created_by)
  VALUES (v_cat_item_a, v_comp_a, v_cat_a, 'Alat Keselamatan', 'Helm Safety Proyek', 'SKU-TEST-01', 'PCS', 'Hubungi Sales', TRUE, v_prod_a, v_prof_dir_a);
END $$;

-- Helper lokal untuk switching JWT & role di dalam transaksi pgTAP
CREATE OR REPLACE FUNCTION pg_temp.act_as(p_uid UUID, p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_uid::text, 'email', p_email, 'role', 'authenticated')::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.act_as_anon()
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}'::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
END;
$$;

-- ============================================================================
-- SCENARIO 1: Self-Role Escalation (Viewer mencoba menjadi Direktur)
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7'::uuid, 'viewer@alpha.test');

SELECT throws_ok(
  $$UPDATE public.profiles SET role = 'Direktur' WHERE auth_user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7'::uuid$$,
  '42501',
  NULL,
  'S1a: Viewer tidak boleh menaikkan role sendiri di tabel profiles'
);

SELECT throws_ok(
  $$INSERT INTO public.company_members (company_id, user_id, email, display_name, role)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa7'::uuid, 'viewer-hack@alpha.test', 'Hacker', 'Direktur')$$,
  '42501',
  NULL,
  'S1b: Viewer tidak boleh menyisipkan row Direktur di company_members'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 2: Unconfirmed Email Invite Hijack (email_confirmed_at IS NULL)
-- ============================================================================
SELECT is(
  public.provision_user_membership('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa9'::uuid, 'invited.fin@alpha.test', '{}'::jsonb),
  NULL::uuid,
  'S2a: provision_user_membership menolak klaim undangan ketika email_confirmed_at IS NULL'
);

SELECT is(
  (SELECT user_id FROM public.company_members WHERE email = 'invited.fin@alpha.test' LIMIT 1),
  NULL::uuid,
  'S2b: Undangan company_members tetap belum terikat ke user_id unconfirmed'
);

SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa9'::uuid, 'invited.fin@alpha.test');

SELECT throws_ok(
  $$SELECT public.bootstrap_current_user()$$,
  'Email belum terverifikasi. Konfirmasikan email Anda sebelum mengakses workspace.',
  'S2c: bootstrap_current_user menolak user yang belum mengonfirmasi email'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 3: Non-Finance Write to Accounting Tables
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid, 'sales@alpha.test');

SELECT throws_ok(
  $$INSERT INTO public.journal_entries (company_id, entry_number, entry_date, journal_type, description, total_debit_idr, total_credit_idr)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'JRN-HACK-1', '2026-12-16', 'Jurnal Umum', 'Hack', 1000, 1000)$$,
  '42501',
  NULL,
  'S3a: Role Sales ditolak INSERT langsung ke journal_entries'
);

SELECT throws_ok(
  $$INSERT INTO public.chart_of_accounts (company_id, code, name, category, normal_balance)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, '9999', 'Akun Palsu', 'Beban', 'Debit')$$,
  '42501',
  NULL,
  'S3b: Role Sales ditolak INSERT langsung ke chart_of_accounts'
);

SELECT throws_ok(
  $$SELECT public.rpc_post_journal_atomic('{"entry_date":"2026-12-16","total_debit_idr":1000,"total_credit_idr":1000,"description":"Bypass RPC"}'::jsonb)$$,
  'Role Sales tidak memiliki izin memposting jurnal',
  'S3c: Role Sales ditolak memanggil rpc_post_journal_atomic'
);

RESET ROLE;

SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'::uuid, 'purchasing@alpha.test');

SELECT throws_ok(
  $$INSERT INTO public.invoices (company_id, invoice_number, ledger_type, total_amount, balance_due, due_date)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'INV-HACK-1', 'AP', 500000, 500000, '2026-12-31')$$,
  '42501',
  NULL,
  'S3d: Role Purchasing ditolak INSERT langsung ke invoices'
);

SELECT throws_ok(
  $$INSERT INTO public.accounting_period_locks (company_id, period_key, locked)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, '2026-12', TRUE)$$,
  '42501',
  NULL,
  'S3e: Role Purchasing ditolak INSERT ke accounting_period_locks'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 4: Direct INSERT Bypass on stock_movements & Unauthorized Role RPC
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4'::uuid, 'warehouse@alpha.test');

SELECT throws_ok(
  $$INSERT INTO public.stock_movements (company_id, movement_number, type, product_id, warehouse_id, quantity_delta, before_qty, after_qty)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'MOV-BYPASS', 'STOCK_OPNAME', '40000000-0000-0000-0000-000000000001'::uuid, '30000000-0000-0000-0000-000000000001'::uuid, 10, 100, 110)$$,
  '42501',
  NULL,
  'S4a: Warehouse tetap ditolak melakukan INSERT langsung ke stock_movements tanpa RPC'
);

SELECT lives_ok(
  $$SELECT public.rpc_stock_movement_atomic(
      '40000000-0000-0000-0000-000000000001'::uuid,
      '{"30000000-0000-0000-0000-000000000001": 105}'::jsonb,
      '{"movement_number":"MOV-RPC-OK","type":"STOCK_OPNAME","warehouse_id":"30000000-0000-0000-0000-000000000001","quantity_delta":5,"before_qty":100,"after_qty":105}'::jsonb
    )$$,
  'S4b: Warehouse berhasil mencatat mutasi stok melalui rpc_stock_movement_atomic'
);

RESET ROLE;

SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5'::uuid, 'sales@alpha.test');

SELECT throws_ok(
  $$SELECT public.rpc_stock_movement_atomic(
      '40000000-0000-0000-0000-000000000001'::uuid,
      '{"30000000-0000-0000-0000-000000000001": 999}'::jsonb,
      '{"movement_number":"MOV-RPC-BAD","type":"STOCK_OPNAME","warehouse_id":"30000000-0000-0000-0000-000000000001","quantity_delta":894,"before_qty":105,"after_qty":999}'::jsonb
    )$$,
  'Role Sales tidak memiliki izin memutasi stok gudang',
  'S4c: Role Sales ditolak memanggil rpc_stock_movement_atomic'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 5: Purchasing Self-Approving Own PO
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'::uuid, 'purchasing@alpha.test');

SELECT throws_ok(
  $$UPDATE public.purchase_orders
    SET status = 'Approved by Manager', approval_status = 'Approved'
    WHERE id = '50000000-0000-0000-0000-000000000001'::uuid$$,
  'Role Purchasing tidak memiliki otorisasi menyetujui Purchase Order.',
  'S5: Purchasing dilarang self-approve PO sendiri'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 6: Terminal State Bypass on Closed PO
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'::uuid, 'purchasing@alpha.test');

SELECT throws_ok(
  $$UPDATE public.purchase_orders
    SET total_amount = 1
    WHERE id = '50000000-0000-0000-0000-000000000002'::uuid$$,
  'Purchase Order berstatus terminal (Closed) tidak dapat diubah oleh role Purchasing.',
  'S6: Purchasing dilarang mengubah PO berstatus terminal Closed'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 7: Immutable Audit Log, Invoice Payment & PO Log Tampering
-- ============================================================================
SELECT throws_ok(
  $$DELETE FROM public.audit_logs WHERE id = '80000000-0000-0000-0000-000000000001'::uuid$$,
  'P0001',
  NULL,
  'S7a: Field-level audit_logs tidak dapat dihapus (trigger immutable)'
);

SELECT throws_ok(
  $$UPDATE public.invoice_payments SET amount = 1 WHERE id = '61000000-0000-0000-0000-000000000001'::uuid$$,
  'Ledger invoice_payments bersifat immutable (append-only) dan tidak dapat diubah.',
  'S7b: invoice_payments tidak dapat diubah (trigger immutable)'
);

SELECT throws_ok(
  $$DELETE FROM public.purchase_order_logs WHERE id = '51000000-0000-0000-0000-000000000001'::uuid$$,
  'Ledger purchase_order_logs bersifat immutable (append-only) dan tidak dapat dihapus.',
  'S7c: purchase_order_logs tidak dapat dihapus (trigger immutable)'
);

-- ============================================================================
-- SCENARIO 8: Immutable Stock Movement Mutation / Deletion
-- ============================================================================
SELECT throws_ok(
  $$DELETE FROM public.stock_movements WHERE id = '70000000-0000-0000-0000-000000000001'::uuid$$,
  'Ledger stock_movements bersifat immutable (append-only) dan tidak dapat dihapus.',
  'S8: stock_movements tidak dapat dihapus (trigger immutable)'
);

-- ============================================================================
-- SCENARIO 9: Viewer & Angel Investor Write Attempts
-- ============================================================================
SELECT pg_temp.act_as('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa8'::uuid, 'investor@alpha.test');

SELECT throws_ok(
  $$INSERT INTO public.products (company_id, sku, name, uom_code)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'SKU-INV', 'Produk Investor', 'PCS')$$,
  '42501',
  NULL,
  'S9a: Angel Investor ditolak INSERT ke tabel operasional products'
);

SELECT is(
  public.has_permission('accounting:write'),
  FALSE,
  'S9b: has_permission mengembalikan FALSE untuk Angel Investor'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 10: Cross-Tenant Data Exfiltration & Tampering
-- ============================================================================
SELECT pg_temp.act_as('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1'::uuid, 'direktur@beta.test');

SELECT is(
  (SELECT count(*)::integer FROM public.invoices WHERE company_id = '11111111-1111-1111-1111-111111111101'::uuid),
  0,
  'S10a: User Tenant Beta melihat 0 baris invoice milik Tenant Alpha'
);

SELECT throws_ok(
  $$INSERT INTO public.journal_entries (company_id, entry_number, entry_date, journal_type, description, total_debit_idr, total_credit_idr)
    VALUES ('11111111-1111-1111-1111-111111111101'::uuid, 'JRN-XTENANT', '2026-12-16', 'Jurnal Umum', 'Cross-tenant', 5000, 5000)$$,
  '42501',
  NULL,
  'S10b: Direktur Tenant Beta ditolak menyisipkan jurnal ke company_id Tenant Alpha'
);

RESET ROLE;

-- ============================================================================
-- SCENARIO 11: Direct anon Access to Catalog Tables Blocked
-- ============================================================================
SELECT pg_temp.act_as_anon();

SELECT throws_ok(
  $$SELECT id, name FROM public.catalog_items$$,
  '42501',
  NULL,
  'S11: Role anon ditolak membaca langsung tabel public.catalog_items'
);

-- ============================================================================
-- SCENARIO 12: get_public_catalog Safe Explicit Projection Verification
-- ============================================================================
SELECT ok(
  (
    SELECT
      jsonb_array_length(res->'items') = 1
      AND NOT ((res->'items'->0) ? 'created_by')
      AND NOT ((res->'items'->0) ? 'source_product_id')
      AND NOT ((res->'categories'->0) ? 'created_by')
    FROM public.get_public_catalog('11111111-1111-1111-1111-111111111101'::uuid) AS res
  ),
  'S12: get_public_catalog mengembalikan item publik tanpa created_by & source_product_id'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
