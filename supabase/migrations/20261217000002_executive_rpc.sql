-- ============================================================================
-- DOMESTIQ HUB SYSTEM — SERVER-SIDE EXECUTIVE SUMMARY RPC
-- Path: supabase/migrations/20261217000002_executive_rpc.sql
-- ============================================================================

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

  v_cum_rev NUMERIC := 0;
  v_cum_cogs NUMERIC := 0;
  v_cum_exp NUMERIC := 0;
  v_cum_net_income NUMERIC := 0;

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
  v_mp_rev NUMERIC := 0;
  v_mp_cogs NUMERIC := 0;
  v_mp_gp NUMERIC := 0;
  v_mp_opex NUMERIC := 0;
  v_mp_ni NUMERIC := 0;
  v_mp_po NUMERIC := 0;
  v_mp_so NUMERIC := 0;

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

  -- A1. Laba Rugi (mendukung filter periode p_start_date..p_end_date)
  WITH pnl_balances AS (
    SELECT
      c.id,
      c.code,
      c.name,
      c.category,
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
            AND (v_start_str IS NULL OR LEFT(COALESCE(je.entry_date, ''), 10) >= v_start_str)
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
      AND c.category IN ('Pendapatan', 'Beban')
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', pb.id::TEXT,
        'code', pb.code,
        'name', pb.name,
        'category', pb.category,
        'amountIdr', pb.closing_balance_idr
      ) ORDER BY pb.code ASC
    ) FILTER (WHERE pb.category = 'Pendapatan'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', pb.id::TEXT,
        'code', pb.code,
        'name', pb.name,
        'category', pb.category,
        'amountIdr', pb.closing_balance_idr
      ) ORDER BY pb.code ASC
    ) FILTER (WHERE pb.category = 'Beban' AND pb.code LIKE '5%'), '[]'::jsonb),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'accountId', pb.id::TEXT,
        'code', pb.code,
        'name', pb.name,
        'category', pb.category,
        'amountIdr', pb.closing_balance_idr
      ) ORDER BY pb.code ASC
    ) FILTER (WHERE pb.category = 'Beban' AND pb.code NOT LIKE '5%'), '[]'::jsonb),
    COALESCE(SUM(pb.closing_balance_idr) FILTER (WHERE pb.category = 'Pendapatan'), 0),
    COALESCE(SUM(pb.closing_balance_idr) FILTER (WHERE pb.category = 'Beban' AND pb.code LIKE '5%'), 0),
    COALESCE(SUM(pb.closing_balance_idr) FILTER (WHERE pb.category = 'Beban' AND pb.code NOT LIKE '5%'), 0)
  INTO
    v_rev_lines,
    v_cogs_lines,
    v_exp_lines,
    v_total_rev,
    v_total_cogs,
    v_total_exp
  FROM pnl_balances pb;

  v_gross_profit := v_total_rev - v_total_cogs;
  v_net_income := v_gross_profit - v_total_exp;

  -- A2. Neraca & Kas (akumulasi hingga p_end_date, paritas dengan computeBalanceSheet)
  WITH coa_balances AS (
    SELECT
      c.id,
      c.code,
      c.name,
      c.category,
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
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Aset'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Kewajiban'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Ekuitas'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Pendapatan'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Beban' AND cb.code LIKE '5%'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (WHERE cb.category = 'Beban' AND cb.code NOT LIKE '5%'), 0),
    COALESCE(SUM(cb.closing_balance_idr) FILTER (
      WHERE cb.category = 'Aset'
        AND NOT (lower(COALESCE(cb.name, '')) ~ '(piutang|persediaan|ppn|pajak|inventori|inventory)')
        AND (
          lower(btrim(COALESCE(cb.code, ''))) ~ '^(11|1-11|1\.11)'
          OR lower(COALESCE(cb.name, '')) ~ '(kas|cash|bank|giro|petty|rekening|dompet|ewallet|e-wallet|treasury)'
        )
    ), 0)
  INTO
    v_asset_lines,
    v_liab_lines,
    v_eq_lines,
    v_total_assets,
    v_total_liabilities,
    v_base_equity,
    v_cum_rev,
    v_cum_cogs,
    v_cum_exp,
    v_cash_bank
  FROM coa_balances cb;

  v_cum_net_income := v_cum_rev - v_cum_cogs - v_cum_exp;
  v_total_equity := v_base_equity + v_cum_net_income;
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
    COALESCE(SUM(c.revenue_idr), 0),
    COALESCE(SUM(c.cogs_idr), 0),
    COALESCE(SUM(c.gross_profit_idr), 0),
    COALESCE(SUM(c.operating_expenses_idr), 0),
    COALESCE(SUM(c.net_income_idr), 0),
    COALESCE(SUM(c.po_total_idr), 0),
    COALESCE(SUM(c.so_total_idr), 0)
  INTO
    v_monthly_rows,
    v_mp_rev,
    v_mp_cogs,
    v_mp_gp,
    v_mp_opex,
    v_mp_ni,
    v_mp_po,
    v_mp_so
  FROM combined c;

  -- F. Top 5 Customer, Top 5 Supplier & Stok per Kategori (paritas buildExecutiveContributions)
  WITH so_filtered AS (
    SELECT
      COALESCE(so.customer_id::TEXT, '') AS id,
      COALESCE(NULLIF(btrim(so.customer_name), ''), so.customer_id::TEXT, '-') AS name,
      ROUND(
        so.total_amount * CASE
          WHEN so.currency = 'USD' THEN v_default_fx
          ELSE 1
        END
      ) AS amount_idr
    FROM public.sales_orders so
    WHERE so.company_id = v_company_id
      AND so.status <> 'Draft'
      AND (v_start_str IS NULL OR to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') >= v_start_str)
      AND (v_end_str IS NULL OR to_char(so.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') <= v_end_str)
  ),
  so_total AS (
    SELECT COALESCE(SUM(amount_idr), 0) AS total_idr FROM so_filtered
  ),
  so_ranked AS (
    SELECT
      sf.id,
      MAX(sf.name) AS name,
      COUNT(*) AS cnt,
      COALESCE(SUM(sf.amount_idr), 0) AS amount_idr
    FROM so_filtered sf
    GROUP BY sf.id
    ORDER BY amount_idr DESC
    LIMIT 5
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', sr.id,
      'name', sr.name,
      'count', sr.cnt,
      'amountIdr', sr.amount_idr,
      'sharePercent', CASE WHEN st.total_idr > 0 THEN ROUND((sr.amount_idr / st.total_idr) * 1000) / 10 ELSE 0 END
    ) ORDER BY sr.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_top_customers
  FROM so_ranked sr
  CROSS JOIN so_total st;

  WITH po_filtered AS (
    SELECT
      COALESCE(po.supplier_id::TEXT, '') AS id,
      COALESCE(NULLIF(btrim(po.supplier_name), ''), po.supplier_id::TEXT, '-') AS name,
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
  po_total AS (
    SELECT COALESCE(SUM(amount_idr), 0) AS total_idr FROM po_filtered
  ),
  po_ranked AS (
    SELECT
      pf.id,
      MAX(pf.name) AS name,
      COUNT(*) AS cnt,
      COALESCE(SUM(pf.amount_idr), 0) AS amount_idr
    FROM po_filtered pf
    GROUP BY pf.id
    ORDER BY amount_idr DESC
    LIMIT 5
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', pr.id,
      'name', pr.name,
      'count', pr.cnt,
      'amountIdr', pr.amount_idr,
      'sharePercent', CASE WHEN pt.total_idr > 0 THEN ROUND((pr.amount_idr / pt.total_idr) * 1000) / 10 ELSE 0 END
    ) ORDER BY pr.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_top_suppliers
  FROM po_ranked pr
  CROSS JOIN po_total pt;

  WITH cat_total AS (
    SELECT COALESCE(SUM(v.stock_value_idr), 0) AS total_idr
    FROM public.v_executive_inventory_valuation v
    WHERE v.company_id = v_company_id
      AND v.is_service = FALSE
  ),
  cat_ranked AS (
    SELECT
      v.category_key AS id,
      MAX(v.category_name) AS name,
      COUNT(*) AS cnt,
      COALESCE(SUM(v.stock_value_idr), 0) AS amount_idr
    FROM public.v_executive_inventory_valuation v
    WHERE v.company_id = v_company_id
      AND v.is_service = FALSE
    GROUP BY v.category_key
    ORDER BY amount_idr DESC
    LIMIT 5
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', cr.id,
      'name', cr.name,
      'count', cr.cnt,
      'amountIdr', cr.amount_idr,
      'sharePercent', CASE WHEN ct.total_idr > 0 THEN ROUND((cr.amount_idr / ct.total_idr) * 1000) / 10 ELSE 0 END
    ) ORDER BY cr.amount_idr DESC
  ), '[]'::jsonb)
  INTO v_stock_by_category
  FROM cat_ranked cr
  CROSS JOIN cat_total ct;

  RETURN jsonb_build_object(
    'companyId', v_company_id,
    'generatedAt', NOW(),
    'period', jsonb_build_object(
      'startDate', v_start_str,
      'endDate', v_end_str
    ),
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
      'currentPeriodEarningsIdr', v_cum_net_income,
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
      'totalRevenueIdr', v_mp_rev,
      'totalCogsIdr', v_mp_cogs,
      'totalGrossProfitIdr', v_mp_gp,
      'totalOperatingExpensesIdr', v_mp_opex,
      'totalNetIncomeIdr', v_mp_ni,
      'totalPoIdr', v_mp_po,
      'totalSoIdr', v_mp_so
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

NOTIFY pgrst, 'reload schema';
