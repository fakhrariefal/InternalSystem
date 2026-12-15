-- ============================================================================
-- DOMESTIQ HUB SYSTEM — SERVER-SIDE EXECUTIVE AGGREGATES & ATOMIC DIRECTOR RESET
-- Path: supabase/migrations/20261217000001_dashboard_aggregates_and_atomic_reset.sql
-- ============================================================================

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

NOTIFY pgrst, 'reload schema';
