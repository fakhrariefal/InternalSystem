-- ============================================================================
-- DOMESTIQ HUB SYSTEM — ATOMIC POSTGRESQL RPC TRANSACTIONS
-- Path: supabase/migrations/20261129000001_atomic_erp_rpcs.sql
-- Menyediakan operasi all-or-nothing lintas tabel untuk:
--   1. rpc_post_journal_atomic (Posting jurnal seimbang + validasi periode)
--   2. rpc_record_invoice_payment_atomic (Update invoice + log pembayaran + GL atomik)
--   3. rpc_stock_movement_atomic (Update stok gudang + catatan mutasi stok atomik)
-- ============================================================================

-- 1. ATOMIC JOURNAL POSTING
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
  v_role := public.current_user_role();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role IN ('Viewer', 'Angel Investor') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting jurnal', v_role;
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

-- 2. ATOMIC INVOICE PAYMENT + GL JOURNAL POSTING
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
  v_inv RECORD;
  v_pay_amt NUMERIC(18,2);
  v_new_paid NUMERIC(18,2);
  v_balance_due NUMERIC(18,2);
  v_next_status TEXT;
  v_payment_id UUID;
  v_period_key TEXT;
  v_is_locked BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role IN ('Viewer', 'Angel Investor') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin mencatat pembayaran', v_role;
  END IF;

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

  v_period_key := left(COALESCE(p_payment->>'paid_at', to_char(NOW(), 'YYYY-MM-DD')), 7);
  SELECT COALESCE(locked, FALSE) INTO v_is_locked
  FROM public.accounting_period_locks
  WHERE company_id = v_company_id AND period_key = v_period_key
  LIMIT 1;
  IF COALESCE(v_is_locked, FALSE) THEN
    RAISE EXCEPTION 'Periode akuntansi % sudah ditutup (Closed)', v_period_key;
  END IF;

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

  INSERT INTO public.invoice_payments (
    id,
    company_id,
    invoice_id,
    amount,
    currency,
    exchange_rate,
    payment_method,
    reference_no,
    notes,
    recorded_by,
    recorded_by_name,
    paid_at
  ) VALUES (
    v_payment_id,
    v_company_id,
    p_invoice_id,
    v_pay_amt,
    COALESCE(p_payment->>'currency', v_inv.currency),
    COALESCE((p_payment->>'exchange_rate')::NUMERIC, v_inv.exchange_rate, 16250),
    COALESCE(p_payment->>'payment_method', 'Transfer Bank'),
    COALESCE(p_payment->>'reference_no', ''),
    COALESCE(p_payment->>'notes', ''),
    NULLIF(p_payment->>'recorded_by', '')::UUID,
    COALESCE(p_payment->>'recorded_by_name', ''),
    COALESCE((p_payment->>'paid_at')::TIMESTAMPTZ, NOW())
  );

  UPDATE public.invoices
  SET
    paid_amount = v_new_paid,
    balance_due = v_balance_due,
    status = v_next_status,
    updated_at = NOW()
  WHERE id = p_invoice_id AND company_id = v_company_id;

  IF p_journal IS NOT NULL AND jsonb_typeof(p_journal) = 'object' THEN
    PERFORM public.rpc_post_journal_atomic(p_journal);
  END IF;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice_id,
    'payment_id', v_payment_id,
    'paid_amount', v_new_paid,
    'balance_due', v_balance_due,
    'status', v_next_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) TO authenticated;

-- 3. ATOMIC STOCK MOVEMENT + WAREHOUSE STOCK UPDATE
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
  v_role := public.current_user_role();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role IN ('Viewer', 'Angel Investor') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memutasi stok gudang', v_role;
  END IF;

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
    COALESCE(p_movement->>'notes', ''),
    NULLIF(p_movement->>'created_by', '')::UUID,
    COALESCE(p_movement->>'created_by_name', ''),
    COALESCE((p_movement->>'created_at')::TIMESTAMPTZ, NOW())
  );

  RETURN jsonb_build_object('product_id', p_product_id, 'movement_id', v_mov_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_stock_movement_atomic(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_stock_movement_atomic(UUID, JSONB, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
