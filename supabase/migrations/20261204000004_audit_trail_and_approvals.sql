-- ============================================================================
-- DOMESTIQ HUB SYSTEM — KONTROL INTERNAL, AUDIT TRAIL TINGKAT FIELD & APPROVAL WORKFLOW (TAHAP 4)
-- Path: supabase/migrations/20261204000004_audit_trail_and_approvals.sql
--
-- Fitur Utama Setara SAP Business One:
--   1. Upgrade `audit_logs` dengan `table_name`, `record_id`, `action`, `changed_fields`
--      (JSONB { "field": { "old_value": ..., "new_value": ... } }), `user_id`, `created_at`
--      + Trigger PostgreSQL otomatis pada Master Data (Produk, Customer, Supplier, CoA)
--      & Transaksi (PO, GRPO, AP Invoice, SO, DO, AR Invoice, Jurnal, Landed Cost, Retur, Invoices).
--   2. Proteksi Database (`fn_prevent_delete_posted_or_closed_document`) yang melarang `DELETE`
--      langsung pada dokumen berstatus Posted/Closed/Paid/Completed (pembatalan wajib melalui
--      dokumen pembalik / Reversal / Void / Credit Memo), serta proteksi immutability log audit field-level.
--   3. Tabel `approval_rules` & `approval_requests` beserta fungsi evaluasi (`rpc_evaluate_sales_order_approval`)
--      dan RPC keputusan atomik (`rpc_process_approval_decision`) untuk:
--        (a) Sales Order melebihi `credit_limit` pelanggan atau pelanggan memiliki piutang jatuh tempo (Overdue AR)
--        (b) Diskon item melebihi batas maksimal role user (`Sales`: 5%, `Manager`: 15%, `Direktur`: 100%)
--        (c) Nilai Purchase Order melebihi nominal batas wewenang (`manager_approval_limit_idr`)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. PERLUAS KOLOM ITEM DISKON & APPROVAL PADA SALES_ORDERS / PURCHASE_ORDERS
-- ----------------------------------------------------------------------------
ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'Not Required',
  ADD COLUMN IF NOT EXISTS approval_request_id UUID,
  ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(6,2) NOT NULL DEFAULT 0;

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.sales_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%approval_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.sales_orders DROP CONSTRAINT IF EXISTS %I;', v_con);
  END LOOP;

  ALTER TABLE public.sales_orders
    ADD CONSTRAINT sales_orders_approval_status_check
    CHECK (approval_status IN ('Not Required', 'Pending Approval', 'Approved', 'Rejected'));
END $$;

ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'Not Required',
  ADD COLUMN IF NOT EXISTS approval_request_id UUID;

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.purchase_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%approval_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS %I;', v_con);
  END LOOP;

  ALTER TABLE public.purchase_orders
    ADD CONSTRAINT purchase_orders_approval_status_check
    CHECK (approval_status IN ('Not Required', 'Pending Approval', 'Approved', 'Rejected'));
END $$;

-- ----------------------------------------------------------------------------
-- 1. UPGRADE TABEL AUDIT_LOGS UNTUK FIELD-LEVEL DIFF (JSONB)
-- ----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS table_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS record_id TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS changed_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_table_record
  ON public.audit_logs(company_id, table_name, record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_changed_fields_gin
  ON public.audit_logs USING GIN (changed_fields);

-- Proteksi immutability untuk audit log tingkat field (log perubahan dari trigger tidak boleh dihapus/diedit)
CREATE OR REPLACE FUNCTION public.fn_prevent_delete_field_audit_logs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Audit log bersifat immutable dan tidak dapat diubah.';
  END IF;

  IF COALESCE(OLD.table_name, '') <> '' OR (OLD.changed_fields IS NOT NULL AND OLD.changed_fields <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Audit log tingkat field (table %, record %) dilindungi kontrol internal dan tidak boleh dihapus.',
      COALESCE(OLD.table_name, '-'), COALESCE(OLD.record_id, '-');
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_mutate_field_audit_logs ON public.audit_logs;
CREATE TRIGGER trg_prevent_mutate_field_audit_logs
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_delete_field_audit_logs();

-- ----------------------------------------------------------------------------
-- 2. TRIGGER OTOMATIS FIELD-LEVEL AUDIT TRAIL (`fn_capture_field_level_audit`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_capture_field_level_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_json JSONB;
  v_new_json JSONB;
  v_changed JSONB := '{}'::jsonb;
  v_key TEXT;
  v_old_val JSONB;
  v_new_val JSONB;
  v_company_id UUID;
  v_record_id TEXT;
  v_target_label TEXT;
  v_module TEXT;
  v_action TEXT;
  v_actor_profile_id UUID;
  v_actor_email TEXT;
  v_actor_role TEXT;
  v_auth_uid UUID;
  v_ignored_keys TEXT[] := ARRAY['updated_at', 'created_at', 'read_by'];
BEGIN
  IF pg_trigger_depth() > 2 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_auth_uid := auth.uid();

  IF TG_OP = 'INSERT' THEN
    v_new_json := to_jsonb(NEW);
    v_old_json := '{}'::jsonb;
    v_company_id := COALESCE(
      NULLIF(v_new_json->>'company_id', '')::uuid,
      public.current_company_id()
    );
    v_record_id := COALESCE(v_new_json->>'id', '');
    v_action := format('INSERT %s', TG_TABLE_NAME);

    FOR v_key IN SELECT jsonb_object_keys(v_new_json)
    LOOP
      IF v_key = ANY(v_ignored_keys) THEN
        CONTINUE;
      END IF;
      v_new_val := v_new_json->v_key;
      IF v_new_val IS NOT NULL AND v_new_val <> 'null'::jsonb AND v_new_val <> '""'::jsonb THEN
        v_changed := v_changed || jsonb_build_object(
          v_key,
          jsonb_build_object('old_value', NULL, 'new_value', v_new_val)
        );
      END IF;
    END LOOP;

  ELSIF TG_OP = 'UPDATE' THEN
    v_old_json := to_jsonb(OLD);
    v_new_json := to_jsonb(NEW);
    v_company_id := COALESCE(
      NULLIF(v_new_json->>'company_id', '')::uuid,
      NULLIF(v_old_json->>'company_id', '')::uuid,
      public.current_company_id()
    );
    v_record_id := COALESCE(v_new_json->>'id', v_old_json->>'id', '');
    v_action := format('UPDATE %s', TG_TABLE_NAME);

    FOR v_key IN SELECT jsonb_object_keys(v_new_json)
    LOOP
      IF v_key = ANY(v_ignored_keys) THEN
        CONTINUE;
      END IF;
      v_old_val := v_old_json->v_key;
      v_new_val := v_new_json->v_key;
      IF v_old_val IS DISTINCT FROM v_new_val THEN
        v_changed := v_changed || jsonb_build_object(
          v_key,
          jsonb_build_object('old_value', v_old_val, 'new_value', v_new_val)
        );
      END IF;
    END LOOP;

    IF v_changed = '{}'::jsonb THEN
      RETURN NEW;
    END IF;

  ELSIF TG_OP = 'DELETE' THEN
    v_old_json := to_jsonb(OLD);
    v_new_json := '{}'::jsonb;
    v_company_id := COALESCE(
      NULLIF(v_old_json->>'company_id', '')::uuid,
      public.current_company_id()
    );
    v_record_id := COALESCE(v_old_json->>'id', '');
    v_action := format('DELETE %s', TG_TABLE_NAME);

    FOR v_key IN SELECT jsonb_object_keys(v_old_json)
    LOOP
      IF v_key = ANY(v_ignored_keys) THEN
        CONTINUE;
      END IF;
      v_old_val := v_old_json->v_key;
      IF v_old_val IS NOT NULL AND v_old_val <> 'null'::jsonb THEN
        v_changed := v_changed || jsonb_build_object(
          v_key,
          jsonb_build_object('old_value', v_old_val, 'new_value', NULL)
        );
      END IF;
    END LOOP;
  END IF;

  IF v_company_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_target_label := COALESCE(
    NULLIF(COALESCE(v_new_json, v_old_json)->>'po_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'so_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'grpo_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'do_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'invoice_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'entry_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'landed_cost_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'return_number', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'sku', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'code', ''),
    NULLIF(COALESCE(v_new_json, v_old_json)->>'name', ''),
    v_record_id
  );

  v_module := CASE
    WHEN TG_TABLE_NAME IN ('products', 'customers', 'suppliers') THEN 'Master Data'
    WHEN TG_TABLE_NAME IN ('purchase_orders', 'goods_receipts', 'ap_invoices') THEN 'Procurement'
    WHEN TG_TABLE_NAME IN ('sales_orders', 'delivery_orders', 'ar_invoices') THEN 'Sales'
    WHEN TG_TABLE_NAME IN ('landed_costs', 'document_returns') THEN 'Inventory'
    WHEN TG_TABLE_NAME IN ('journal_entries', 'chart_of_accounts', 'invoices') THEN 'Accounting'
    ELSE 'System'
  END;

  IF v_auth_uid IS NOT NULL THEN
    SELECT p.id, p.email, p.role
      INTO v_actor_profile_id, v_actor_email, v_actor_role
    FROM public.profiles p
    WHERE p.auth_user_id = v_auth_uid
      AND p.company_id = v_company_id
    LIMIT 1;
  END IF;

  INSERT INTO public.audit_logs (
    id,
    company_id,
    module,
    action,
    target_id,
    target_label,
    actor_id,
    actor_email,
    actor_role,
    details,
    table_name,
    record_id,
    changed_fields,
    user_id,
    created_at
  ) VALUES (
    gen_random_uuid(),
    v_company_id,
    v_module,
    v_action,
    v_record_id,
    COALESCE(v_target_label, ''),
    v_actor_profile_id,
    COALESCE(v_actor_email, 'system-trigger@domestiqhub.com'),
    COALESCE(v_actor_role, 'System'),
    format('Auto DB %s pada %s (%s)', TG_OP, TG_TABLE_NAME, COALESCE(v_target_label, v_record_id)),
    TG_TABLE_NAME,
    v_record_id,
    v_changed,
    v_auth_uid,
    NOW()
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Pasang trigger audit field-level pada seluruh tabel Master Data & Transaksi
DO $$
DECLARE
  v_tbl TEXT;
  v_tables TEXT[] := ARRAY[
    'products',
    'customers',
    'suppliers',
    'chart_of_accounts',
    'purchase_orders',
    'goods_receipts',
    'ap_invoices',
    'sales_orders',
    'delivery_orders',
    'ar_invoices',
    'journal_entries',
    'landed_costs',
    'document_returns',
    'invoices'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_field_audit_%I ON public.%I;', v_tbl, v_tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_field_audit_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_capture_field_level_audit();',
        v_tbl,
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. PROTEKSI DATABASE: LARANGAN DELETE DOKUMEN POSTED / CLOSED (WAJIB REVERSAL)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_prevent_delete_posted_or_closed_document()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row JSONB;
  v_status TEXT;
  v_is_posted BOOLEAN;
  v_doc_label TEXT;
BEGIN
  v_row := to_jsonb(OLD);
  v_status := COALESCE(v_row->>'status', '');
  v_is_posted := COALESCE((v_row->>'is_posted')::boolean, FALSE);
  v_doc_label := COALESCE(
    NULLIF(v_row->>'po_number', ''),
    NULLIF(v_row->>'so_number', ''),
    NULLIF(v_row->>'grpo_number', ''),
    NULLIF(v_row->>'do_number', ''),
    NULLIF(v_row->>'invoice_number', ''),
    NULLIF(v_row->>'entry_number', ''),
    NULLIF(v_row->>'landed_cost_number', ''),
    NULLIF(v_row->>'return_number', ''),
    v_row->>'id'
  );

  IF v_is_posted
     OR v_status IN (
       'Posted',
       'Closed',
       'Partially Received',
       'Fully Received',
       'Partially Delivered',
       'Fully Delivered',
       'Invoiced',
       'Partially Paid',
       'Paid',
       'PAID',
       'PARTIAL',
       'Completed'
     ) THEN
    RAISE EXCEPTION
      'SAP Internal Control Violation: Dokumen % (% status: %) tidak dapat dihapus permanen. Gunakan mekanisme Reversal, Void, Credit Memo, atau Goods Return.',
      TG_TABLE_NAME,
      COALESCE(v_doc_label, '-'),
      COALESCE(NULLIF(v_status, ''), 'Posted');
  END IF;

  RETURN OLD;
END;
$$;

DO $$
DECLARE
  v_tbl TEXT;
  v_protected_tables TEXT[] := ARRAY[
    'purchase_orders',
    'goods_receipts',
    'ap_invoices',
    'sales_orders',
    'delivery_orders',
    'ar_invoices',
    'journal_entries',
    'landed_costs',
    'document_returns',
    'invoices',
    'goods_returns'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_protected_tables
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_prevent_delete_posted_%I ON public.%I;', v_tbl, v_tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_prevent_delete_posted_%I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_prevent_delete_posted_or_closed_document();',
        v_tbl,
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. TABEL APPROVAL_RULES & APPROVAL_REQUESTS (SAP MULTI-LEVEL APPROVAL)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.approval_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  rule_name TEXT NOT NULL,
  document_type TEXT NOT NULL CHECK (document_type IN ('SALES_ORDER', 'PURCHASE_ORDER')),
  trigger_type TEXT NOT NULL CHECK (
    trigger_type IN (
      'SO_CREDIT_LIMIT_EXCEEDED',
      'SO_OVERDUE_AR',
      'SO_DISCOUNT_EXCEEDED',
      'PO_AMOUNT_THRESHOLD'
    )
  ),
  threshold_amount_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (threshold_amount_idr >= 0),
  max_discount_percent NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100),
  role_max_discounts JSONB NOT NULL DEFAULT '{"Sales": 5, "Purchasing": 5, "Manager": 15, "Direktur": 100}'::jsonb,
  required_approver_role TEXT NOT NULL DEFAULT 'Manager' CHECK (required_approver_role IN ('Manager', 'Direktur')),
  escalation_amount_idr NUMERIC(18,2) NOT NULL DEFAULT 25000000 CHECK (escalation_amount_idr >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT DEFAULT '',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code)
);

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  request_number TEXT NOT NULL,
  document_type TEXT NOT NULL CHECK (document_type IN ('SALES_ORDER', 'PURCHASE_ORDER')),
  document_id UUID NOT NULL,
  document_number TEXT NOT NULL,
  counterparty_id UUID,
  counterparty_name TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR', 'USD')),
  document_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  document_amount_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  trigger_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  trigger_summary TEXT NOT NULL DEFAULT '',
  max_discount_percent NUMERIC(6,2) NOT NULL DEFAULT 0,
  customer_credit_limit_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  customer_open_ar_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  customer_overdue_ar_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  required_approver_role TEXT NOT NULL DEFAULT 'Manager' CHECK (required_approver_role IN ('Manager', 'Direktur')),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  requested_by_name TEXT NOT NULL DEFAULT '',
  requested_by_role TEXT NOT NULL DEFAULT '',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_by_name TEXT DEFAULT '',
  decided_by_role TEXT DEFAULT '',
  decided_at TIMESTAMPTZ,
  decision_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, request_number)
);

CREATE INDEX IF NOT EXISTS idx_approval_rules_company_active
  ON public.approval_rules(company_id, document_type, active);

CREATE INDEX IF NOT EXISTS idx_approval_requests_company_status
  ON public.approval_requests(company_id, status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_requests_doc
  ON public.approval_requests(company_id, document_type, document_id);

-- RLS Policies untuk approval_rules & approval_requests
ALTER TABLE public.approval_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS approval_rules_select_tenant ON public.approval_rules;
CREATE POLICY approval_rules_select_tenant ON public.approval_rules
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS approval_rules_manage_director ON public.approval_rules;
CREATE POLICY approval_rules_manage_director ON public.approval_rules
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  );

DROP POLICY IF EXISTS approval_requests_select_tenant ON public.approval_requests;
CREATE POLICY approval_requests_select_tenant ON public.approval_requests
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS approval_requests_insert_tenant ON public.approval_requests;
CREATE POLICY approval_requests_insert_tenant ON public.approval_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Sales', 'Purchasing', 'Finance')
  );

DROP POLICY IF EXISTS approval_requests_update_approver ON public.approval_requests;
CREATE POLICY approval_requests_update_approver ON public.approval_requests
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );

-- Seed default approval rules untuk seluruh company yang sudah terdaftar
INSERT INTO public.approval_rules (
  company_id,
  rule_code,
  rule_name,
  document_type,
  trigger_type,
  threshold_amount_idr,
  max_discount_percent,
  role_max_discounts,
  required_approver_role,
  escalation_amount_idr,
  active,
  description
)
SELECT
  c.id,
  r.rule_code,
  r.rule_name,
  r.document_type,
  r.trigger_type,
  r.threshold_amount_idr,
  r.max_discount_percent,
  r.role_max_discounts,
  r.required_approver_role,
  COALESCE(c.manager_approval_limit_idr, 25000000),
  TRUE,
  r.description
FROM public.companies c
CROSS JOIN (
  VALUES
    (
      'APR-SO-CL',
      'Sales Order Melebihi Credit Limit Pelanggan',
      'SALES_ORDER',
      'SO_CREDIT_LIMIT_EXCEEDED',
      0::numeric,
      0::numeric,
      '{"Sales": 5, "Purchasing": 5, "Manager": 15, "Direktur": 100}'::jsonb,
      'Direktur',
      'Wajib approval Direktur apabila total AR terbuka + nilai SO baru melampaui Credit Limit pelanggan.'
    ),
    (
      'APR-SO-OD',
      'Pelanggan Memiliki Piutang Jatuh Tempo (Overdue AR)',
      'SALES_ORDER',
      'SO_OVERDUE_AR',
      0::numeric,
      0::numeric,
      '{"Sales": 5, "Purchasing": 5, "Manager": 15, "Direktur": 100}'::jsonb,
      'Manager',
      'SO ditahan otomatis jika pelanggan memiliki invoice AR belum lunas yang telah melewati jatuh tempo.'
    ),
    (
      'APR-SO-DISC',
      'Diskon Item Melebihi Batas Role User',
      'SALES_ORDER',
      'SO_DISCOUNT_EXCEEDED',
      0::numeric,
      5::numeric,
      '{"Sales": 5, "Purchasing": 5, "Manager": 15, "Direktur": 100}'::jsonb,
      'Manager',
      'Diskon > 5% (Sales) memerlukan approval Manager; diskon > 15% memerlukan approval Direktur.'
    ),
    (
      'APR-PO-AMT',
      'Nilai Purchase Order Melebihi Batas Otoritas',
      'PURCHASE_ORDER',
      'PO_AMOUNT_THRESHOLD',
      25000000::numeric,
      0::numeric,
      '{"Sales": 5, "Purchasing": 5, "Manager": 15, "Direktur": 100}'::jsonb,
      'Direktur',
      'PO sampai batas limit disetujui Manager; PO di atas batas limit wajib disetujui Direktur.'
    )
) AS r(rule_code, rule_name, document_type, trigger_type, threshold_amount_idr, max_discount_percent, role_max_discounts, required_approver_role, description)
ON CONFLICT (company_id, rule_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. RPC EVALUASI APPROVAL SALES ORDER & KEPUTUSAN ATOMIK MANAGER / DIREKTUR
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_evaluate_sales_order_approval(
  p_customer_id UUID,
  p_new_order_amount_idr NUMERIC,
  p_max_discount_percent NUMERIC DEFAULT 0,
  p_actor_role TEXT DEFAULT 'Sales'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_customer RECORD;
  v_open_ar_idr NUMERIC(18,2) := 0;
  v_overdue_ar_idr NUMERIC(18,2) := 0;
  v_triggers TEXT[] := ARRAY[]::TEXT[];
  v_required_role TEXT := 'Manager';
  v_needs_approval BOOLEAN := FALSE;
  v_role_cap NUMERIC(6,2) := 5;
  v_rule RECORD;
BEGIN
  v_company_id := public.current_company_id();
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized tenant context';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id AND company_id = v_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer tidak ditemukan pada tenant ini';
  END IF;

  SELECT
    COALESCE(SUM(i.balance_due * CASE WHEN i.currency = 'USD' THEN COALESCE(NULLIF(i.exchange_rate, 0), 16250) ELSE 1 END), 0),
    COALESCE(SUM(
      CASE
        WHEN i.due_date <> '' AND i.due_date::date < CURRENT_DATE THEN
          i.balance_due * CASE WHEN i.currency = 'USD' THEN COALESCE(NULLIF(i.exchange_rate, 0), 16250) ELSE 1 END
        ELSE 0
      END
    ), 0)
  INTO v_open_ar_idr, v_overdue_ar_idr
  FROM public.invoices i
  WHERE i.company_id = v_company_id
    AND i.counterparty_id = p_customer_id
    AND i.ledger_type = 'AR'
    AND i.balance_due > 0
    AND i.status <> 'PAID';

  v_role_cap := CASE COALESCE(p_actor_role, 'Sales')
    WHEN 'Direktur' THEN 100
    WHEN 'Manager' THEN 15
    WHEN 'Sales' THEN 5
    WHEN 'Purchasing' THEN 5
    ELSE 0
  END;

  FOR v_rule IN
    SELECT *
    FROM public.approval_rules
    WHERE company_id = v_company_id
      AND document_type = 'SALES_ORDER'
      AND active = TRUE
  LOOP
    IF v_rule.trigger_type = 'SO_CREDIT_LIMIT_EXCEEDED'
       AND COALESCE(v_customer.credit_limit, 0) > 0
       AND (v_open_ar_idr + COALESCE(p_new_order_amount_idr, 0)) > v_customer.credit_limit THEN
      v_needs_approval := TRUE;
      v_triggers := array_append(v_triggers, 'CREDIT_LIMIT_EXCEEDED');
      IF v_rule.required_approver_role = 'Direktur' THEN
        v_required_role := 'Direktur';
      END IF;
    END IF;

    IF v_rule.trigger_type = 'SO_OVERDUE_AR' AND v_overdue_ar_idr > 0 THEN
      v_needs_approval := TRUE;
      v_triggers := array_append(v_triggers, 'OVERDUE_RECEIVABLE');
      IF v_rule.required_approver_role = 'Direktur' THEN
        v_required_role := 'Direktur';
      END IF;
    END IF;

    IF v_rule.trigger_type = 'SO_DISCOUNT_EXCEEDED'
       AND COALESCE(p_max_discount_percent, 0) > COALESCE((v_rule.role_max_discounts->>COALESCE(p_actor_role, 'Sales'))::numeric, v_role_cap) THEN
      v_needs_approval := TRUE;
      v_triggers := array_append(v_triggers, 'DISCOUNT_LIMIT_EXCEEDED');
      IF COALESCE(p_max_discount_percent, 0) > 15 OR v_rule.required_approver_role = 'Direktur' THEN
        v_required_role := 'Direktur';
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'needs_approval', v_needs_approval,
    'required_approver_role', v_required_role,
    'trigger_reasons', to_jsonb(v_triggers),
    'open_ar_idr', v_open_ar_idr,
    'overdue_ar_idr', v_overdue_ar_idr,
    'credit_limit_idr', COALESCE(v_customer.credit_limit, 0),
    'role_max_discount_percent', v_role_cap
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_process_approval_decision(
  p_request_id UUID,
  p_decision TEXT,
  p_decision_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_actor_role TEXT;
  v_actor_profile RECORD;
  v_req RECORD;
  v_next_po_status TEXT;
  v_next_so_status TEXT;
BEGIN
  v_company_id := public.current_company_id();
  v_actor_role := public.current_user_role();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized tenant context';
  END IF;

  IF p_decision NOT IN ('Approved', 'Rejected') THEN
    RAISE EXCEPTION 'Keputusan approval harus Approved atau Rejected.';
  END IF;

  IF v_actor_role NOT IN ('Manager', 'Direktur') THEN
    RAISE EXCEPTION 'Hanya Manager atau Direktur yang berhak memproses approval.';
  END IF;

  SELECT id, display_name, email, role
    INTO v_actor_profile
  FROM public.profiles
  WHERE auth_user_id = auth.uid()
    AND company_id = v_company_id
  LIMIT 1;

  SELECT * INTO v_req
  FROM public.approval_requests
  WHERE id = p_request_id
    AND company_id = v_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan approval tidak ditemukan.';
  END IF;

  IF v_req.status <> 'Pending' THEN
    RAISE EXCEPTION 'Permintaan approval % sudah berstatus %.', v_req.request_number, v_req.status;
  END IF;

  IF v_req.required_approver_role = 'Direktur' AND v_actor_role <> 'Direktur' THEN
    RAISE EXCEPTION 'Permintaan % memerlukan otorisasi Direktur.', v_req.request_number;
  END IF;

  UPDATE public.approval_requests
  SET
    status = p_decision,
    decided_by = v_actor_profile.id,
    decided_by_name = COALESCE(v_actor_profile.display_name, 'Approver'),
    decided_by_role = v_actor_role,
    decided_at = NOW(),
    decision_notes = COALESCE(p_decision_notes, ''),
    updated_at = NOW()
  WHERE id = v_req.id;

  IF v_req.document_type = 'PURCHASE_ORDER' THEN
    v_next_po_status := CASE WHEN p_decision = 'Approved' THEN 'Approved by Manager' ELSE 'Draft' END;
    UPDATE public.purchase_orders
    SET
      status = v_next_po_status,
      approval_status = p_decision,
      approval_request_id = v_req.id,
      approved_by = CASE WHEN p_decision = 'Approved' THEN v_actor_profile.id ELSE approved_by END,
      director_approved_by = CASE WHEN p_decision = 'Approved' AND v_actor_role = 'Direktur' THEN v_actor_profile.id ELSE director_approved_by END,
      updated_at = NOW()
    WHERE id = v_req.document_id AND company_id = v_company_id;
  ELSIF v_req.document_type = 'SALES_ORDER' THEN
    v_next_so_status := CASE WHEN p_decision = 'Approved' THEN 'Confirmed' ELSE 'Draft' END;
    UPDATE public.sales_orders
    SET
      status = v_next_so_status,
      approval_status = p_decision,
      approval_request_id = v_req.id,
      updated_at = NOW()
    WHERE id = v_req.document_id AND company_id = v_company_id;
  END IF;

  RETURN jsonb_build_object(
    'request_id', v_req.id,
    'request_number', v_req.request_number,
    'document_type', v_req.document_type,
    'document_id', v_req.document_id,
    'decision', p_decision
  );
END;
$$;
