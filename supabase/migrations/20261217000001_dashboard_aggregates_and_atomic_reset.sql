-- ============================================================================
-- DOMESTIQ HUB SYSTEM — SERVER-SIDE EXECUTIVE AGGREGATES & ATOMIC DIRECTOR RESET
-- Path: supabase/migrations/20261217000001_dashboard_aggregates_and_atomic_reset.sql
--
-- Cakupan:
--   1. SQL Views (security_invoker = true):
--      - public.v_executive_inventory_valuation
--      - public.v_executive_invoice_aging
--   2. SQL RPC Agregat Eksekutif:
--      - public.rpc_get_executive_summary(p_company_id, p_start_date, p_end_date)
--        Menghitung pendapatan, laba kotor, laba bersih, kas & bank, nilai persediaan,
--        AR/AP aging, neraca, performa bulanan, kontribusi top partner/kategori,
--        serta PO/SO outstanding dari seluruh database (bebas limit 250 baris).
--   3. Reset Database Total Atomik Khusus Direktur (Konfirmasi 2 Langkah):
--      - Tabel challenge token sekali pakai public.company_reset_challenges
--      - RPC Step 1: public.rpc_request_database_reset(p_company_id)
--      - RPC Step 2: public.rpc_reset_company_database_atomic(p_company_id, p_confirmation_phrase, p_challenge_token)
--      - Pembaruan trigger proteksi delete/audit agar hanya mengizinkan DELETE
--        di dalam sesi transaksi resmi `domestiq.authorized_director_reset = '1'`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SQL VIEWS UNTUK VALUASI PERSEDIAAN & AGING AR/AP FULL DATABASE
-- ----------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_executive_inventory_valuation
WITH (security_invoker = true)
AS
SELECT
  p.company_id,
  p.id AS product_id,
  p.sku,
  p.name AS product_name,
  COALESCE(
    p.catalog_category_id::TEXT,
    p.category_id::TEXT,
    NULLIF(lower(btrim(p.category_name)), ''),
    'other'
  ) AS category_key,
  COALESCE(NULLIF(btrim(p.category_name), ''), p.category_id::TEXT, 'Lainnya') AS category_name,
  p.uom_code,
  p.currency,
  p.buy_price,
  p.min_stock,
  p.is_service,
  COALESCE(p.stock_policy, 'STOCKED') AS stock_policy,
  p.active,
  CASE
    WHEN p.is_service THEN 0::NUMERIC
    ELSE COALESCE(ws.total_qty, 0::NUMERIC)
  END AS total_qty,
  CASE
    WHEN p.currency = 'USD'
      THEN ROUND(p.buy_price * GREATEST(1, COALESCE(NULLIF(c.default_exchange_rate_usd_idr, 0), 16000)))
    ELSE ROUND(p.buy_price)
  END AS unit_cost_idr,
  CASE
    WHEN p.is_service THEN 0::NUMERIC
    ELSE COALESCE(ws.total_qty, 0::NUMERIC) * CASE
      WHEN p.currency = 'USD'
        THEN ROUND(p.buy_price * GREATEST(1, COALESCE(NULLIF(c.default_exchange_rate_usd_idr, 0), 16000)))
      ELSE ROUND(p.buy_price)
    END
  END AS stock_value_idr,
  (
    p.active = TRUE
    AND p.is_service = FALSE
    AND COALESCE(p.stock_policy, 'STOCKED') <> 'NON_STOCK'
    AND COALESCE(ws.total_qty, 0::NUMERIC) <= COALESCE(p.min_stock, 0::NUMERIC)
  ) AS is_low_stock
FROM public.products p
JOIN public.companies c ON c.id = p.company_id
LEFT JOIN LATERAL (
  SELECT COALESCE(SUM(
    CASE
      WHEN kv.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN kv.value::NUMERIC
      ELSE 0::NUMERIC
    END
  ), 0::NUMERIC) AS total_qty
  FROM jsonb_each_text(COALESCE(p.warehouse_stocks, '{}'::jsonb)) AS kv(key, value)
) ws ON TRUE;

REVOKE ALL ON public.v_executive_inventory_valuation FROM PUBLIC;
GRANT SELECT ON public.v_executive_inventory_valuation TO authenticated;

CREATE OR REPLACE VIEW public.v_executive_invoice_aging
WITH (security_invoker = true)
AS
WITH normalized AS (
  SELECT
    i.id,
    i.company_id,
    i.invoice_number,
    i.ledger_type,
    i.counterparty_id,
    i.counterparty_name,
    i.currency,
    i.exchange_rate,
    i.total_amount,
    i.paid_amount,
    i.balance_due,
    i.status,
    i.issue_date,
    i.due_date,
    CASE
      WHEN COALESCE(i.due_date, '') ~ '^\d{4}-\d{2}-\d{2}'
        THEN (CURRENT_DATE - LEFT(i.due_date, 10)::DATE)
      ELSE 0
    END AS days_past_due,
    ROUND(
      i.balance_due * CASE
        WHEN i.currency = 'USD'
          THEN COALESCE(NULLIF(i.exchange_rate, 0), NULLIF(c.default_exchange_rate_usd_idr, 0), 16000)
        ELSE 1
      END
    ) AS balance_due_idr
  FROM public.invoices i
  JOIN public.companies c ON c.id = i.company_id
  WHERE i.balance_due > 0
)
SELECT
  n.*,
  CASE
    WHEN n.days_past_due <= 0 THEN 'Belum Jatuh Tempo'
    WHEN n.days_past_due <= 30 THEN '1-30 Hari'
    WHEN n.days_past_due <= 60 THEN '31-60 Hari'
    WHEN n.days_past_due <= 90 THEN '61-90 Hari'
    ELSE '> 90 Hari'
  END AS aging_bucket
FROM normalized n;

REVOKE ALL ON public.v_executive_invoice_aging FROM PUBLIC;
GRANT SELECT ON public.v_executive_invoice_aging TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. RPC AGREGAT EKSEKUTIF (PENDAPATAN, LABA, KAS, PERSEDIAAN, AGING, PO/SO)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_get_executive_summary(
  p_company_id UUID DEFAULT NULL,
  p_start_date DATE DEFAULT NULL,
  p_end_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_company UUID;
  v_company_id UUID;
  v_default_fx NUMERIC := 16250;
  v_start_str TEXT;
  v_end_str TEXT;

  v_rev_lines JSONB := '[]'::jsonb;
  v_cogs_lines JSONB := '[]'::jsonb;
  v_exp_lines JSONB := '[]'::jsonb;
  v_asset_lines JSONB := '[]'::jsonb;
  v_liab_lines JSONB := '[]'::jsonb;
  v_eq_lines JSONB := '[]'::jsonb;

  v_total_rev NUMERIC := 0;
  v_total_cogs NUMERIC := 0;
  v_gross_profit NUMERIC := 0;
  v_total_exp NUMERIC := 0;
  v_net_income NUMERIC := 0;

  v_total_assets NUMERIC := 0;
  v_total_liabilities NUMERIC := 0;
  v_base_equity NUMERIC := 0;
  v_total_equity NUMERIC := 0;
  v_bs_balanced BOOLEAN := TRUE;

  v_cash_bank NUMERIC := 0;
  v_stock_value NUMERIC := 0;
  v_total_ar NUMERIC := 0;
  v_total_ap NUMERIC := 0;
  v_ar_aging JSONB;
  v_ap_aging JSONB;

  v_out_po_count BIGINT := 0;
  v_out_po_total NUMERIC := 0;
  v_overdue_po_count BIGINT := 0;
  v_out_so_count BIGINT := 0;
  v_out_so_total NUMERIC := 0;
  v_overdue_inv_count BIGINT := 0;
  v_overdue_inv_total NUMERIC := 0;

  v_low_stock_count BIGINT := 0;
  v_out_of_stock_count BIGINT := 0;
  v_pending_approvals_count BIGINT := 0;

  v_monthly_rows JSONB := '[]'::jsonb;
  v_monthly_total_rev NUMERIC := 0;
  v_monthly_total_cogs NUMERIC := 0;
  v_monthly_total_gp NUMERIC := 0;
  v_monthly_total_opex NUMERIC := 0;
  v_monthly_total_ni NUMERIC := 0;
  v_monthly_total_po NUMERIC := 0;
  v_monthly_total_so NUMERIC := 0;
  v_top_customers JSONB := '[]'::jsonb;
  v_top_suppliers JSONB := '[]'::jsonb;
  v_stock_by_category JSONB := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_caller_company := public.current_company_id();
  IF v_caller_company IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;

  v_company_id := COALESCE(p_company_id, v_caller_company);
  IF v_company_id <> v_caller_company THEN
    RAISE EXCEPTION 'Cross-tenant access denied';
  END IF;

  SELECT COALESCE(NULLIF(default_exchange_rate_usd_idr, 0), 16250)
  INTO v_default_fx
  FROM public.companies
  WHERE id = v_company_id
  LIMIT 1;

  v_start_str := CASE WHEN p_start_date IS NOT NULL THEN to_char(p_start_date, 'YYYY-MM-DD') ELSE NULL END;
  v_end_str := CASE WHEN p_end_date IS NOT NULL THEN to_char(p_end_date, 'YYYY-MM-DD') ELSE NULL END;

  -- A. Saldo Penutupan CoA untuk Laba Rugi & Neraca (100% paritas dengan computeTrialBalance)
  WITH coa_balances AS (
    SELECT
      c.id,
      c.code,
      c.name,
      c.category,
      c.normal_balance,
      (
        ROUND(COALESCE(c.opening_balance_idr, 0))
        + COALESCE((
          SELECT SUM(
            CASE
              WHEN c.normal_balance = 'Debit'
                THEN ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0))
                   - ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0))
              ELSE
                ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0))
                - ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0))
            END
          )
          FROM public.journal_entries je
          CROSS JOIN LATERAL jsonb_array_elements(COALESCE(je.lines, '[]'::jsonb)) AS line
          WHERE je.company_id = v_company_id
            AND je.status = 'Posted'
            AND (v_end_str IS NULL OR LEFT(COALESCE(je.entry_date, ''), 10) <= v_end_str)
            AND (
              COALESCE(line->>'accountId', '') = c.id::TEXT
              OR (
                COALESCE(c.code, '') <> ''
                AND COALESCE(line->>'accountCode', '') = c.code
                AND NOT EXISTS (
                  SELECT 1 FROM public.chart_of_accounts c2
                  WHERE c2.company_id = v_company_id
                    AND c2.id::TEXT = COALESCE(line->>'accountId', '')
                )
              )
            )
        ), 0)
      ) AS closing_balance_idr
    FROM public.chart_of_accounts c
    WHERE c.company_id = v_company_id
      AND c.active = TRUE
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Pendapatan'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Beban' AND cb.code LIKE '5%'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Beban' AND cb.code NOT LIKE '5%'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Aset'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Kewajiban'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', cb.id::TEXT,
        'code', cb.code,
        'name', cb.name,
        'category', cb.category,
        'amountIdr', cb.closing_balance_idr
      ) ORDER BY cb.code ASC
    ) FILTER (WHERE cb.category = 'Ekuitas'), '[]'::jsonb),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Pendapatan'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Beban' AND cb.code LIKE '5%'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Beban' AND cb.code NOT LIKE '5%'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Aset'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Kewajiban'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Ekuitas'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (
      WHERE cb.category = 'Aset'
        AND NOT (lower(COALESCE(cb.name, '')) ~ '(piutang|persediaan|ppn|pajak|inventori|inventory)')
        AND (
          lower(btrim(COALESCE(cb.code, ''))) ~ '^(11|1-11|1\.11)'
          OR lower(COALESCE(cb.name, '')) ~ '(kas|cash|bank|giro|petty|rekening|dompet|ewallet|e-wallet|treasury)'
        )
    ), 0)
  INTO
    v_rev_lines,
    v_cogs_lines,
    v_exp_lines,
    v_asset_lines,
    v_liab_lines,
    v_eq_lines,
    v_total_rev,
    v_total_cogs,
    v_total_exp,
    v_total_assets,
    v_total_liabilities,
    v_base_equity,
    v_cash_bank
  FROM coa_balances cb;

  v_gross_profit := v_total_rev - v_total_cogs;
  v_net_income := v_gross_profit - v_total_exp;
  v_total_equity := v_base_equity + v_net_income;
  v_bs_balanced := (ROUND(v_total_assets) = ROUND(v_total_liabilities + v_total_equity));

  -- B. Nilai Persediaan & Low-Stock dari v_executive_inventory_valuation
  SELECT
    COALESCE(SUM(v.stock_value_idr), 0),
    COUNT(*) FILTER (WHERE v.is_low_stock),
    COUNT(*) FILTER (WHERE v.is_low_stock AND v.total_qty <= 0)
  INTO
    v_stock_value,
    v_low_stock_count,
    v_out_of_stock_count
  FROM public.v_executive_inventory_valuation v
  WHERE v.company_id = v_company_id;

  -- C. Total AR/AP & Aging 5 Bucket dari v_executive_invoice_aging
  SELECT
    COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR'), 0),
    COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP'), 0),
    jsonb_build_object(
      'Belum Jatuh Tempo', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR' AND a.aging_bucket = 'Belum Jatuh Tempo'), 0),
      '1-30 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR' AND a.aging_bucket = '1-30 Hari'), 0),
      '31-60 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR' AND a.aging_bucket = '31-60 Hari'), 0),
      '61-90 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR' AND a.aging_bucket = '61-90 Hari'), 0),
      '> 90 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AR' AND a.aging_bucket = '> 90 Hari'), 0)
    ),
    jsonb_build_object(
      'Belum Jatuh Tempo', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP' AND a.aging_bucket = 'Belum Jatuh Tempo'), 0),
      '1-30 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP' AND a.aging_bucket = '1-30 Hari'), 0),
      '31-60 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP' AND a.aging_bucket = '31-60 Hari'), 0),
      '61-90 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP' AND a.aging_bucket = '61-90 Hari'), 0),
      '> 90 Hari', COALESCE(SUM(a.balance_due_idr) FILTER (WHERE a.ledger_type = 'AP' AND a.aging_bucket = '> 90 Hari'), 0)
    )
  INTO
    v_total_ar,
    v_total_ap,
    v_ar_aging,
    v_ap_aging
  FROM public.v_executive_invoice_aging a
  WHERE a.company_id = v_company_id;

  -- D. Invoice Overdue, Outstanding PO/SO & Pending Approvals
  SELECT
    COUNT(*),
    COALESCE(SUM(
      ROUND(
        i.balance_due * CASE
          WHEN i.currency = 'USD' THEN COALESCE(NULLIF(i.exchange_rate, 0), v_default_fx)
          ELSE 1
        END
      )
    ), 0)
  INTO v_overdue_inv_count, v_overdue_inv_total
  FROM public.invoices i
  WHERE i.company_id = v_company_id
    AND i.status = 'OVERDUE';

  SELECT
    COUNT(*) FILTER (WHERE po.status NOT IN ('Closed', 'Cancelled', 'Fully Received')),
    COALESCE(SUM(
      ROUND(
        po.total_amount * CASE
          WHEN po.currency = 'USD' THEN COALESCE(NULLIF(po.exchange_rate, 0), v_default_fx)
          ELSE 1
        END
      )
    ) FILTER (WHERE po.status NOT IN ('Closed', 'Cancelled', 'Fully Received')), 0),
    COUNT(*) FILTER (
      WHERE po.status NOT IN ('Fully Received', 'Closed', 'Cancelled')
        AND COALESCE(po.expected_date, '') ~ '^\d{4}-\d{2}-\d{2}'
        AND LEFT(po.expected_date, 10)::DATE < CURRENT_DATE
    )
  INTO v_out_po_count, v_out_po_total, v_overdue_po_count
  FROM public.purchase_orders po
  WHERE po.company_id = v_company_id;

  SELECT
    COUNT(*) FILTER (WHERE so.status <> 'Closed'),
    COALESCE(SUM(
      ROUND(
        so.total_amount * CASE
          WHEN so.currency = 'USD' THEN v_default_fx
          ELSE 1
        END
      )
    ) FILTER (WHERE so.status <> 'Closed'), 0)
  INTO v_out_so_count, v_out_so_total
  FROM public.sales_orders so
  WHERE so.company_id = v_company_id;

  IF to_regclass('public.approval_requests') IS NOT NULL THEN
    SELECT
      (
        (SELECT COUNT(*) FROM public.approval_requests ar WHERE ar.company_id = v_company_id AND ar.status = 'Pending')
        + (
          SELECT COUNT(*)
          FROM public.purchase_orders po
          WHERE po.company_id = v_company_id
            AND po.status = 'Submitted'
            AND NOT EXISTS (
              SELECT 1 FROM public.approval_requests ar
              WHERE ar.company_id = v_company_id
                AND ar.status = 'Pending'
                AND ar.document_type = 'PURCHASE_ORDER'
                AND ar.document_id = po.id
            )
        )
      )
    INTO v_pending_approvals_count;
  ELSE
    SELECT COUNT(*) INTO v_pending_approvals_count
    FROM public.purchase_orders po
    WHERE po.company_id = v_company_id AND po.status = 'Submitted';
  END IF;

  -- E. Performa Bulanan Full Database (paritas dengan computeMonthlyPerformance)
  WITH month_keys AS (
    SELECT DISTINCT LEFT(je.entry_date, 7) AS mk
    FROM public.journal_entries je
    WHERE je.company_id = v_company_id
      AND je.status = 'Posted'
      AND LENGTH(COALESCE(je.entry_date, '')) >= 7
    UNION
    SELECT DISTINCT to_char(po.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS mk
    FROM public.purchase_orders po
    WHERE po.company_id = v_company_id
      AND po.status <> 'Cancelled'
    UNION
    SELECT DISTINCT to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS mk
    FROM public.sales_orders so
    WHERE so.company_id = v_company_id
  ),
  gl_monthly AS (
    SELECT
      LEFT(je.entry_date, 7) AS mk,
      COALESCE(SUM(
        CASE WHEN c.category = 'Pendapatan' THEN
          CASE WHEN c.normal_balance = 'Kredit'
            THEN ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0))
            ELSE ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0))
          END
        ELSE 0 END
      ), 0) AS revenue_idr,
      COALESCE(SUM(
        CASE WHEN c.category = 'Beban' AND c.code LIKE '5%' THEN
          CASE WHEN c.normal_balance = 'Debit'
            THEN ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0))
            ELSE ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0))
          END
        ELSE 0 END
      ), 0) AS cogs_idr,
      COALESCE(SUM(
        CASE WHEN c.category = 'Beban' AND c.code NOT LIKE '5%' THEN
          CASE WHEN c.normal_balance = 'Debit'
            THEN ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0))
            ELSE ROUND(COALESCE(NULLIF(line->>'creditIdr', '')::NUMERIC, 0)) - ROUND(COALESCE(NULLIF(line->>'debitIdr', '')::NUMERIC, 0))
          END
        ELSE 0 END
      ), 0) AS opex_idr
    FROM public.journal_entries je
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(je.lines, '[]'::jsonb)) AS line
    JOIN public.chart_of_accounts c
      ON c.company_id = v_company_id
     AND c.active = TRUE
     AND c.id::TEXT = COALESCE(line->>'accountId', '')
    WHERE je.company_id = v_company_id
      AND je.status = 'Posted'
      AND LENGTH(COALESCE(je.entry_date, '')) >= 7
    GROUP BY LEFT(je.entry_date, 7)
  ),
  po_monthly AS (
    SELECT
      to_char(po.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS mk,
      COUNT(*) AS po_count,
      COALESCE(SUM(
        ROUND(
          po.total_amount * CASE
            WHEN po.currency = 'USD' THEN COALESCE(NULLIF(po.exchange_rate, 0), v_default_fx)
            ELSE 1
          END
        )
      ), 0) AS po_total_idr
    FROM public.purchase_orders po
    WHERE po.company_id = v_company_id
      AND po.status <> 'Cancelled'
    GROUP BY to_char(po.created_at AT TIME ZONE 'UTC', 'YYYY-MM')
  ),
  so_monthly AS (
    SELECT
      to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS mk,
      COUNT(*) AS so_count,
      COALESCE(SUM(
        ROUND(
          so.total_amount * CASE
            WHEN so.currency = 'USD' THEN v_default_fx
            ELSE 1
          END
        )
      ), 0) AS so_total_idr
    FROM public.sales_orders so
    WHERE so.company_id = v_company_id
    GROUP BY to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM')
  ),
  combined AS (
    SELECT
      m.mk AS month_key,
      COALESCE(g.revenue_idr, 0) AS revenue_idr,
      COALESCE(g.cogs_idr, 0) AS cogs_idr,
      COALESCE(g.revenue_idr, 0) - COALESCE(g.cogs_idr, 0) AS gross_profit_idr,
      CASE
        WHEN COALESCE(g.revenue_idr, 0) > 0
          THEN ROUND(((COALESCE(g.revenue_idr, 0) - COALESCE(g.cogs_idr, 0)) / g.revenue_idr) * 1000) / 10
        ELSE 0
      END AS gross_margin_percent,
      COALESCE(g.opex_idr, 0) AS operating_expenses_idr,
      (COALESCE(g.revenue_idr, 0) - COALESCE(g.cogs_idr, 0) - COALESCE(g.opex_idr, 0)) AS net_income_idr,
      CASE
        WHEN COALESCE(g.revenue_idr, 0) > 0
          THEN ROUND(((COALESCE(g.revenue_idr, 0) - COALESCE(g.cogs_idr, 0) - COALESCE(g.opex_idr, 0)) / g.revenue_idr) * 1000) / 10
        ELSE 0
      END AS net_margin_percent,
      COALESCE(p.po_count, 0) AS po_count,
      COALESCE(p.po_total_idr, 0) AS po_total_idr,
      COALESCE(s.so_count, 0) AS so_count,
      COALESCE(s.so_total_idr, 0) AS so_total_idr
    FROM month_keys m
    LEFT JOIN gl_monthly g ON g.mk = m.mk
    LEFT JOIN po_monthly p ON p.mk = m.mk
    LEFT JOIN so_monthly s ON s.mk = m.mk
    ORDER BY m.mk ASC
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'monthKey', c.month_key,
        'monthLabel', c.month_key,
        'revenueIdr', c.revenue_idr,
        'cogsIdr', c.cogs_idr,
        'grossProfitIdr', c.gross_profit_idr,
        'grossMarginPercent', c.gross_margin_percent,
        'operatingExpensesIdr', c.operating_expenses_idr,
        'netIncomeIdr', c.net_income_idr,
        'netMarginPercent', c.net_margin_percent,
        'poCount', c.po_count,
        'poTotalIdr', c.po_total_idr,
        'soCount', c.so_count,
        'soTotalIdr', c.so_total_idr
      ) ORDER BY c.month_key ASC
    ), '[]'::jsonb),
    COALESCE(SUM(c.revenue_idr), 0) AS total_rev,
    COALESCE(SUM(c.cogs_idr), 0) AS total_cogs,
    COALESCE(SUM(c.gross_profit_idr), 0) AS total_gp,
    COALESCE(SUM(c.operating_expenses_idr), 0) AS total_opex,
    COALESCE(SUM(c.net_income_idr), 0) AS total_ni,
    COALESCE(SUM(c.po_total_idr), 0) AS total_po,
    COALESCE(SUM(c.so_total_idr), 0) AS total_so
  INTO
    v_monthly_rows,
    v_monthly_total_rev,
    v_monthly_total_cogs,
    v_monthly_total_gp,
    v_monthly_total_opex,
    v_monthly_total_ni,
    v_monthly_total_po,
    v_monthly_total_so
  FROM combined c;

  -- F. Kontribusi Top Customer, Top Supplier, dan Nilai Stok per Kategori
  WITH so_filtered AS (
    SELECT
      COALESCE(so.customer_id::TEXT, 'unknown') AS id,
      COALESCE(NULLIF(so.customer_name, ''), so.customer_id::TEXT, 'Customer') AS name,
      ROUND(so.total_amount * CASE WHEN so.currency = 'USD' THEN v_default_fx ELSE 1 END) AS amount_idr
    FROM public.sales_orders so
    WHERE so.company_id = v_company_id
      AND so.status <> 'Draft'
      AND (v_start_str IS NULL OR to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') >= v_start_str)
      AND (v_end_str IS NULL OR to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') <= v_end_str)
  ),
  so_grouped AS (
    SELECT id, MIN(name) AS name, COUNT(*) AS cnt, SUM(amount_idr) AS amount_idr
    FROM so_filtered
    GROUP BY id
  ),
  so_total AS (
    SELECT COALESCE(SUM(amount_idr), 0) AS tot FROM so_grouped
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', g.id,
      'name', g.name,
      'count', g.cnt,
      'amountIdr', g.amount_idr,
      'sharePercent', CASE WHEN t.tot > 0 THEN ROUND((g.amount_idr / t.tot) * 1000) / 10 ELSE 0 END
    ) ORDER BY g.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_top_customers
  FROM (SELECT * FROM so_grouped ORDER BY amount_idr DESC LIMIT 5) g
  CROSS JOIN so_total t;

  WITH po_filtered AS (
    SELECT
      COALESCE(po.supplier_id::TEXT, 'unknown') AS id,
      COALESCE(NULLIF(po.supplier_name, ''), po.supplier_id::TEXT, 'Supplier') AS name,
      ROUND(
        po.total_amount * CASE
          WHEN po.currency = 'USD' THEN COALESCE(NULLIF(po.exchange_rate, 0), v_default_fx)
          ELSE 1
        END
      ) AS amount_idr
    FROM public.purchase_orders po
    WHERE po.company_id = v_company_id
      AND po.status NOT IN ('Cancelled', 'Draft')
      AND (v_start_str IS NULL OR to_char(po.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') >= v_start_str)
      AND (v_end_str IS NULL OR to_char(po.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') <= v_end_str)
  ),
  po_grouped AS (
    SELECT id, MIN(name) AS name, COUNT(*) AS cnt, SUM(amount_idr) AS amount_idr
    FROM po_filtered
    GROUP BY id
  ),
  po_total AS (
    SELECT COALESCE(SUM(amount_idr), 0) AS tot FROM po_grouped
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', g.id,
      'name', g.name,
      'count', g.cnt,
      'amountIdr', g.amount_idr,
      'sharePercent', CASE WHEN t.tot > 0 THEN ROUND((g.amount_idr / t.tot) * 1000) / 10 ELSE 0 END
    ) ORDER BY g.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_top_suppliers
  FROM (SELECT * FROM po_grouped ORDER BY amount_idr DESC LIMIT 5) g
  CROSS JOIN po_total t;

  WITH cat_grouped AS (
    SELECT
      v.category_key AS id,
      MIN(v.category_name) AS name,
      COUNT(*) AS cnt,
      COALESCE(SUM(v.stock_value_idr), 0) AS amount_idr
    FROM public.v_executive_inventory_valuation v
    WHERE v.company_id = v_company_id
      AND v.is_service = FALSE
    GROUP BY v.category_key
  ),
  cat_total AS (
    SELECT COALESCE(SUM(amount_idr), 0) AS tot FROM cat_grouped
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', g.id,
      'name', g.name,
      'count', g.cnt,
      'amountIdr', g.amount_idr,
      'sharePercent', CASE WHEN t.tot > 0 THEN ROUND((g.amount_idr / t.tot) * 1000) / 10 ELSE 0 END
    ) ORDER BY g.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_stock_by_category
  FROM (SELECT * FROM cat_grouped ORDER BY amount_idr DESC LIMIT 5) g
  CROSS JOIN cat_total t;

  RETURN jsonb_build_object(
    'companyId', v_company_id,
    'generatedAt', NOW(),
    'period', jsonb_build_object('startDate', v_start_str, 'endDate', v_end_str),
    'incomeStatement', jsonb_build_object(
      'revenues', v_rev_lines,
      'cogs', v_cogs_lines,
      'expenses', v_exp_lines,
      'totalRevenueIdr', v_total_rev,
      'totalCogsIdr', v_total_cogs,
      'grossProfitIdr', v_gross_profit,
      'totalExpensesIdr', v_total_exp,
      'netIncomeIdr', v_net_income
    ),
    'balanceSheet', jsonb_build_object(
      'assets', v_asset_lines,
      'liabilities', v_liab_lines,
      'equities', v_eq_lines,
      'currentPeriodEarningsIdr', v_net_income,
      'totalAssetsIdr', v_total_assets,
      'totalLiabilitiesIdr', v_total_liabilities,
      'totalEquityIdr', v_total_equity,
      'isBalanced', v_bs_balanced
    ),
    'cashAndBankIdr', v_cash_bank,
    'totalStockValueIdr', v_stock_value,
    'totalArIdr', v_total_ar,
    'totalApIdr', v_total_ap,
    'netWorkingCapitalIdr', (v_cash_bank + v_total_ar + v_stock_value - v_total_ap),
    'arAging', v_ar_aging,
    'apAging', v_ap_aging,
    'outstandingPo', jsonb_build_object(
      'count', v_out_po_count,
      'totalIdr', v_out_po_total,
      'overdueCount', v_overdue_po_count
    ),
    'outstandingSo', jsonb_build_object(
      'count', v_out_so_count,
      'totalIdr', v_out_so_total
    ),
    'overdueInvoices', jsonb_build_object(
      'count', v_overdue_inv_count,
      'totalIdr', v_overdue_inv_total
    ),
    'monthlyPerformance', jsonb_build_object(
      'months', v_monthly_rows,
      'totalRevenueIdr', v_monthly_total_rev,
      'totalCogsIdr', v_monthly_total_cogs,
      'totalGrossProfitIdr', v_monthly_total_gp,
      'totalOperatingExpensesIdr', v_monthly_total_opex,
      'totalNetIncomeIdr', v_monthly_total_ni,
      'totalPoIdr', v_monthly_total_po,
      'totalSoIdr', v_monthly_total_so
    ),
    'contributions', jsonb_build_object(
      'topCustomers', v_top_customers,
      'topSuppliers', v_top_suppliers,
      'stockByCategory', v_stock_by_category
    ),
    'alerts', jsonb_build_object(
      'lowStockCount', v_low_stock_count,
      'outOfStockCount', v_out_of_stock_count,
      'pendingApprovalsCount', v_pending_approvals_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_executive_summary(UUID, DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_executive_summary(UUID, DATE, DATE) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. PEMBARUAN TRIGGER PROTEKSI AGAR MENGIZINKAN RESET ATOMIK KHUSUS DIREKTUR
-- ----------------------------------------------------------------------------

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
  IF TG_OP = 'DELETE' AND current_setting('domestiq.authorized_director_reset', true) = '1' THEN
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
  IF TG_OP = 'DELETE' AND current_setting('domestiq.authorized_director_reset', true) = '1' THEN
    RETURN OLD;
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

  v_target_label := COALESCE(
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'po_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'so_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'grpo_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'do_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'invoice_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'entry_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'landed_cost_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'return_number', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'sku', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'code', ''),
    NULLIF(COALESCE(NULLIF(v_new_json, '{}'::jsonb), v_old_json)->>'name', ''),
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

-- ----------------------------------------------------------------------------
-- 4. ATOMIC DIRECTOR-ONLY DATABASE RESET DENGAN KONFIRMASI 2 LANGKAH
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.company_reset_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  requested_by_auth_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_by_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  challenge_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_reset_challenges_lookup
  ON public.company_reset_challenges(company_id, challenge_token)
  WHERE consumed_at IS NULL;

ALTER TABLE public.company_reset_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.company_reset_challenges FROM PUBLIC, anon, authenticated;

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
  v_token UUID;
  v_expires_at TIMESTAMPTZ;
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
    RAISE EXCEPTION 'Hanya Direktur yang berhak meminta otorisasi reset database total.';
  END IF;

  DELETE FROM public.company_reset_challenges
  WHERE company_id = v_company_id
    AND (consumed_at IS NULL AND (requested_by_auth_uid = v_uid OR expires_at < NOW()));

  v_token := gen_random_uuid();
  v_expires_at := NOW() + INTERVAL '10 minutes';

  INSERT INTO public.company_reset_challenges (
    company_id,
    requested_by_auth_uid,
    requested_by_profile_id,
    challenge_token,
    expires_at
  ) VALUES (
    v_company_id,
    v_uid,
    public.current_profile_id(),
    v_token,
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
