-- ============================================================================
-- DOMESTIQ HUB SYSTEM — ATOMIC TWO-STEP DIRECTOR DATABASE RESET
-- Path: supabase/migrations/20261217000004_atomic_reset.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_reset_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  challenge_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  requested_by_auth_uid UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_reset_challenges_lookup
  ON public.company_reset_challenges(company_id, challenge_token, expires_at);

ALTER TABLE public.company_reset_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_reset_challenges_director_all ON public.company_reset_challenges;
CREATE POLICY company_reset_challenges_director_all
  ON public.company_reset_challenges
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) = 'Direktur'
    AND public.has_permission('master:users')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) = 'Direktur'
    AND public.has_permission('master:users')
  );

CREATE OR REPLACE FUNCTION public.rpc_request_database_reset(
  p_company_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_caller_company UUID;
  v_company_id UUID;
  v_role TEXT;
  v_token UUID := gen_random_uuid();
  v_expires_at TIMESTAMPTZ := NOW() + INTERVAL '10 minutes';
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_caller_company := public.current_company_id();
  v_role := public.normalize_user_role(public.current_user_role());

  IF v_caller_company IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;

  v_company_id := COALESCE(p_company_id, v_caller_company);
  IF v_company_id <> v_caller_company THEN
    RAISE EXCEPTION 'Cross-tenant access denied';
  END IF;

  IF v_role <> 'Direktur' OR NOT public.has_permission('master:users') THEN
    RAISE EXCEPTION 'Hanya Direktur yang berhak meminta token pengosongan database.';
  END IF;

  DELETE FROM public.company_reset_challenges
  WHERE company_id = v_company_id
    AND (expires_at < NOW() OR consumed_at IS NOT NULL);

  INSERT INTO public.company_reset_challenges (
    company_id,
    challenge_token,
    requested_by_auth_uid,
    expires_at
  ) VALUES (
    v_company_id,
    v_token,
    v_uid,
    v_expires_at
  );

  RETURN jsonb_build_object(
    'companyId', v_company_id,
    'challengeToken', v_token,
    'expiresAt', v_expires_at,
    'requiredPhrase', 'KOSONGKAN'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_request_database_reset(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_request_database_reset(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_reset_company_database_atomic(
  p_company_id UUID DEFAULT NULL,
  p_confirmation_phrase TEXT DEFAULT '',
  p_challenge_token UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_caller_company UUID;
  v_company_id UUID;
  v_role TEXT;
  v_actor_profile_id UUID;
  v_challenge RECORD;
  v_media_urls JSONB := '[]'::jsonb;
  v_deleted_rows BIGINT := 0;
  v_step_count BIGINT := 0;
  v_optional_table TEXT;
  v_optional_tables TEXT[] := ARRAY[
    'document_return_items',
    'document_returns',
    'ar_invoices',
    'ap_invoices',
    'delivery_order_items',
    'delivery_orders',
    'goods_receipt_items',
    'goods_receipts',
    'landed_cost_allocations',
    'landed_costs',
    'inventory_cost_layers',
    'mrp_runs',
    'approval_requests',
    'approval_rules',
    'journal_entry_lines',
    'accounting_periods',
    'gl_account_determinations',
    'catalog_items',
    'catalog_categories'
  ];
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_caller_company := public.current_company_id();
  v_role := public.normalize_user_role(public.current_user_role());
  v_actor_profile_id := public.current_profile_id();

  IF v_caller_company IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;

  v_company_id := COALESCE(p_company_id, v_caller_company);
  IF v_company_id <> v_caller_company THEN
    RAISE EXCEPTION 'Cross-tenant access denied';
  END IF;

  IF v_role <> 'Direktur' OR NOT public.has_permission('master:users') THEN
    RAISE EXCEPTION 'Hanya Direktur yang berhak mengosongkan seluruh database.';
  END IF;

  IF upper(btrim(COALESCE(p_confirmation_phrase, ''))) <> 'KOSONGKAN' THEN
    RAISE EXCEPTION 'Frasa konfirmasi tidak valid. Ketik KOSONGKAN untuk melanjutkan.';
  END IF;

  IF p_challenge_token IS NULL THEN
    RAISE EXCEPTION 'Token konfirmasi dua langkah wajib disertakan.';
  END IF;

  SELECT *
  INTO v_challenge
  FROM public.company_reset_challenges
  WHERE company_id = v_company_id
    AND challenge_token = p_challenge_token
    AND requested_by_auth_uid = v_uid
  FOR UPDATE;

  IF NOT FOUND OR v_challenge.id IS NULL THEN
    RAISE EXCEPTION 'Token konfirmasi reset tidak ditemukan atau tidak valid.';
  END IF;
  IF v_challenge.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Token konfirmasi reset sudah pernah digunakan.';
  END IF;
  IF v_challenge.expires_at < NOW() THEN
    RAISE EXCEPTION 'Token konfirmasi reset sudah kedaluwarsa. Minta ulang konfirmasi langkah pertama.';
  END IF;

  UPDATE public.company_reset_challenges
  SET consumed_at = NOW()
  WHERE id = v_challenge.id;

  -- Aktifkan otorisasi transaksi lokal agar trigger immutable/audit hanya lolos di RPC ini
  PERFORM set_config('domestiq.authorized_director_reset', '1', true);

  -- Kumpulkan seluruh URL media Storage sebelum baris tabel dihapus
  WITH media AS (
    SELECT image_url AS url FROM public.products WHERE company_id = v_company_id AND COALESCE(image_url, '') <> ''
    UNION ALL
    SELECT elem::TEXT AS url
    FROM public.products, LATERAL jsonb_array_elements_text(COALESCE(gallery_images, '[]'::jsonb)) AS elem
    WHERE company_id = v_company_id AND elem <> ''
    UNION ALL
    SELECT nib_doc_url FROM public.suppliers WHERE company_id = v_company_id AND COALESCE(nib_doc_url, '') <> ''
    UNION ALL
    SELECT npwp_doc_url FROM public.suppliers WHERE company_id = v_company_id AND COALESCE(npwp_doc_url, '') <> ''
    UNION ALL
    SELECT ktp_director_doc_url FROM public.suppliers WHERE company_id = v_company_id AND COALESCE(ktp_director_doc_url, '') <> ''
    UNION ALL
    SELECT nib_doc_url FROM public.customers WHERE company_id = v_company_id AND COALESCE(nib_doc_url, '') <> ''
    UNION ALL
    SELECT npwp_doc_url FROM public.customers WHERE company_id = v_company_id AND COALESCE(npwp_doc_url, '') <> ''
    UNION ALL
    SELECT elem::TEXT AS url
    FROM public.purchase_orders, LATERAL jsonb_array_elements_text(COALESCE(attachment_urls, '[]'::jsonb)) AS elem
    WHERE company_id = v_company_id AND elem <> ''
    UNION ALL
    SELECT pod_image_url FROM public.sales_orders WHERE company_id = v_company_id AND COALESCE(pod_image_url, '') <> ''
    UNION ALL
    SELECT image_url FROM public.catalog_items WHERE company_id = v_company_id AND COALESCE(image_url, '') <> ''
    UNION ALL
    SELECT elem::TEXT AS url
    FROM public.catalog_items, LATERAL jsonb_array_elements_text(COALESCE(gallery_images, '[]'::jsonb)) AS elem
    WHERE company_id = v_company_id AND elem <> ''
  )
  SELECT COALESCE(jsonb_agg(DISTINCT m.url), '[]'::jsonb)
  INTO v_media_urls
  FROM media m
  WHERE COALESCE(m.url, '') <> '';

  -- 1. Hapus tabel anak/tahapan opsional secara aman dalam urutan child-to-parent
  FOREACH v_optional_table IN ARRAY v_optional_tables
  LOOP
    IF to_regclass(format('public.%I', v_optional_table)) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I WHERE company_id = $1', v_optional_table) USING v_company_id;
      GET DIAGNOSTICS v_step_count = ROW_COUNT;
      v_deleted_rows := v_deleted_rows + v_step_count;
    END IF;
  END LOOP;

  -- 2. Hapus tabel inti ERP dalam urutan child-to-parent secara atomik
  DELETE FROM public.purchase_order_logs WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.invoice_payments WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.purchase_orders WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.invoices WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.sales_orders WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.sales_quotations WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.vendor_rfqs WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.goods_returns WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.inventory_batches WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.accounting_period_locks WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.monthly_budgets WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.stock_movements WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.journal_entries WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.chart_of_accounts WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.products WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.suppliers WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.customers WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.warehouses WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.categories WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.uoms WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.notifications WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  DELETE FROM public.audit_logs WHERE company_id = v_company_id;
  GET DIAGNOSTICS v_step_count = ROW_COUNT; v_deleted_rows := v_deleted_rows + v_step_count;

  -- Tandai initial_seed_completed = TRUE agar seed tidak jalan otomatis setelah reset
  UPDATE public.companies
  SET
    initial_seed_completed = TRUE,
    updated_by = COALESCE(v_actor_profile_id, updated_by),
    updated_at = NOW()
  WHERE id = v_company_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'companyId', v_company_id,
    'deletedRows', v_deleted_rows,
    'mediaUrls', v_media_urls,
    'resetAt', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reset_company_database_atomic(UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_reset_company_database_atomic(UUID, TEXT, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
