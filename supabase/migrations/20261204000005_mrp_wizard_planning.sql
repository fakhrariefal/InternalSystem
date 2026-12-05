-- ============================================================================
-- DOMESTIQ HUB SYSTEM — MRP (MATERIAL REQUIREMENTS PLANNING) WIZARD (TAHAP 6)
-- Path: supabase/migrations/20261204000005_mrp_wizard_planning.sql
--
-- Fitur Utama Setara SAP Business One MRP Wizard:
--   1. Tambahan atribut MRP master data pada `suppliers` (`lead_time_days`)
--      dan `products` (`primary_supplier_id`, `moq`, `lead_time_days`).
--   2. Tabel histori `mrp_runs` lengkap dengan Row Level Security multi-tenant.
--   3. RPC `calculate_mrp_recommendations(...)` yang menganalisis setiap SKU aktif
--      menggunakan rumus SAP Business One:
--        Projected Available Stock =
--          (Current On-Hand Stock + Open Purchase Orders)
--          - (Open Sales Orders + Minimum Safety Stock)
--      serta memperhitungkan `lead_time_days` supplier utama & `moq` (Minimum Order Qty),
--      menghitung `Required Date` & `Order Date = Required Date - Lead Time`.
--   4. RPC atomik `rpc_create_mrp_draft_purchase_orders(...)` untuk mengonversi
--      rekomendasi terpilih menjadi Draft Purchase Order yang dikelompokkan per Supplier.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PERLUASAN ATRIBUT MRP PADA SUPPLIERS & PRODUCTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS lead_time_days INTEGER NOT NULL DEFAULT 7;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS primary_supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moq NUMERIC(18,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS lead_time_days INTEGER;

CREATE INDEX IF NOT EXISTS idx_products_primary_supplier
  ON public.products (company_id, primary_supplier_id)
  WHERE active = TRUE AND is_service = FALSE;

-- ----------------------------------------------------------------------------
-- 2. TABEL HISTORI EKSEKUSI MRP WIZARD (`mrp_runs`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mrp_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  run_number TEXT NOT NULL,
  horizon_end_date DATE NOT NULL,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  warehouse_name TEXT NOT NULL DEFAULT 'Semua Gudang (Konsolidasi)',
  include_draft_orders BOOLEAN NOT NULL DEFAULT FALSE,
  analyzed_sku_count INTEGER NOT NULL DEFAULT 0,
  recommended_sku_count INTEGER NOT NULL DEFAULT 0,
  created_po_count INTEGER NOT NULL DEFAULT 0,
  created_po_numbers JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_estimated_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mrp_runs_company_created
  ON public.mrp_runs (company_id, created_at DESC);

ALTER TABLE public.mrp_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mrp_runs_tenant_isolation ON public.mrp_runs;
DROP POLICY IF EXISTS mrp_runs_select_tenant ON public.mrp_runs;
DROP POLICY IF EXISTS mrp_runs_insert_tenant ON public.mrp_runs;
DROP POLICY IF EXISTS mrp_runs_update_tenant ON public.mrp_runs;
DROP POLICY IF EXISTS mrp_runs_delete_director ON public.mrp_runs;

CREATE POLICY mrp_runs_select_tenant
  ON public.mrp_runs
  FOR SELECT
  TO authenticated
  USING (company_id = public.current_company_id());

CREATE POLICY mrp_runs_insert_tenant
  ON public.mrp_runs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  );

CREATE POLICY mrp_runs_update_tenant
  ON public.mrp_runs
  FOR UPDATE
  TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  );

CREATE POLICY mrp_runs_delete_director
  ON public.mrp_runs
  FOR DELETE
  TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  );

-- ----------------------------------------------------------------------------
-- 3. RPC `calculate_mrp_recommendations`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_mrp_recommendations(
  p_company_id UUID,
  p_horizon_end_date DATE DEFAULT (CURRENT_DATE + 30),
  p_warehouse_id UUID DEFAULT NULL,
  p_include_draft_orders BOOLEAN DEFAULT FALSE,
  p_only_shortage BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
  product_id UUID,
  sku TEXT,
  product_name TEXT,
  uom_code TEXT,
  category_name TEXT,
  warehouse_id UUID,
  warehouse_name TEXT,
  primary_supplier_id UUID,
  primary_supplier_name TEXT,
  currency TEXT,
  unit_buy_price NUMERIC,
  exchange_rate NUMERIC,
  moq NUMERIC,
  lead_time_days INTEGER,
  current_on_hand NUMERIC,
  open_po_qty NUMERIC,
  open_so_qty NUMERIC,
  min_safety_stock NUMERIC,
  max_stock NUMERIC,
  projected_available_stock NUMERIC,
  net_requirement_qty NUMERIC,
  recommended_order_qty NUMERIC,
  required_date DATE,
  recommended_order_date DATE,
  estimated_cost_origin NUMERIC,
  estimated_cost_idr NUMERIC,
  urgency_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_company UUID;
  v_fx_rate NUMERIC := 16250;
  v_horizon DATE := COALESCE(p_horizon_end_date, CURRENT_DATE + 30);
  v_wh_name TEXT := 'Semua Gudang (Konsolidasi)';
BEGIN
  v_caller_company := public.current_company_id();
  IF v_caller_company IS NOT NULL AND p_company_id IS DISTINCT FROM v_caller_company THEN
    RAISE EXCEPTION 'Akses ditolak: company_id tidak sesuai dengan sesi pengguna aktif.';
  END IF;

  v_fx_rate := COALESCE(
    (SELECT NULLIF(default_exchange_rate_usd_idr, 0) FROM public.companies WHERE id = p_company_id LIMIT 1),
    16250
  );

  IF p_warehouse_id IS NOT NULL THEN
    v_wh_name := COALESCE(
      (SELECT name FROM public.warehouses WHERE id = p_warehouse_id AND company_id = p_company_id LIMIT 1),
      'Gudang Terpilih'
    );
  END IF;

  RETURN QUERY
  WITH active_products AS (
    SELECT
      p.id,
      p.sku,
      p.name,
      p.uom_code,
      COALESCE(p.category_name, '') AS category_name,
      p.primary_supplier_id,
      COALESCE(p.currency, 'IDR') AS currency,
      GREATEST(0, COALESCE(p.buy_price, 0)) AS buy_price,
      GREATEST(1, COALESCE(p.moq, 1)) AS moq,
      p.lead_time_days AS product_lead_time_days,
      GREATEST(0, COALESCE(p.min_stock, 0)) AS min_stock,
      GREATEST(0, COALESCE(p.max_stock, 0)) AS max_stock,
      COALESCE(p.warehouse_stocks, '{}'::jsonb) AS warehouse_stocks
    FROM public.products p
    WHERE p.company_id = p_company_id
      AND p.active = TRUE
      AND COALESCE(p.is_service, FALSE) = FALSE
  ),
  stock_calc AS (
    SELECT
      ap.*,
      CASE
        WHEN p_warehouse_id IS NOT NULL THEN
          COALESCE((ap.warehouse_stocks ->> p_warehouse_id::text)::numeric, 0)
        ELSE
          COALESCE((
            SELECT SUM((kv.value)::numeric)
            FROM jsonb_each_text(ap.warehouse_stocks) AS kv(key, value)
            WHERE kv.value ~ '^-?[0-9]+(\.[0-9]+)?$'
          ), 0)
      END AS on_hand_qty
    FROM active_products ap
  ),
  po_demand AS (
    SELECT
      (it ->> 'productId')::uuid AS pid,
      SUM(GREATEST(0, COALESCE((it ->> 'qty')::numeric, 0) - COALESCE((it ->> 'fulfilledQty')::numeric, 0))) AS open_po,
      MIN(CASE WHEN po.expected_date ~ '^\d{4}-\d{2}-\d{2}$' THEN po.expected_date::date ELSE NULL END) AS earliest_po_date,
      (ARRAY_AGG(po.supplier_id ORDER BY po.created_at DESC) FILTER (WHERE po.supplier_id IS NOT NULL))[1] AS fallback_sup_id
    FROM public.purchase_orders po,
         LATERAL jsonb_array_elements(COALESCE(po.items, '[]'::jsonb)) AS it
    WHERE po.company_id = p_company_id
      AND (it ->> 'productId') ~* '^[0-9a-f-]{36}$'
      AND COALESCE((it ->> 'isService')::boolean, FALSE) = FALSE
      AND (p_warehouse_id IS NULL OR po.warehouse_id = p_warehouse_id)
      AND (
        NULLIF(BTRIM(po.expected_date), '') IS NULL
        OR (po.expected_date ~ '^\d{4}-\d{2}-\d{2}$' AND po.expected_date::date <= v_horizon)
      )
      AND (
        po.status IN ('Open', 'Submitted', 'Approved by Manager', 'Ordered', 'Partially Received')
        OR (p_include_draft_orders AND po.status = 'Draft')
      )
    GROUP BY (it ->> 'productId')::uuid
  ),
  so_demand AS (
    SELECT
      (it ->> 'productId')::uuid AS pid,
      SUM(GREATEST(0, COALESCE((it ->> 'qty')::numeric, 0) - COALESCE((it ->> 'fulfilledQty')::numeric, 0))) AS open_so,
      MIN(CASE WHEN so.due_date ~ '^\d{4}-\d{2}-\d{2}$' THEN so.due_date::date ELSE NULL END) AS earliest_so_due
    FROM public.sales_orders so,
         LATERAL jsonb_array_elements(COALESCE(so.items, '[]'::jsonb)) AS it
    WHERE so.company_id = p_company_id
      AND (it ->> 'productId') ~* '^[0-9a-f-]{36}$'
      AND COALESCE((it ->> 'isService')::boolean, FALSE) = FALSE
      AND (p_warehouse_id IS NULL OR so.warehouse_id = p_warehouse_id)
      AND (
        NULLIF(BTRIM(so.due_date), '') IS NULL
        OR (so.due_date ~ '^\d{4}-\d{2}-\d{2}$' AND so.due_date::date <= v_horizon)
      )
      AND (
        so.status IN ('Open', 'Confirmed', 'Partially Delivered')
        OR (p_include_draft_orders AND so.status = 'Draft')
      )
    GROUP BY (it ->> 'productId')::uuid
  ),
  fallback_sup AS (
    SELECT id, name, lead_time_days
    FROM public.suppliers
    WHERE company_id = p_company_id AND active = TRUE
    ORDER BY code ASC
    LIMIT 1
  ),
  combined AS (
    SELECT
      sc.id AS product_id,
      sc.sku,
      sc.name AS product_name,
      sc.uom_code,
      sc.category_name,
      p_warehouse_id AS warehouse_id,
      v_wh_name AS warehouse_name,
      COALESCE(sup_primary.id, sup_po.id, fs.id) AS primary_supplier_id,
      COALESCE(sup_primary.name, sup_po.name, fs.name, 'Belum Ditentukan') AS primary_supplier_name,
      sc.currency,
      sc.buy_price AS unit_buy_price,
      CASE WHEN sc.currency = 'USD' THEN v_fx_rate ELSE 1::numeric END AS exchange_rate,
      sc.moq,
      GREATEST(1, COALESCE(sc.product_lead_time_days, sup_primary.lead_time_days, sup_po.lead_time_days, fs.lead_time_days, 7)) AS lead_time_days,
      ROUND(sc.on_hand_qty, 2) AS current_on_hand,
      ROUND(COALESCE(pd.open_po, 0), 2) AS open_po_qty,
      ROUND(COALESCE(sd.open_so, 0), 2) AS open_so_qty,
      ROUND(sc.min_stock, 2) AS min_safety_stock,
      ROUND(sc.max_stock, 2) AS max_stock,
      ROUND((sc.on_hand_qty + COALESCE(pd.open_po, 0)) - (COALESCE(sd.open_so, 0) + sc.min_stock), 2) AS projected_available_stock,
      COALESCE(sd.earliest_so_due, (CURRENT_DATE + GREATEST(1, COALESCE(sc.product_lead_time_days, sup_primary.lead_time_days, fs.lead_time_days, 7)))) AS calc_required_date
    FROM stock_calc sc
    LEFT JOIN po_demand pd ON pd.pid = sc.id
    LEFT JOIN so_demand sd ON sd.pid = sc.id
    LEFT JOIN public.suppliers sup_primary ON sup_primary.id = sc.primary_supplier_id
    LEFT JOIN public.suppliers sup_po ON sup_po.id = pd.fallback_sup_id
    LEFT JOIN fallback_sup fs ON TRUE
  ),
  scored AS (
    SELECT
      c.*,
      CASE
        WHEN c.projected_available_stock < 0 THEN ROUND(ABS(c.projected_available_stock), 2)
        ELSE 0::numeric
      END AS net_requirement_qty,
      CASE
        WHEN c.projected_available_stock < 0 THEN
          ROUND(GREATEST(ABS(c.projected_available_stock), c.moq), 2)
        ELSE 0::numeric
      END AS recommended_order_qty,
      c.calc_required_date AS required_date,
      (c.calc_required_date - c.lead_time_days) AS recommended_order_date
    FROM combined c
  )
  SELECT
    s.product_id,
    s.sku,
    s.product_name,
    s.uom_code,
    s.category_name,
    s.warehouse_id,
    s.warehouse_name,
    s.primary_supplier_id,
    s.primary_supplier_name,
    s.currency,
    s.unit_buy_price,
    s.exchange_rate,
    s.moq,
    s.lead_time_days,
    s.current_on_hand,
    s.open_po_qty,
    s.open_so_qty,
    s.min_safety_stock,
    s.max_stock,
    s.projected_available_stock,
    s.net_requirement_qty,
    s.recommended_order_qty,
    s.required_date,
    s.recommended_order_date,
    ROUND(s.recommended_order_qty * s.unit_buy_price, 2) AS estimated_cost_origin,
    ROUND(s.recommended_order_qty * s.unit_buy_price * s.exchange_rate, 2) AS estimated_cost_idr,
    CASE
      WHEN s.projected_available_stock < 0 AND s.recommended_order_date <= CURRENT_DATE THEN 'URGENT_OVERDUE'
      WHEN s.projected_available_stock < 0 THEN 'SHORTAGE'
      WHEN s.projected_available_stock <= GREATEST(2, ROUND(s.min_safety_stock * 0.2, 2)) THEN 'WARNING'
      ELSE 'OK'
    END AS urgency_status
  FROM scored s
  WHERE (NOT p_only_shortage OR s.recommended_order_qty > 0)
  ORDER BY
    CASE
      WHEN s.projected_available_stock < 0 AND s.recommended_order_date <= CURRENT_DATE THEN 1
      WHEN s.projected_available_stock < 0 THEN 2
      WHEN s.projected_available_stock <= GREATEST(2, ROUND(s.min_safety_stock * 0.2, 2)) THEN 3
      ELSE 4
    END ASC,
    s.recommended_order_date ASC,
    s.sku ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPC `rpc_create_mrp_draft_purchase_orders`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_mrp_draft_purchase_orders(
  p_company_id UUID,
  p_horizon_end_date DATE,
  p_warehouse_id UUID,
  p_warehouse_name TEXT,
  p_include_draft_orders BOOLEAN,
  p_analyzed_sku_count INTEGER,
  p_recommended_sku_count INTEGER,
  p_po_groups JSONB,
  p_actor_id UUID DEFAULT NULL,
  p_actor_name TEXT DEFAULT 'User Domestiq'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_company UUID;
  v_group JSONB;
  v_po_id UUID;
  v_po_number TEXT;
  v_next_seq INTEGER;
  v_created_numbers TEXT[] := ARRAY[]::TEXT[];
  v_created_ids UUID[] := ARRAY[]::UUID[];
  v_total_idr NUMERIC := 0;
  v_run_id UUID := gen_random_uuid();
  v_run_number TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  v_caller_company := public.current_company_id();
  IF v_caller_company IS NOT NULL AND p_company_id IS DISTINCT FROM v_caller_company THEN
    RAISE EXCEPTION 'Akses ditolak: company_id tidak sesuai dengan sesi pengguna aktif.';
  END IF;

  IF p_po_groups IS NULL OR jsonb_typeof(p_po_groups) <> 'array' OR jsonb_array_length(p_po_groups) = 0 THEN
    RAISE EXCEPTION 'Minimal satu kelompok Supplier PO wajib dikirim untuk konversi MRP.';
  END IF;

  SELECT COALESCE(
    MAX(
      CASE
        WHEN po_number ~ '^PO-2026-[0-9]+$'
          THEN substring(po_number FROM '([0-9]+)$')::integer
        ELSE 0
      END
    ),
    91
  )
  INTO v_next_seq
  FROM public.purchase_orders
  WHERE company_id = p_company_id;

  FOR v_group IN SELECT * FROM jsonb_array_elements(p_po_groups)
  LOOP
    v_next_seq := v_next_seq + 1;
    v_po_id := gen_random_uuid();
    v_po_number := 'PO-2026-' || LPAD(v_next_seq::text, 4, '0');

    INSERT INTO public.purchase_orders (
      id,
      company_id,
      po_number,
      supplier_id,
      supplier_name,
      warehouse_id,
      warehouse_name,
      currency,
      exchange_rate,
      status,
      items,
      subtotal,
      tax_amount,
      total_amount,
      expected_date,
      notes,
      payment_term,
      incoterm,
      delivery_location,
      terms_and_conditions,
      approval_tier_required,
      approval_status,
      created_by,
      created_by_name,
      created_at,
      updated_at
    )
    VALUES (
      v_po_id,
      p_company_id,
      v_po_number,
      NULLIF(v_group ->> 'supplierId', '')::uuid,
      COALESCE(v_group ->> 'supplierName', 'Supplier MRP'),
      NULLIF(v_group ->> 'warehouseId', '')::uuid,
      COALESCE(v_group ->> 'warehouseName', p_warehouse_name),
      COALESCE(v_group ->> 'currency', 'IDR'),
      COALESCE((v_group ->> 'exchangeRate')::numeric, 16250),
      'Draft',
      COALESCE(v_group -> 'items', '[]'::jsonb),
      COALESCE((v_group ->> 'subtotal')::numeric, 0),
      COALESCE((v_group ->> 'taxAmount')::numeric, 0),
      COALESCE((v_group ->> 'totalAmount')::numeric, 0),
      COALESCE(NULLIF(v_group ->> 'expectedDate', ''), ''),
      COALESCE(v_group ->> 'notes', 'Draft PO otomatis dari MRP Wizard'),
      COALESCE(v_group ->> 'paymentTerm', 'TOP 30 Hari Kalender'),
      COALESCE(v_group ->> 'incoterm', 'DDP - Franco Lokasi Pembeli'),
      COALESCE(v_group ->> 'deliveryLocation', ''),
      COALESCE(v_group ->> 'termsAndConditions', ''),
      COALESCE(v_group ->> 'approvalTierRequired', 'Manager'),
      'Not Required',
      p_actor_id,
      COALESCE(p_actor_name, 'User Domestiq'),
      v_now,
      v_now
    );

    INSERT INTO public.purchase_order_logs (
      id,
      company_id,
      purchase_order_id,
      action,
      actor_id,
      actor_name,
      note,
      timestamp
    )
    VALUES (
      gen_random_uuid(),
      p_company_id,
      v_po_id,
      'Draft PO Dibuat Otomatis via MRP Wizard',
      p_actor_id,
      COALESCE(p_actor_name, 'User Domestiq'),
      format('Horizon s/d %s · %s', COALESCE(p_horizon_end_date::text, '-'), COALESCE(v_group ->> 'supplierName', '')),
      v_now
    );

    v_created_numbers := array_append(v_created_numbers, v_po_number);
    v_created_ids := array_append(v_created_ids, v_po_id);
    v_total_idr := v_total_idr + COALESCE((v_group ->> 'totalAmountIdr')::numeric, 0);
  END LOOP;

  v_run_number := 'MRP-2026-' || RIGHT(EXTRACT(EPOCH FROM v_now)::bigint::text, 4);

  INSERT INTO public.mrp_runs (
    id,
    company_id,
    run_number,
    horizon_end_date,
    warehouse_id,
    warehouse_name,
    include_draft_orders,
    analyzed_sku_count,
    recommended_sku_count,
    created_po_count,
    created_po_numbers,
    total_estimated_idr,
    notes,
    created_by,
    created_by_name,
    created_at
  )
  VALUES (
    v_run_id,
    p_company_id,
    v_run_number,
    p_horizon_end_date,
    p_warehouse_id,
    COALESCE(p_warehouse_name, 'Semua Gudang (Konsolidasi)'),
    COALESCE(p_include_draft_orders, FALSE),
    COALESCE(p_analyzed_sku_count, 0),
    COALESCE(p_recommended_sku_count, 0),
    array_length(v_created_numbers, 1),
    to_jsonb(v_created_numbers),
    ROUND(v_total_idr, 2),
    format('Konversi %s Draft PO per Supplier dari MRP Wizard', array_length(v_created_numbers, 1)),
    p_actor_id,
    COALESCE(p_actor_name, 'User Domestiq'),
    v_now
  );

  RETURN jsonb_build_object(
    'mrpRunId', v_run_id,
    'mrpRunNumber', v_run_number,
    'createdPoIds', to_jsonb(v_created_ids),
    'createdPoNumbers', to_jsonb(v_created_numbers)
  );
END;
$$;
