-- ============================================================================
-- DOMESTIQ HUB SYSTEM — IMMUTABLE & FIELD AUDIT TRIGGERS (RESET-AWARE)
-- Path: supabase/migrations/20261217000003_immutable_triggers.sql
-- ============================================================================

-- Izinkan DELETE hanya ketika session flag domestiq.authorized_director_reset = '1'
-- yang hanya diset secara internal & transaksi-lokal di rpc_reset_company_database_atomic.

CREATE OR REPLACE FUNCTION public.fn_prevent_mutate_immutable_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('domestiq.authorized_director_reset', true) = '1' THEN
    RETURN OLD;
  END IF;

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
  IF current_setting('domestiq.authorized_director_reset', true) = '1' THEN
    RETURN OLD;
  END IF;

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

CREATE OR REPLACE FUNCTION public.fn_prevent_delete_field_audit_logs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('domestiq.authorized_director_reset', true) = '1' THEN
    RETURN OLD;
  END IF;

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

CREATE OR REPLACE FUNCTION public.fn_capture_field_level_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_json JSONB;
  v_new_json JSONB;
  v_source_json JSONB;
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
  IF current_setting('domestiq.authorized_director_reset', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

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

  v_source_json := COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json, '{}'::jsonb);

  v_target_label := COALESCE(
    NULLIF(v_source_json->>'po_number', ''),
    NULLIF(v_source_json->>'so_number', ''),
    NULLIF(v_source_json->>'grpo_number', ''),
    NULLIF(v_source_json->>'do_number', ''),
    NULLIF(v_source_json->>'invoice_number', ''),
    NULLIF(v_source_json->>'entry_number', ''),
    NULLIF(v_source_json->>'landed_cost_number', ''),
    NULLIF(v_source_json->>'return_number', ''),
    NULLIF(v_source_json->>'sku', ''),
    NULLIF(v_source_json->>'code', ''),
    NULLIF(v_source_json->>'name', ''),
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

NOTIFY pgrst, 'reload schema';
