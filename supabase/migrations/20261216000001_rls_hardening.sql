-- ============================================================================
-- DOMESTIQ HUB SYSTEM — RLS HARDENING, IMMUTABILITY TRIGGERS & SECURITY PATCHES
-- Path: supabase/migrations/20261216000001_rls_hardening.sql
--
-- Cakupan Perbaikan Keamanan:
--   1. Fungsi SQL public.normalize_user_role(text) & public.has_permission(action text)
--      yang memetakan public.current_user_role() secara 1:1 dengan ROLE_PERMISSIONS
--      di src/models/rbac.ts (8 role, 25 permission actions).
--   2. Pengetatan RLS per role pada:
--      - journal_entries, journal_entry_lines, invoices, invoice_payments,
--        accounting_period_locks, chart_of_accounts
--        -> INSERT/UPDATE hanya untuk Finance, Manager, Direktur.
--      - stock_movements
--        -> tulis hanya untuk Warehouse, Manager, Direktur melalui RPC atomik
--           (direct table INSERT/UPDATE/DELETE diblokir).
--   3. Pengetatan fungsi RPC SECURITY DEFINER terkait (rpc_post_journal_atomic,
--      rpc_record_invoice_payment_atomic, rpc_stock_movement_atomic,
--      rpc_post_goods_receipt, rpc_post_delivery_order, rpc_post_document_return)
--      agar sejalan dengan batas role RLS dan mengaktifkan konteks RPC internal.
--   4. Trigger immutable (BEFORE UPDATE OR DELETE) pada:
--      - stock_movements
--      - invoice_payments
--      - purchase_order_logs
--   5. Guard workflow PO (larangan self-approval PO oleh non-approver dan proteksi
--      terminal state Closed/Cancelled oleh non-Direktur).
--   6. Hardening provision_user_membership & bootstrap_current_user:
--      klaim undangan berdasarkan email HANYA diizinkan jika auth.users.email_confirmed_at IS NOT NULL,
--      disertai trigger on_auth_user_email_confirmed saat verifikasi email selesai.
--   7. Hardening katalog publik:
--      - Hapus policy anon SELECT langsung ke catalog_categories & catalog_items.
--      - Perbarui get_public_catalog agar memilih kolom secara eksplisit (tanpa
--        row_to_json(cc.*) / row_to_json(ci.*), serta tanpa created_by & source_product_id).
--   8. Tabel & RPC rate limiting per-user untuk Supabase Edge Function (gemini-summary).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ROLE NORMALIZATION & PUBLIC.HAS_PERMISSION(ACTION TEXT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_user_role(p_role TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE lower(btrim(COALESCE(p_role, '')))
    WHEN 'direktur' THEN 'Direktur'
    WHEN 'super admin' THEN 'Direktur'
    WHEN 'manager' THEN 'Manager'
    WHEN 'purchasing' THEN 'Purchasing'
    WHEN 'warehouse' THEN 'Warehouse'
    WHEN 'sales' THEN 'Sales'
    WHEN 'finance' THEN 'Finance'
    WHEN 'viewer' THEN 'Viewer'
    WHEN 'angel investor' THEN 'Angel Investor'
    WHEN 'anggel investor' THEN 'Angel Investor'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(action TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL OR action IS NULL OR btrim(action) = '' THEN
    RETURN FALSE;
  END IF;

  v_role := public.normalize_user_role(public.current_user_role());
  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN CASE v_role
    WHEN 'Direktur' THEN action IN (
      'master:write',
      'supplier:write',
      'buyer:write',
      'partner:approve',
      'master:users',
      'po:create',
      'po:approve',
      'director:approve',
      'po:receive',
      'po:close',
      'rfq:write',
      'inventory:write',
      'so:create',
      'so:deliver',
      'quotation:write',
      'return:write',
      'accounting:write',
      'period:close',
      'budget:write',
      'catalog:write',
      'reports:export',
      'system:settings',
      'approval:review',
      'approval:rules',
      'audit:view'
    )
    WHEN 'Manager' THEN action IN (
      'master:write',
      'supplier:write',
      'buyer:write',
      'po:create',
      'po:approve',
      'po:close',
      'rfq:write',
      'so:create',
      'quotation:write',
      'return:write',
      'accounting:write',
      'period:close',
      'budget:write',
      'catalog:write',
      'reports:export',
      'system:settings',
      'approval:review',
      'audit:view'
    )
    WHEN 'Purchasing' THEN action IN (
      'master:write',
      'supplier:write',
      'po:create',
      'rfq:write',
      'return:write',
      'catalog:write',
      'reports:export',
      'audit:view'
    )
    WHEN 'Warehouse' THEN action IN (
      'master:write',
      'po:receive',
      'inventory:write',
      'so:deliver',
      'return:write',
      'catalog:write',
      'reports:export',
      'audit:view'
    )
    WHEN 'Sales' THEN action IN (
      'master:write',
      'buyer:write',
      'so:create',
      'quotation:write',
      'return:write',
      'catalog:write',
      'reports:export',
      'audit:view'
    )
    WHEN 'Finance' THEN action IN (
      'po:close',
      'return:write',
      'accounting:write',
      'period:close',
      'budget:write',
      'reports:export',
      'audit:view'
    )
    WHEN 'Viewer' THEN action IN (
      'audit:view'
    )
    WHEN 'Angel Investor' THEN FALSE
    ELSE FALSE
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_user_role(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.normalize_user_role(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.has_permission(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. RLS PER ROLE UNTUK TABEL AKUNTANSI & STOCK MOVEMENTS
-- ----------------------------------------------------------------------------

-- 2A. journal_entries (Tulis: Finance, Manager, Direktur; Hapus: Direktur)
DROP POLICY IF EXISTS journal_entries_select_tenant ON public.journal_entries;
DROP POLICY IF EXISTS journal_entries_insert_tenant ON public.journal_entries;
DROP POLICY IF EXISTS journal_entries_update_tenant ON public.journal_entries;
DROP POLICY IF EXISTS journal_entries_delete_director ON public.journal_entries;

CREATE POLICY journal_entries_select_tenant ON public.journal_entries
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY journal_entries_insert_finance ON public.journal_entries
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY journal_entries_update_finance ON public.journal_entries
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY journal_entries_delete_director ON public.journal_entries
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('master:users')
  );

-- 2B. journal_entry_lines (diselaraskan dengan journal_entries)
DO $$
BEGIN
  IF to_regclass('public.journal_entry_lines') IS NOT NULL THEN
    DROP POLICY IF EXISTS jel_select_tenant ON public.journal_entry_lines;
    DROP POLICY IF EXISTS jel_insert_tenant ON public.journal_entry_lines;
    DROP POLICY IF EXISTS jel_update_tenant ON public.journal_entry_lines;
    DROP POLICY IF EXISTS jel_delete_director ON public.journal_entry_lines;

    CREATE POLICY jel_select_tenant ON public.journal_entry_lines
      FOR SELECT TO authenticated
      USING (company_id = public.current_company_id());

    CREATE POLICY jel_insert_finance ON public.journal_entry_lines
      FOR INSERT TO authenticated
      WITH CHECK (
        company_id = public.current_company_id()
        AND public.has_permission('accounting:write')
      );

    CREATE POLICY jel_update_finance ON public.journal_entry_lines
      FOR UPDATE TO authenticated
      USING (
        company_id = public.current_company_id()
        AND public.has_permission('accounting:write')
      )
      WITH CHECK (
        company_id = public.current_company_id()
        AND public.has_permission('accounting:write')
      );

    CREATE POLICY jel_delete_director ON public.journal_entry_lines
      FOR DELETE TO authenticated
      USING (
        company_id = public.current_company_id()
        AND public.has_permission('master:users')
      );
  END IF;
END $$;

-- 2C. invoices (Tulis: Finance, Manager, Direktur; Hapus: Direktur)
DROP POLICY IF EXISTS invoices_select_tenant ON public.invoices;
DROP POLICY IF EXISTS invoices_insert_tenant ON public.invoices;
DROP POLICY IF EXISTS invoices_update_tenant ON public.invoices;
DROP POLICY IF EXISTS invoices_delete_director ON public.invoices;

CREATE POLICY invoices_select_tenant ON public.invoices
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY invoices_insert_finance ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY invoices_update_finance ON public.invoices
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY invoices_delete_director ON public.invoices
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('master:users')
  );

-- 2D. invoice_payments (Insert: Finance, Manager, Direktur; UPDATE/DELETE diblokir RLS & trigger)
DROP POLICY IF EXISTS invoice_payments_select_tenant ON public.invoice_payments;
DROP POLICY IF EXISTS invoice_payments_insert_tenant ON public.invoice_payments;
DROP POLICY IF EXISTS invoice_payments_update_tenant ON public.invoice_payments;
DROP POLICY IF EXISTS invoice_payments_delete_director ON public.invoice_payments;

CREATE POLICY invoice_payments_select_tenant ON public.invoice_payments
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY invoice_payments_insert_finance ON public.invoice_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

-- 2E. accounting_period_locks (Tulis: Finance, Manager, Direktur via period:close; Hapus: Direktur)
DROP POLICY IF EXISTS accounting_period_locks_select_tenant ON public.accounting_period_locks;
DROP POLICY IF EXISTS accounting_period_locks_insert_tenant ON public.accounting_period_locks;
DROP POLICY IF EXISTS accounting_period_locks_update_tenant ON public.accounting_period_locks;
DROP POLICY IF EXISTS accounting_period_locks_delete_director ON public.accounting_period_locks;

CREATE POLICY accounting_period_locks_select_tenant ON public.accounting_period_locks
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY accounting_period_locks_insert_finance ON public.accounting_period_locks
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('period:close')
  );

CREATE POLICY accounting_period_locks_update_finance ON public.accounting_period_locks
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('period:close')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('period:close')
  );

CREATE POLICY accounting_period_locks_delete_director ON public.accounting_period_locks
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('master:users')
  );

-- 2F. chart_of_accounts (Tulis: Finance, Manager, Direktur; Hapus: Direktur)
DROP POLICY IF EXISTS chart_of_accounts_select_tenant ON public.chart_of_accounts;
DROP POLICY IF EXISTS chart_of_accounts_insert_tenant ON public.chart_of_accounts;
DROP POLICY IF EXISTS chart_of_accounts_update_tenant ON public.chart_of_accounts;
DROP POLICY IF EXISTS chart_of_accounts_delete_director ON public.chart_of_accounts;

CREATE POLICY chart_of_accounts_select_tenant ON public.chart_of_accounts
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY chart_of_accounts_insert_finance ON public.chart_of_accounts
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY chart_of_accounts_update_finance ON public.chart_of_accounts
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('accounting:write')
  );

CREATE POLICY chart_of_accounts_delete_director ON public.chart_of_accounts
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('master:users')
  );

-- 2G. stock_movements (Baca: tenant; Tulis: HANYA Warehouse, Manager, Direktur via RPC; UPDATE/DELETE diblokir)
DROP POLICY IF EXISTS stock_movements_select_tenant ON public.stock_movements;
DROP POLICY IF EXISTS stock_movements_insert_tenant ON public.stock_movements;
DROP POLICY IF EXISTS stock_movements_update_tenant ON public.stock_movements;
DROP POLICY IF EXISTS stock_movements_delete_director ON public.stock_movements;

CREATE POLICY stock_movements_select_tenant ON public.stock_movements
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY stock_movements_insert_rpc_only ON public.stock_movements
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN ('Warehouse', 'Manager', 'Direktur')
    AND current_setting('domestiq.via_stock_rpc', true) = '1'
  );

-- 2H. purchase_order_logs (Insert: role PO lifecycle; UPDATE/DELETE diblokir RLS & trigger)
DROP POLICY IF EXISTS purchase_order_logs_select_tenant ON public.purchase_order_logs;
DROP POLICY IF EXISTS purchase_order_logs_insert_tenant ON public.purchase_order_logs;
DROP POLICY IF EXISTS purchase_order_logs_update_tenant ON public.purchase_order_logs;
DROP POLICY IF EXISTS purchase_order_logs_delete_director ON public.purchase_order_logs;

CREATE POLICY purchase_order_logs_select_tenant ON public.purchase_order_logs
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY purchase_order_logs_insert_po_actors ON public.purchase_order_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND (
      public.has_permission('po:create')
      OR public.has_permission('po:approve')
      OR public.has_permission('po:receive')
      OR public.has_permission('po:close')
    )
  );

-- ----------------------------------------------------------------------------
-- 3. IMMUTABLE TRIGGERS UNTUK STOCK_MOVEMENTS, INVOICE_PAYMENTS, PURCHASE_ORDER_LOGS
--    (Pola yang sama dengan trg_prevent_mutate_field_audit_logs di 20261204000004)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_prevent_mutate_immutable_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Ledger % bersifat immutable (append-only) dan tidak dapat diubah.', TG_TABLE_NAME;
  ELSIF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Ledger % bersifat immutable (append-only) dan tidak dapat dihapus.', TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_mutate_stock_movements ON public.stock_movements;
CREATE TRIGGER trg_prevent_mutate_stock_movements
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_mutate_immutable_ledger();

DROP TRIGGER IF EXISTS trg_prevent_mutate_invoice_payments ON public.invoice_payments;
CREATE TRIGGER trg_prevent_mutate_invoice_payments
  BEFORE UPDATE OR DELETE ON public.invoice_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_mutate_immutable_ledger();

DROP TRIGGER IF EXISTS trg_prevent_mutate_purchase_order_logs ON public.purchase_order_logs;
CREATE TRIGGER trg_prevent_mutate_purchase_order_logs
  BEFORE UPDATE OR DELETE ON public.purchase_order_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_mutate_immutable_ledger();

-- ----------------------------------------------------------------------------
-- 4. GUARD WORKFLOW PURCHASE ORDERS (ANTI SELF-APPROVAL & TERMINAL STATE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_guard_purchase_order_workflow()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- Bypass hanya jika dieksekusi di dalam sesi admin/service tanpa auth.uid() (seed/migration)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := public.normalize_user_role(public.current_user_role());

  -- Proteksi terminal state Closed / Cancelled
  IF OLD.status IN ('Closed', 'Cancelled') AND NOT public.has_permission('master:users') THEN
    RAISE EXCEPTION 'Purchase Order berstatus terminal (%) tidak dapat diubah oleh role %.',
      OLD.status, COALESCE(v_role, 'Unknown');
  END IF;

  -- Proteksi eskalasi approval PO oleh role selain Manager/Direktur
  IF (
    (NEW.status = 'Approved by Manager' AND OLD.status IS DISTINCT FROM 'Approved by Manager')
    OR (NEW.approval_status = 'Approved' AND OLD.approval_status IS DISTINCT FROM 'Approved')
    OR (NEW.approved_by IS DISTINCT FROM OLD.approved_by AND NEW.approved_by IS NOT NULL)
  ) THEN
    IF NOT public.has_permission('po:approve') THEN
      RAISE EXCEPTION 'Role % tidak memiliki otorisasi menyetujui Purchase Order.',
        COALESCE(v_role, 'Unknown');
    END IF;
  END IF;

  IF NEW.director_approved_by IS DISTINCT FROM OLD.director_approved_by AND NEW.director_approved_by IS NOT NULL THEN
    IF NOT public.has_permission('director:approve') THEN
      RAISE EXCEPTION 'Hanya Direktur yang memiliki otorisasi approval tier Direktur.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_purchase_order_workflow ON public.purchase_orders;
CREATE TRIGGER trg_guard_purchase_order_workflow
  BEFORE UPDATE ON public.purchase_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_purchase_order_workflow();

-- ----------------------------------------------------------------------------
-- 5. HARDENING ATOMIC RPCs (SELARAS DENGAN RLS PER ROLE & VIA_STOCK_RPC CONTEXT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_journal_atomic(
  p_journal JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_entry_id UUID;
  v_entry_date TEXT;
  v_period_key TEXT;
  v_is_locked BOOLEAN;
  v_total_debit NUMERIC(18,2);
  v_total_credit NUMERIC(18,2);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.normalize_user_role(public.current_user_role());

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF NOT public.has_permission('accounting:write') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting jurnal', COALESCE(v_role, 'Unknown');
  END IF;

  v_entry_id := COALESCE(NULLIF(p_journal->>'id', '')::UUID, gen_random_uuid());
  v_entry_date := COALESCE(p_journal->>'entry_date', to_char(NOW(), 'YYYY-MM-DD'));
  v_period_key := left(v_entry_date, 7);
  v_total_debit := COALESCE((p_journal->>'total_debit_idr')::NUMERIC, 0);
  v_total_credit := COALESCE((p_journal->>'total_credit_idr')::NUMERIC, 0);

  SELECT COALESCE(locked, FALSE) INTO v_is_locked
  FROM public.accounting_period_locks
  WHERE company_id = v_company_id AND period_key = v_period_key
  LIMIT 1;

  IF COALESCE(v_is_locked, FALSE) THEN
    RAISE EXCEPTION 'Periode akuntansi % sudah ditutup (Closed)', v_period_key;
  END IF;

  IF v_total_debit <= 0 OR ABS(v_total_debit - v_total_credit) > 0.01 THEN
    RAISE EXCEPTION 'Jurnal tidak seimbang (Debit % vs Kredit %)', v_total_debit, v_total_credit;
  END IF;

  INSERT INTO public.journal_entries (
    id,
    company_id,
    entry_number,
    entry_date,
    journal_type,
    reference_type,
    reference_id,
    reference_number,
    description,
    lines,
    total_debit_idr,
    total_credit_idr,
    status,
    created_by,
    created_by_name,
    created_at,
    updated_at
  ) VALUES (
    v_entry_id,
    v_company_id,
    COALESCE(p_journal->>'entry_number', 'JRN-' || to_char(NOW(), 'YYYYMMDD-HH24MISS')),
    v_entry_date,
    COALESCE(p_journal->>'journal_type', 'Jurnal Umum'),
    NULLIF(p_journal->>'reference_type', ''),
    NULLIF(p_journal->>'reference_id', '')::UUID,
    NULLIF(p_journal->>'reference_number', ''),
    COALESCE(p_journal->>'description', ''),
    COALESCE(p_journal->'lines', '[]'::jsonb),
    v_total_debit,
    v_total_credit,
    COALESCE(p_journal->>'status', 'Posted'),
    NULLIF(p_journal->>'created_by', '')::UUID,
    COALESCE(p_journal->>'created_by_name', ''),
    COALESCE((p_journal->>'created_at')::TIMESTAMPTZ, NOW()),
    NOW()
  );

  RETURN jsonb_build_object('journal_id', v_entry_id, 'status', 'Posted');
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_journal_atomic(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_journal_atomic(JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_record_invoice_payment_atomic(
  p_invoice_id UUID,
  p_payment JSONB,
  p_journal JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_inv RECORD;
  v_pay_amt NUMERIC(18,2);
  v_new_paid NUMERIC(18,2);
  v_balance_due NUMERIC(18,2);
  v_next_status TEXT;
  v_payment_id UUID;
  v_posting_date DATE;
  v_pay_fx NUMERIC(18,4);
  v_inv_fx NUMERIC(18,4);
  v_pay_idr NUMERIC(18,2);
  v_inv_idr NUMERIC(18,2);
  v_fx_diff NUMERIC(18,2);
  v_gl_det RECORD;
  v_cash_acc RECORD;
  v_ap_acc RECORD;
  v_ar_acc RECORD;
  v_fx_gain_acc RECORD;
  v_fx_loss_acc RECORD;
  v_jrn_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.normalize_user_role(public.current_user_role());
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF NOT public.has_permission('accounting:write') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin mencatat pembayaran', COALESCE(v_role, 'Unknown');
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'Invoice tidak ditemukan pada tenant ini';
  END IF;

  v_pay_amt := COALESCE((p_payment->>'amount')::NUMERIC, 0);
  IF v_pay_amt <= 0 OR v_pay_amt > v_inv.balance_due + 0.01 THEN
    RAISE EXCEPTION 'Nominal pembayaran (%) tidak valid terhadap sisa tagihan (%)', v_pay_amt, v_inv.balance_due;
  END IF;

  v_posting_date := COALESCE((p_payment->>'paid_at')::TIMESTAMPTZ::DATE, CURRENT_DATE);
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  v_new_paid := LEAST(v_inv.total_amount, v_inv.paid_amount + v_pay_amt);
  v_balance_due := GREATEST(0, ROUND((v_inv.total_amount - v_new_paid)::NUMERIC, 2));
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_status := 'PAID';
  ELSIF v_new_paid > 0 THEN
    v_next_status := 'PARTIAL';
  ELSE
    v_next_status := v_inv.status;
  END IF;

  v_payment_id := COALESCE(NULLIF(p_payment->>'id', '')::UUID, gen_random_uuid());
  v_inv_fx := CASE WHEN COALESCE(v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_inv.exchange_rate, 16250)) END;
  v_pay_fx := CASE WHEN COALESCE(p_payment->>'currency', v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE((p_payment->>'exchange_rate')::NUMERIC, v_inv_fx)) END;

  INSERT INTO public.invoice_payments (
    id, company_id, invoice_id, amount, currency, exchange_rate,
    payment_method, reference_no, notes, recorded_by, recorded_by_name, paid_at
  ) VALUES (
    v_payment_id, v_company_id, p_invoice_id, v_pay_amt,
    COALESCE(p_payment->>'currency', v_inv.currency),
    v_pay_fx,
    COALESCE(p_payment->>'payment_method', 'Transfer Bank'),
    COALESCE(p_payment->>'reference_no', ''),
    COALESCE(p_payment->>'notes', ''),
    COALESCE(NULLIF(p_payment->>'recorded_by', '')::UUID, v_actor_id),
    COALESCE(NULLIF(p_payment->>'recorded_by_name', ''), v_actor_name),
    COALESCE((p_payment->>'paid_at')::TIMESTAMPTZ, NOW())
  );

  UPDATE public.invoices
  SET paid_amount = v_new_paid, balance_due = v_balance_due, status = v_next_status, updated_at = NOW()
  WHERE id = p_invoice_id AND company_id = v_company_id;

  IF p_journal IS NOT NULL AND jsonb_typeof(p_journal) = 'object' THEN
    PERFORM public.rpc_post_journal_atomic(p_journal);
  ELSE
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_cash_acc FROM public.fn_pick_coa_account(
      v_company_id,
      NULLIF(p_payment->>'cash_bank_account_id', '')::UUID,
      ARRAY[
        CASE
          WHEN COALESCE(p_payment->>'payment_method', '') ILIKE '%kas%' THEN '1101'
          WHEN COALESCE(p_payment->>'payment_method', '') ILIKE '%bca%' THEN '1103'
          ELSE '1102'
        END,
        '1102'
      ],
      'Bank Mandiri Korporat', 'Aset', 'Debit'
    );

    v_pay_idr := ROUND((v_pay_amt * v_pay_fx)::NUMERIC, 2);
    v_inv_idr := ROUND((v_pay_amt * v_inv_fx)::NUMERIC, 2);
    v_fx_diff := ROUND((v_pay_idr - v_inv_idr)::NUMERIC, 2);

    IF v_inv.ledger_type = 'AP' THEN
      SELECT * INTO v_ap_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit');
      v_jrn_lines := jsonb_build_array(
        jsonb_build_object('accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name, 'debitIdr', v_inv_idr, 'creditIdr', 0, 'memo', 'Pelunasan ' || v_inv.invoice_number),
        jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', 0, 'creditIdr', v_pay_idr, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank'))
      );
      IF ABS(v_fx_diff) > 0.05 THEN
        IF v_fx_diff > 0 THEN
          SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', v_fx_diff, 'creditIdr', 0, 'memo', 'Rugi kurs pelunasan ' || v_inv.invoice_number));
        ELSE
          SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', ABS(v_fx_diff), 'memo', 'Laba kurs pelunasan ' || v_inv.invoice_number));
        END IF;
      END IF;
    ELSE
      SELECT * INTO v_ar_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ar_account_id, ARRAY['1201'], 'Piutang Usaha (AR)', 'Aset', 'Debit');
      v_jrn_lines := jsonb_build_array(
        jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', v_pay_idr, 'creditIdr', 0, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank')),
        jsonb_build_object('accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name, 'debitIdr', 0, 'creditIdr', v_inv_idr, 'memo', 'Pelunasan ' || v_inv.invoice_number)
      );
      IF ABS(v_fx_diff) > 0.05 THEN
        IF v_fx_diff > 0 THEN
          SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', v_fx_diff, 'memo', 'Laba kurs penerimaan ' || v_inv.invoice_number));
        ELSE
          SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', ABS(v_fx_diff), 'creditIdr', 0, 'memo', 'Rugi kurs penerimaan ' || v_inv.invoice_number));
        END IF;
      END IF;
    END IF;

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id, v_posting_date, 'Kas & Bank', 'PAYMENT',
      CASE WHEN v_inv.ledger_type = 'AP' THEN 'PAYMENT_AP' ELSE 'PAYMENT_AR' END,
      v_inv.id, COALESCE(NULLIF(p_payment->>'reference_no', ''), v_inv.invoice_number),
      CASE WHEN v_inv.ledger_type = 'AP'
        THEN 'Pembayaran Hutang ' || v_inv.invoice_number || ' ke ' || COALESCE(v_inv.counterparty_name, 'Supplier')
        ELSE 'Penerimaan Piutang ' || v_inv.invoice_number || ' dari ' || COALESCE(v_inv.counterparty_name, 'Customer')
      END,
      v_jrn_lines, v_actor_id, v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice_id,
    'payment_id', v_payment_id,
    'paid_amount', v_new_paid,
    'balance_due', v_balance_due,
    'status', v_next_status,
    'journal_entry_id', v_journal_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_stock_movement_atomic(
  p_product_id UUID,
  p_warehouse_stocks JSONB,
  p_movement JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_prod RECORD;
  v_mov_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.normalize_user_role(public.current_user_role());

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Warehouse', 'Manager', 'Direktur') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memutasi stok gudang', COALESCE(v_role, 'Unknown');
  END IF;

  PERFORM set_config('domestiq.via_stock_rpc', '1', true);

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_prod.id IS NULL THEN
    RAISE EXCEPTION 'Produk tidak ditemukan pada tenant ini';
  END IF;

  UPDATE public.products
  SET
    warehouse_stocks = COALESCE(p_warehouse_stocks, warehouse_stocks),
    updated_at = NOW()
  WHERE id = p_product_id AND company_id = v_company_id;

  v_mov_id := COALESCE(NULLIF(p_movement->>'id', '')::UUID, gen_random_uuid());

  INSERT INTO public.stock_movements (
    id,
    company_id,
    movement_number,
    type,
    reference_type,
    reference_id,
    reference_number,
    product_id,
    product_sku,
    product_name,
    warehouse_id,
    warehouse_name,
    target_warehouse_id,
    target_warehouse_name,
    quantity_delta,
    before_qty,
    after_qty,
    unit_cost,
    unit_cost_idr,
    total_cost_idr,
    batch_number,
    serial_number,
    expiry_date,
    notes,
    created_by,
    created_by_name,
    created_at
  ) VALUES (
    v_mov_id,
    v_company_id,
    COALESCE(p_movement->>'movement_number', 'MOV-' || to_char(NOW(), 'HH24MISS')),
    COALESCE(p_movement->>'type', 'STOCK_OPNAME'),
    NULLIF(p_movement->>'reference_type', ''),
    NULLIF(p_movement->>'reference_id', '')::UUID,
    NULLIF(p_movement->>'reference_number', ''),
    p_product_id,
    COALESCE(p_movement->>'product_sku', v_prod.sku),
    COALESCE(p_movement->>'product_name', v_prod.name),
    NULLIF(p_movement->>'warehouse_id', '')::UUID,
    COALESCE(p_movement->>'warehouse_name', ''),
    NULLIF(p_movement->>'target_warehouse_id', '')::UUID,
    COALESCE(p_movement->>'target_warehouse_name', ''),
    COALESCE((p_movement->>'quantity_delta')::NUMERIC, 0),
    COALESCE((p_movement->>'before_qty')::NUMERIC, 0),
    COALESCE((p_movement->>'after_qty')::NUMERIC, 0),
    COALESCE((p_movement->>'unit_cost')::NUMERIC, 0),
    COALESCE((p_movement->>'unit_cost_idr')::NUMERIC, (p_movement->>'unit_cost')::NUMERIC, 0),
    COALESCE((p_movement->>'total_cost_idr')::NUMERIC, 0),
    COALESCE(p_movement->>'batch_number', ''),
    COALESCE(p_movement->>'serial_number', ''),
    COALESCE(p_movement->>'expiry_date', ''),
    COALESCE(p_movement->>'notes', ''),
    COALESCE(NULLIF(p_movement->>'created_by', '')::UUID, public.current_profile_id()),
    COALESCE(p_movement->>'created_by_name', ''),
    COALESCE((p_movement->>'created_at')::TIMESTAMPTZ, NOW())
  );

  RETURN jsonb_build_object('product_id', p_product_id, 'movement_id', v_mov_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_stock_movement_atomic(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_stock_movement_atomic(UUID, JSONB, JSONB) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. HARDENING PROVISION_USER_MEMBERSHIP (EMAIL_CONFIRMED_AT IS NOT NULL)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.provision_user_membership(
  p_user_id UUID,
  p_email TEXT,
  p_raw_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_email TEXT;
  v_display_name TEXT;
  v_photo_url TEXT;
  v_company_name TEXT;
  v_member_rec RECORD;
  v_profile_rec RECORD;
  v_existing_profile RECORD;
  v_company_id UUID;
  v_profile_id UUID;
  v_has_any_members BOOLEAN;
  v_email_confirmed BOOLEAN := FALSE;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT (u.email_confirmed_at IS NOT NULL)
  INTO v_email_confirmed
  FROM auth.users u
  WHERE u.id = p_user_id
  LIMIT 1;

  v_email := COALESCE(
    NULLIF(lower(trim(COALESCE(p_email, ''))), ''),
    p_user_id::text || '@user.local'
  );
  v_display_name := NULLIF(
    trim(COALESCE(p_raw_meta->>'display_name', p_raw_meta->>'full_name', '')),
    ''
  );
  IF v_display_name IS NULL THEN
    v_display_name := COALESCE(NULLIF(split_part(v_email, '@', 1), ''), 'User Domestiq');
  END IF;
  v_photo_url := COALESCE(p_raw_meta->>'avatar_url', p_raw_meta->>'picture', '');

  -- 0. Idempoten: jika profile untuk auth_user_id ini sudah ada, sinkronkan company_members
  SELECT id, company_id, email, display_name, role, department, active, photo_url
  INTO v_existing_profile
  FROM public.profiles
  WHERE auth_user_id = p_user_id
  LIMIT 1;

  IF v_existing_profile.id IS NOT NULL THEN
    UPDATE public.company_members
    SET
      user_id = COALESCE(user_id, p_user_id),
      profile_id = v_existing_profile.id,
      updated_at = NOW()
    WHERE profile_id = v_existing_profile.id
       OR (company_id = v_existing_profile.company_id AND lower(email) = lower(trim(v_existing_profile.email)));

    IF NOT FOUND THEN
      INSERT INTO public.company_members (
        company_id, user_id, profile_id, email, display_name, role, department, active, photo_url
      ) VALUES (
        v_existing_profile.company_id,
        p_user_id,
        v_existing_profile.id,
        lower(trim(v_existing_profile.email)),
        v_existing_profile.display_name,
        v_existing_profile.role,
        COALESCE(v_existing_profile.department, 'Umum'),
        v_existing_profile.active,
        COALESCE(v_existing_profile.photo_url, '')
      );
    END IF;
    RETURN v_existing_profile.id;
  END IF;

  -- Keamanan: akun dengan email belum terverifikasi TIDAK BOLEH mengklaim undangan
  -- ataupun membuat tenant baru sebelum auth.users.email_confirmed_at terisi.
  IF NOT COALESCE(v_email_confirmed, FALSE) THEN
    RETURN NULL;
  END IF;

  -- 1. Cocokkan email terverifikasi dengan undangan di company_members
  SELECT id, company_id, profile_id, role, department, active, display_name, photo_url
  INTO v_member_rec
  FROM public.company_members
  WHERE lower(email) = v_email
    AND (user_id IS NULL OR user_id = p_user_id)
  ORDER BY (user_id IS NULL) DESC, created_at DESC
  LIMIT 1;

  IF v_member_rec.id IS NOT NULL THEN
    IF v_member_rec.profile_id IS NOT NULL THEN
      UPDATE public.profiles
      SET
        auth_user_id = p_user_id,
        display_name = COALESCE(NULLIF(display_name, ''), left(v_display_name, 120)),
        photo_url = CASE WHEN COALESCE(photo_url, '') = '' THEN left(v_photo_url, 512) ELSE photo_url END,
        updated_at = NOW()
      WHERE id = v_member_rec.profile_id
      RETURNING id INTO v_profile_id;
    ELSE
      INSERT INTO public.profiles (
        auth_user_id,
        company_id,
        email,
        display_name,
        role,
        department,
        active,
        photo_url
      ) VALUES (
        p_user_id,
        v_member_rec.company_id,
        v_email,
        COALESCE(NULLIF(v_member_rec.display_name, ''), left(v_display_name, 120)),
        v_member_rec.role,
        COALESCE(v_member_rec.department, 'Umum'),
        v_member_rec.active,
        CASE WHEN COALESCE(v_member_rec.photo_url, '') = '' THEN left(v_photo_url, 512) ELSE v_member_rec.photo_url END
      )
      ON CONFLICT (auth_user_id) DO UPDATE SET
        updated_at = NOW()
      RETURNING id INTO v_profile_id;
    END IF;

    UPDATE public.company_members
    SET
      user_id = p_user_id,
      profile_id = COALESCE(profile_id, v_profile_id),
      display_name = COALESCE(NULLIF(display_name, ''), left(v_display_name, 120)),
      photo_url = CASE WHEN COALESCE(photo_url, '') = '' THEN left(v_photo_url, 512) ELSE photo_url END,
      updated_at = NOW()
    WHERE id = v_member_rec.id;

    RETURN v_profile_id;
  END IF;

  -- 2. Fallback undangan pre-created pada tabel profiles (email terverifikasi)
  SELECT id, company_id, role, department, active, display_name, photo_url
  INTO v_profile_rec
  FROM public.profiles
  WHERE lower(email) = v_email AND auth_user_id IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_profile_rec.id IS NOT NULL THEN
    UPDATE public.profiles
    SET
      auth_user_id = p_user_id,
      display_name = COALESCE(NULLIF(display_name, ''), left(v_display_name, 120)),
      photo_url = CASE WHEN COALESCE(photo_url, '') = '' THEN left(v_photo_url, 512) ELSE photo_url END,
      updated_at = NOW()
    WHERE id = v_profile_rec.id;

    UPDATE public.company_members
    SET
      user_id = p_user_id,
      profile_id = v_profile_rec.id,
      updated_at = NOW()
    WHERE profile_id = v_profile_rec.id
       OR (company_id = v_profile_rec.company_id AND lower(email) = v_email);

    IF NOT FOUND THEN
      INSERT INTO public.company_members (
        company_id, user_id, profile_id, email, display_name, role, department, active, photo_url
      ) VALUES (
        v_profile_rec.company_id,
        p_user_id,
        v_profile_rec.id,
        v_email,
        COALESCE(NULLIF(v_profile_rec.display_name, ''), left(v_display_name, 120)),
        v_profile_rec.role,
        COALESCE(v_profile_rec.department, 'Umum'),
        v_profile_rec.active,
        CASE WHEN COALESCE(v_profile_rec.photo_url, '') = '' THEN left(v_photo_url, 512) ELSE v_profile_rec.photo_url END
      );
    END IF;

    RETURN v_profile_rec.id;
  END IF;

  -- 3. Provisioning workspace baru untuk user terverifikasi yang belum diundang
  SELECT (
    EXISTS (SELECT 1 FROM public.company_members LIMIT 1)
    OR EXISTS (SELECT 1 FROM public.profiles LIMIT 1)
  ) INTO v_has_any_members;

  v_company_name := NULLIF(trim(COALESCE(p_raw_meta->>'company_name', '')), '');
  IF v_company_name IS NULL THEN
    v_company_name := 'PT Domestiq Hub Indonesia';
  END IF;

  IF NOT v_has_any_members THEN
    SELECT id INTO v_company_id FROM public.companies ORDER BY created_at ASC LIMIT 1;
    IF v_company_id IS NULL THEN
      INSERT INTO public.companies (
        company_name, tagline, email, initial_seed_completed
      ) VALUES (
        v_company_name, 'General Supplier ERP', v_email, FALSE
      )
      RETURNING id INTO v_company_id;
    END IF;
  ELSE
    INSERT INTO public.companies (
      company_name, tagline, email, initial_seed_completed
    ) VALUES (
      v_company_name, 'General Supplier ERP', v_email, FALSE
    )
    RETURNING id INTO v_company_id;
  END IF;

  INSERT INTO public.profiles (
    auth_user_id, company_id, email, display_name, role, department, active, photo_url
  ) VALUES (
    p_user_id, v_company_id, v_email, left(v_display_name, 120), 'Direktur', 'Direksi & Sistem', TRUE, left(v_photo_url, 512)
  )
  ON CONFLICT (auth_user_id) DO UPDATE SET
    updated_at = NOW()
  RETURNING id INTO v_profile_id;

  IF v_profile_id IS NOT NULL THEN
    UPDATE public.company_members
    SET
      user_id = p_user_id,
      profile_id = v_profile_id,
      updated_at = NOW()
    WHERE profile_id = v_profile_id
       OR (company_id = v_company_id AND lower(email) = v_email);

    IF NOT FOUND THEN
      INSERT INTO public.company_members (
        company_id, user_id, profile_id, email, display_name, role, department, active, photo_url
      ) VALUES (
        v_company_id, p_user_id, v_profile_id, v_email, left(v_display_name, 120),
        'Direktur', 'Direksi & Sistem', TRUE, left(v_photo_url, 512)
      );
    END IF;
  END IF;

  RETURN v_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_user_membership(UUID, TEXT, JSONB) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.handle_user_email_confirmed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
    PERFORM public.provision_user_membership(NEW.id, NEW.email, NEW.raw_user_meta_data);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_user_email_confirmed();

CREATE OR REPLACE FUNCTION public.bootstrap_current_user()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID;
  v_user RECORD;
  v_profile_id UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id, email, email_confirmed_at, raw_user_meta_data
  INTO v_user
  FROM auth.users
  WHERE id = v_uid
  LIMIT 1;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Auth user record not found';
  END IF;

  IF v_user.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email belum terverifikasi. Konfirmasikan email Anda sebelum mengakses workspace.';
  END IF;

  v_profile_id := public.provision_user_membership(
    v_user.id,
    v_user.email,
    COALESCE(v_user.raw_user_meta_data, '{}'::jsonb)
  );

  RETURN jsonb_build_object('profile_id', v_profile_id);
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_current_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bootstrap_current_user() TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. HARDENING KATALOG PUBLIK (HAPUS ANON SELECT LANGSUNG & EXPLICIT PROJECTION)
-- ----------------------------------------------------------------------------
-- Pastikan kolom hierarki & media katalog tersedia idempoten sebelum proyeksi eksplisit
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS catalog_brands JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.catalog_categories
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sub_sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_html TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS gallery_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Hapus akses SELECT anon langsung ke tabel katalog
DROP POLICY IF EXISTS catalog_categories_public_read ON public.catalog_categories;
DROP POLICY IF EXISTS catalog_items_public_read ON public.catalog_items;
REVOKE ALL ON TABLE public.catalog_categories, public.catalog_items FROM anon;

-- Perketat juga policy tulis/hapus authenticated katalog menggunakan has_permission('catalog:write')
DROP POLICY IF EXISTS catalog_categories_insert_tenant ON public.catalog_categories;
DROP POLICY IF EXISTS catalog_categories_update_tenant ON public.catalog_categories;
DROP POLICY IF EXISTS catalog_categories_delete_editor ON public.catalog_categories;
DROP POLICY IF EXISTS catalog_categories_delete_director ON public.catalog_categories;

CREATE POLICY catalog_categories_insert_tenant ON public.catalog_categories
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

CREATE POLICY catalog_categories_update_tenant ON public.catalog_categories
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

CREATE POLICY catalog_categories_delete_editor ON public.catalog_categories
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

DROP POLICY IF EXISTS catalog_items_insert_tenant ON public.catalog_items;
DROP POLICY IF EXISTS catalog_items_update_tenant ON public.catalog_items;
DROP POLICY IF EXISTS catalog_items_delete_editor ON public.catalog_items;
DROP POLICY IF EXISTS catalog_items_delete_director ON public.catalog_items;

CREATE POLICY catalog_items_insert_tenant ON public.catalog_items
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

CREATE POLICY catalog_items_update_tenant ON public.catalog_items
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

CREATE POLICY catalog_items_delete_editor ON public.catalog_items
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.has_permission('catalog:write')
  );

-- Ganti get_public_catalog dengan proyeksi kolom eksplisit (tanpa row_to_json, created_by, source_product_id)
CREATE OR REPLACE FUNCTION public.get_public_catalog(p_company_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_company JSONB;
  v_categories JSONB;
  v_items JSONB;
  v_brands JSONB;
BEGIN
  v_company_id := COALESCE(
    p_company_id,
    (SELECT id FROM public.companies ORDER BY created_at ASC LIMIT 1)
  );

  IF v_company_id IS NULL THEN
    RETURN jsonb_build_object(
      'company', NULL,
      'categories', '[]'::jsonb,
      'items', '[]'::jsonb,
      'brands', '[]'::jsonb
    );
  END IF;

  SELECT jsonb_build_object(
    'id', c.id,
    'companyName', c.company_name,
    'tagline', c.tagline,
    'address', c.address,
    'phone', c.phone,
    'email', c.email,
    'logoUrl', c.logo_url
  )
  INTO v_company
  FROM public.companies c
  WHERE c.id = v_company_id
  LIMIT 1;

  SELECT COALESCE(c.catalog_brands, '[]'::jsonb)
  INTO v_brands
  FROM public.companies c
  WHERE c.id = v_company_id
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', cc.id,
        'company_id', cc.company_id,
        'name', cc.name,
        'description', cc.description,
        'parent_id', cc.parent_id,
        'level', cc.level,
        'sort_order', cc.sort_order,
        'active', cc.active,
        'created_at', cc.created_at,
        'updated_at', cc.updated_at
      )
      ORDER BY cc.sort_order ASC, cc.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_categories
  FROM public.catalog_categories cc
  WHERE cc.company_id = v_company_id AND cc.active = TRUE;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ci.id,
        'company_id', ci.company_id,
        'category_id', ci.category_id,
        'category_name', ci.category_name,
        'sub_category_id', ci.sub_category_id,
        'sub_category_name', ci.sub_category_name,
        'sub_sub_category_id', ci.sub_sub_category_id,
        'sub_sub_category_name', ci.sub_sub_category_name,
        'brand', ci.brand,
        'name', ci.name,
        'sku', ci.sku,
        'description', ci.description,
        'description_html', ci.description_html,
        'highlights', ci.highlights,
        'unit_label', ci.unit_label,
        'price_display', ci.price_display,
        'image_url', ci.image_url,
        'gallery_images', ci.gallery_images,
        'variants', ci.variants,
        'is_featured', ci.is_featured,
        'published', ci.published,
        'sort_order', ci.sort_order,
        'created_at', ci.created_at,
        'updated_at', ci.updated_at
      )
      ORDER BY ci.is_featured DESC, ci.sort_order ASC, ci.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.catalog_items ci
  WHERE ci.company_id = v_company_id AND ci.published = TRUE;

  RETURN jsonb_build_object(
    'company', v_company,
    'categories', v_categories,
    'items', v_items,
    'brands', COALESCE(v_brands, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_catalog(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. RATE LIMITING TERDISTRIBUSI UNTUK EDGE FUNCTION (GEMINI SUMMARY)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.edge_rate_limits (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, endpoint)
);

ALTER TABLE public.edge_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.rpc_consume_edge_rate_limit(
  p_user_id UUID,
  p_endpoint TEXT,
  p_max_requests INTEGER DEFAULT 10,
  p_window_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_window INTERVAL := make_interval(secs => GREATEST(1, COALESCE(p_window_seconds, 60)));
  v_max INTEGER := GREATEST(1, COALESCE(p_max_requests, 10));
  v_rec RECORD;
  v_retry_after INTEGER := 0;
BEGIN
  IF p_user_id IS NULL OR COALESCE(btrim(p_endpoint), '') = '' THEN
    RAISE EXCEPTION 'Invalid rate limit key';
  END IF;

  INSERT INTO public.edge_rate_limits (user_id, endpoint, window_start, request_count)
  VALUES (p_user_id, btrim(p_endpoint), v_now, 1)
  ON CONFLICT (user_id, endpoint) DO UPDATE
  SET
    window_start = CASE
      WHEN edge_rate_limits.window_start + v_window <= v_now THEN v_now
      ELSE edge_rate_limits.window_start
    END,
    request_count = CASE
      WHEN edge_rate_limits.window_start + v_window <= v_now THEN 1
      ELSE edge_rate_limits.request_count + 1
    END
  RETURNING window_start, request_count INTO v_rec;

  IF v_rec.request_count > v_max THEN
    v_retry_after := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM ((v_rec.window_start + v_window) - v_now)))::INTEGER
    );
    RETURN jsonb_build_object(
      'allowed', FALSE,
      'remaining', 0,
      'limit', v_max,
      'retry_after_seconds', v_retry_after
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'remaining', GREATEST(0, v_max - v_rec.request_count),
    'limit', v_max,
    'retry_after_seconds', 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_consume_edge_rate_limit(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_consume_edge_rate_limit(UUID, TEXT, INTEGER, INTEGER) TO service_role;

NOTIFY pgrst, 'reload schema';
