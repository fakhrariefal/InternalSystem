-- ============================================================================
-- DOMESTIQ HUB SYSTEM — MANAJEMEN VALUASI PERSEDIAAN (COGS ENGINE) & LANDED COST (TAHAP 3)
-- Path: supabase/migrations/20261204000003_inventory_valuation_landed_cost.sql
--
-- Fitur Utama Setara SAP Business One (General Trading / Impor / Antar-Pulau):
--   1. Tabel `inventory_cost_layers` per produk & gudang (`warehouse_id`) untuk
--      melacak lapisan stok masuk (initial_qty, remaining_qty, base_unit_cost_idr,
--      landed_unit_cost_idr, unit_cost_idr, batch_number, serial_number, expiry_date).
--      Mendukung valuasi FIFO dan Moving Average secara akurat per gudang.
--   2. Tabel `landed_costs` & `landed_cost_allocations` untuk membebankan biaya
--      Bea Masuk, Ongkir Kapal/Kontainer, Asuransi, & Biaya Pelabuhan ke GRPO
--      dan mendistribusikan nilainya ke HPP item secara proporsional
--      ('VALUE' | 'WEIGHT' | 'QTY').
--   3. Fungsi PostgreSQL `fn_recalculate_inventory_valuation()` dan
--      `fn_consume_inventory_layers_for_do()` untuk menghitung ulang HPP setiap
--      kali GRPO / Landed Cost diposting serta mengunci nilai HPP aktual saat DO diposting.
--   4. Integrasi penuh dengan Period Lock (Tahap 2) & Automated Journal Entries (GL).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. PERLUAS KOLOM PRODUK, GRPO ITEMS, DO ITEMS & STOCK MOVEMENTS (BACKWARD COMPATIBLE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS valuation_method TEXT NOT NULL DEFAULT 'MOVING_AVERAGE',
  ADD COLUMN IF NOT EXISTS unit_weight_kg NUMERIC(14,4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS moving_avg_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0;

DO $$
DECLARE
  v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%valuation_method%'
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT IF EXISTS %I;', v_con);
  END LOOP;

  ALTER TABLE public.products
    ADD CONSTRAINT products_valuation_method_check
    CHECK (valuation_method IN ('FIFO', 'MOVING_AVERAGE'));
END $$;

ALTER TABLE public.goods_receipt_items
  ADD COLUMN IF NOT EXISTS landed_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_weight_kg NUMERIC(14,4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS serial_number TEXT DEFAULT '';

ALTER TABLE public.delivery_order_items
  ADD COLUMN IF NOT EXISTS unit_cogs_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_cogs_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cogs_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS batch_number TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS serial_number TEXT DEFAULT '';

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS batch_number TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS serial_number TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS expiry_date TEXT DEFAULT '';

-- ----------------------------------------------------------------------------
-- 1. TABEL INVENTORY COST LAYERS (FIFO & MOVING AVERAGE PER GUDANG + BATCH/SN)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_cost_layers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  goods_receipt_id UUID REFERENCES public.goods_receipts(id) ON DELETE SET NULL,
  goods_receipt_item_id UUID REFERENCES public.goods_receipt_items(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL DEFAULT 'GRPO'
    CHECK (source_type IN ('OPENING', 'GRPO', 'LANDED_COST', 'RETURN', 'ADJUSTMENT')),
  source_document_number TEXT NOT NULL DEFAULT '',
  layer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  valuation_method TEXT NOT NULL DEFAULT 'FIFO'
    CHECK (valuation_method IN ('FIFO', 'MOVING_AVERAGE')),
  initial_qty NUMERIC(18,2) NOT NULL CHECK (initial_qty > 0),
  remaining_qty NUMERIC(18,2) NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= initial_qty + 0.0001),
  base_unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (base_unit_cost_idr >= 0),
  landed_unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (landed_unit_cost_idr >= 0),
  unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_cost_idr >= 0),
  total_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_cost_idr >= 0),
  batch_number TEXT DEFAULT '',
  serial_number TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cost_layers_fifo_lookup
  ON public.inventory_cost_layers(company_id, product_id, warehouse_id, layer_date ASC, created_at ASC)
  WHERE remaining_qty > 0;

CREATE INDEX IF NOT EXISTS idx_cost_layers_grpo
  ON public.inventory_cost_layers(company_id, goods_receipt_id);

CREATE INDEX IF NOT EXISTS idx_cost_layers_batch
  ON public.inventory_cost_layers(company_id, batch_number)
  WHERE batch_number <> '';

-- ----------------------------------------------------------------------------
-- 2. TABEL LANDED COSTS & ALOKASI PROPORSIONAL PER ITEM GRPO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.landed_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  landed_cost_number TEXT NOT NULL,
  goods_receipt_id UUID NOT NULL REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  goods_receipt_number TEXT NOT NULL DEFAULT '',
  purchase_order_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  allocation_method TEXT NOT NULL DEFAULT 'VALUE'
    CHECK (allocation_method IN ('VALUE', 'WEIGHT', 'QTY')),
  posting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR', 'USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  customs_duty_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (customs_duty_idr >= 0),
  ocean_freight_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (ocean_freight_idr >= 0),
  insurance_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (insurance_idr >= 0),
  other_charges_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (other_charges_idr >= 0),
  total_landed_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_landed_cost_idr >= 0),
  charges JSONB NOT NULL DEFAULT '[]'::jsonb,
  vendor_name TEXT DEFAULT '',
  reference_bill_no TEXT DEFAULT '',
  credit_account_type TEXT NOT NULL DEFAULT 'AP'
    CHECK (credit_account_type IN ('AP', 'CASH_BANK', 'GRNI')),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Posted', 'Cancelled')),
  is_posted BOOLEAN NOT NULL DEFAULT FALSE,
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, landed_cost_number)
);

CREATE INDEX IF NOT EXISTS idx_landed_costs_company_date
  ON public.landed_costs(company_id, posting_date DESC);

CREATE INDEX IF NOT EXISTS idx_landed_costs_grpo
  ON public.landed_costs(company_id, goods_receipt_id);

CREATE TABLE IF NOT EXISTS public.landed_cost_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  landed_cost_id UUID NOT NULL REFERENCES public.landed_costs(id) ON DELETE CASCADE,
  goods_receipt_item_id UUID REFERENCES public.goods_receipt_items(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  base_value_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (base_value_idr >= 0),
  weight_kg NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
  allocation_basis_value NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (allocation_basis_value >= 0),
  allocation_ratio NUMERIC(12,6) NOT NULL DEFAULT 0 CHECK (allocation_ratio >= 0),
  allocated_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (allocated_cost_idr >= 0),
  allocated_unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (allocated_unit_cost_idr >= 0),
  new_unit_cost_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (new_unit_cost_idr >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_landed_cost_allocations_lc
  ON public.landed_cost_allocations(company_id, landed_cost_id);

-- ----------------------------------------------------------------------------
-- 3. RLS & PERIOD GUARD TRIGGER PADA TABEL BARU
-- ----------------------------------------------------------------------------
ALTER TABLE public.inventory_cost_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landed_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landed_cost_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inventory_cost_layers_tenant_select ON public.inventory_cost_layers;
CREATE POLICY inventory_cost_layers_tenant_select ON public.inventory_cost_layers
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS inventory_cost_layers_tenant_write ON public.inventory_cost_layers;
CREATE POLICY inventory_cost_layers_tenant_write ON public.inventory_cost_layers
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing')
  );

DROP POLICY IF EXISTS landed_costs_tenant_select ON public.landed_costs;
CREATE POLICY landed_costs_tenant_select ON public.landed_costs
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS landed_costs_tenant_write ON public.landed_costs;
CREATE POLICY landed_costs_tenant_write ON public.landed_costs
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse')
  );

DROP POLICY IF EXISTS landed_cost_allocations_tenant_select ON public.landed_cost_allocations;
CREATE POLICY landed_cost_allocations_tenant_select ON public.landed_cost_allocations
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS landed_cost_allocations_tenant_write ON public.landed_cost_allocations;
CREATE POLICY landed_cost_allocations_tenant_write ON public.landed_cost_allocations
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse')
  );

-- Perluas fn_enforce_open_posting_period agar juga memblokir landed_costs pada periode Locked/Closed
CREATE OR REPLACE FUNCTION public.fn_enforce_open_posting_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_posting_date DATE;
  v_raw_date TEXT;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF TG_OP = 'DELETE' THEN
      v_company_id := OLD.company_id;
      v_posting_date := COALESCE(
        OLD.posting_date,
        CASE WHEN OLD.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(OLD.entry_date, 10)::DATE ELSE NULL END,
        OLD.created_at::DATE,
        CURRENT_DATE
      );
      PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
      RETURN OLD;
    END IF;

    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(
      NEW.posting_date,
      CASE WHEN NEW.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(NEW.entry_date, 10)::DATE ELSE NULL END,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    NEW.posting_date := v_posting_date;
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'journal_entry_lines' THEN
    IF TG_OP = 'DELETE' THEN
      SELECT je.company_id, COALESCE(je.posting_date, CASE WHEN je.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(je.entry_date, 10)::DATE ELSE je.created_at::DATE END)
      INTO v_company_id, v_posting_date
      FROM public.journal_entries je
      WHERE je.id = OLD.journal_entry_id;
      PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
      RETURN OLD;
    END IF;

    SELECT je.company_id, COALESCE(je.posting_date, CASE WHEN je.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(je.entry_date, 10)::DATE ELSE je.created_at::DATE END)
    INTO v_company_id, v_posting_date
    FROM public.journal_entries je
    WHERE je.id = NEW.journal_entry_id;
    PERFORM public.fn_assert_open_posting_period(COALESCE(v_company_id, NEW.company_id), v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'goods_receipts' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.receipt_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'delivery_orders' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.delivery_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'landed_costs' THEN
    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(NEW.posting_date, NEW.posted_at::DATE, NEW.created_at::DATE, CURRENT_DATE);
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME IN ('ap_invoices', 'ar_invoices') THEN
    v_company_id := NEW.company_id;
    IF TG_OP = 'UPDATE'
       AND OLD.status IN ('Open', 'Partially Paid', 'Paid')
       AND NEW.issue_date = OLD.issue_date
       AND NEW.total_amount = OLD.total_amount
    THEN
      RETURN NEW;
    END IF;
    v_raw_date := NULLIF(NEW.issue_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'document_returns' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.return_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'invoices' THEN
    v_company_id := NEW.company_id;
    IF TG_OP = 'UPDATE'
       AND NEW.issue_date = OLD.issue_date
       AND NEW.total_amount = OLD.total_amount
       AND (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.balance_due IS DISTINCT FROM OLD.balance_due)
    THEN
      RETURN NEW;
    END IF;
    v_raw_date := NULLIF(NEW.issue_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'invoice_payments' THEN
    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(NEW.paid_at::DATE, CURRENT_DATE);
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'stock_movements' THEN
    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(NEW.created_at::DATE, CURRENT_DATE);
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_open_posting_period_landed_costs ON public.landed_costs;
CREATE TRIGGER trg_enforce_open_posting_period_landed_costs
  BEFORE INSERT OR UPDATE ON public.landed_costs
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

-- ----------------------------------------------------------------------------
-- 4. FUNGSI COGS ENGINE: HITUNG ULANG MOVING AVERAGE & KONSUMSI LAYER FIFO/AVG
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_recalculate_inventory_valuation(
  p_company_id UUID,
  p_product_id UUID,
  p_warehouse_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod RECORD;
  v_fx NUMERIC(18,4) := 16250;
  v_total_qty NUMERIC(18,2) := 0;
  v_total_val_idr NUMERIC(18,2) := 0;
  v_wh_qty NUMERIC(18,2) := 0;
  v_wh_val_idr NUMERIC(18,2) := 0;
  v_avg_global_idr NUMERIC(18,2) := 0;
  v_avg_wh_idr NUMERIC(18,2) := 0;
BEGIN
  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id AND company_id = p_company_id
  FOR UPDATE;

  IF v_prod.id IS NULL THEN
    RETURN jsonb_build_object('updated', FALSE);
  END IF;

  SELECT COALESCE(default_exchange_rate_usd_idr, 16250) INTO v_fx
  FROM public.companies
  WHERE id = p_company_id
  LIMIT 1;

  SELECT
    COALESCE(SUM(remaining_qty), 0),
    COALESCE(SUM(remaining_qty * unit_cost_idr), 0)
  INTO v_total_qty, v_total_val_idr
  FROM public.inventory_cost_layers
  WHERE company_id = p_company_id
    AND product_id = p_product_id
    AND remaining_qty > 0;

  IF p_warehouse_id IS NOT NULL THEN
    SELECT
      COALESCE(SUM(remaining_qty), 0),
      COALESCE(SUM(remaining_qty * unit_cost_idr), 0)
    INTO v_wh_qty, v_wh_val_idr
    FROM public.inventory_cost_layers
    WHERE company_id = p_company_id
      AND product_id = p_product_id
      AND warehouse_id = p_warehouse_id
      AND remaining_qty > 0;
  END IF;

  IF v_total_qty > 0 THEN
    v_avg_global_idr := ROUND((v_total_val_idr / v_total_qty)::NUMERIC, 2);
    UPDATE public.products
    SET
      moving_avg_cost_idr = v_avg_global_idr,
      buy_price = CASE
        WHEN COALESCE(currency, 'IDR') = 'USD'
        THEN ROUND((v_avg_global_idr / GREATEST(1, v_fx))::NUMERIC, 2)
        ELSE v_avg_global_idr
      END,
      updated_at = NOW()
    WHERE id = p_product_id AND company_id = p_company_id;
  ELSE
    v_avg_global_idr := COALESCE(NULLIF(v_prod.moving_avg_cost_idr, 0),
      CASE WHEN v_prod.currency = 'USD' THEN ROUND((v_prod.buy_price * v_fx)::NUMERIC, 2) ELSE v_prod.buy_price END,
      0
    );
  END IF;

  IF v_wh_qty > 0 THEN
    v_avg_wh_idr := ROUND((v_wh_val_idr / v_wh_qty)::NUMERIC, 2);
  ELSE
    v_avg_wh_idr := v_avg_global_idr;
  END IF;

  RETURN jsonb_build_object(
    'updated', TRUE,
    'product_id', p_product_id,
    'global_remaining_qty', v_total_qty,
    'global_valuation_idr', ROUND(v_total_val_idr, 2),
    'moving_avg_cost_idr', v_avg_global_idr,
    'warehouse_remaining_qty', v_wh_qty,
    'warehouse_valuation_idr', ROUND(v_wh_val_idr, 2),
    'warehouse_moving_avg_idr', v_avg_wh_idr
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_consume_inventory_layers_for_do(
  p_company_id UUID,
  p_product_id UUID,
  p_warehouse_id UUID,
  p_qty NUMERIC,
  p_valuation_method TEXT DEFAULT NULL,
  p_preferred_batch TEXT DEFAULT NULL
)
RETURNS TABLE(
  unit_cogs_idr NUMERIC,
  total_cogs_idr NUMERIC,
  layers_consumed INTEGER,
  resolved_batch_number TEXT,
  resolved_serial_number TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod RECORD;
  v_method TEXT;
  v_fx NUMERIC(18,4) := 16250;
  v_needed NUMERIC(18,2) := GREATEST(0, COALESCE(p_qty, 0));
  v_layer RECORD;
  v_take NUMERIC(18,2);
  v_consumed_qty NUMERIC(18,2) := 0;
  v_accum_cogs_idr NUMERIC(18,2) := 0;
  v_layers_cnt INTEGER := 0;
  v_first_batch TEXT := '';
  v_first_serial TEXT := '';
  v_wh_qty NUMERIC(18,2) := 0;
  v_wh_val_idr NUMERIC(18,2) := 0;
  v_mavg_unit_idr NUMERIC(18,2) := 0;
  v_fallback_unit_idr NUMERIC(18,2) := 0;
BEGIN
  IF v_needed <= 0 THEN
    unit_cogs_idr := 0;
    total_cogs_idr := 0;
    layers_consumed := 0;
    resolved_batch_number := '';
    resolved_serial_number := '';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id AND company_id = p_company_id;

  SELECT COALESCE(default_exchange_rate_usd_idr, 16250) INTO v_fx
  FROM public.companies
  WHERE id = p_company_id
  LIMIT 1;

  v_method := COALESCE(NULLIF(p_valuation_method, ''), NULLIF(v_prod.valuation_method, ''), 'MOVING_AVERAGE');
  v_fallback_unit_idr := COALESCE(
    NULLIF(v_prod.moving_avg_cost_idr, 0),
    CASE
      WHEN COALESCE(v_prod.currency, 'IDR') = 'USD'
      THEN ROUND((COALESCE(v_prod.buy_price, 0) * GREATEST(1, v_fx))::NUMERIC, 2)
      ELSE COALESCE(v_prod.buy_price, 0)
    END,
    0
  );

  SELECT
    COALESCE(SUM(remaining_qty), 0),
    COALESCE(SUM(remaining_qty * unit_cost_idr), 0)
  INTO v_wh_qty, v_wh_val_idr
  FROM public.inventory_cost_layers
  WHERE company_id = p_company_id
    AND product_id = p_product_id
    AND warehouse_id = p_warehouse_id
    AND remaining_qty > 0;

  IF v_method = 'MOVING_AVERAGE' AND v_wh_qty > 0 THEN
    v_mavg_unit_idr := ROUND((v_wh_val_idr / v_wh_qty)::NUMERIC, 2);
  END IF;

  FOR v_layer IN
    SELECT *
    FROM public.inventory_cost_layers
    WHERE company_id = p_company_id
      AND product_id = p_product_id
      AND warehouse_id = p_warehouse_id
      AND remaining_qty > 0
    ORDER BY
      CASE WHEN NULLIF(p_preferred_batch, '') IS NOT NULL AND batch_number = p_preferred_batch THEN 0 ELSE 1 END ASC,
      layer_date ASC,
      created_at ASC,
      id ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_needed <= 0.0001;

    v_take := LEAST(v_needed, v_layer.remaining_qty);
    IF v_take <= 0 THEN
      CONTINUE;
    END IF;

    UPDATE public.inventory_cost_layers
    SET
      remaining_qty = ROUND(GREATEST(0, remaining_qty - v_take)::NUMERIC, 2),
      total_cost_idr = ROUND(GREATEST(0, (remaining_qty - v_take) * unit_cost_idr)::NUMERIC, 2),
      updated_at = NOW()
    WHERE id = v_layer.id AND company_id = p_company_id;

    v_layers_cnt := v_layers_cnt + 1;
    v_consumed_qty := v_consumed_qty + v_take;
    v_needed := v_needed - v_take;

    IF v_method = 'MOVING_AVERAGE' AND v_mavg_unit_idr > 0 THEN
      v_accum_cogs_idr := v_accum_cogs_idr + ROUND((v_take * v_mavg_unit_idr)::NUMERIC, 2);
    ELSE
      v_accum_cogs_idr := v_accum_cogs_idr + ROUND((v_take * COALESCE(v_layer.unit_cost_idr, v_fallback_unit_idr))::NUMERIC, 2);
    END IF;

    IF v_first_batch = '' AND NULLIF(v_layer.batch_number, '') IS NOT NULL THEN
      v_first_batch := v_layer.batch_number;
    END IF;
    IF v_first_serial = '' AND NULLIF(v_layer.serial_number, '') IS NOT NULL THEN
      v_first_serial := v_layer.serial_number;
    END IF;
  END LOOP;

  -- Fallback jika sebagian/seluruh stok berasal dari saldo awal sebelum Cost Layers diinisialisasi
  IF v_needed > 0.0001 THEN
    v_accum_cogs_idr := v_accum_cogs_idr + ROUND((v_needed * v_fallback_unit_idr)::NUMERIC, 2);
    v_consumed_qty := v_consumed_qty + v_needed;
  END IF;

  total_cogs_idr := ROUND(v_accum_cogs_idr, 2);
  unit_cogs_idr := CASE
    WHEN v_consumed_qty > 0 THEN ROUND((total_cogs_idr / v_consumed_qty)::NUMERIC, 2)
    ELSE v_fallback_unit_idr
  END;
  layers_consumed := v_layers_cnt;
  resolved_batch_number := COALESCE(NULLIF(p_preferred_batch, ''), v_first_batch, '');
  resolved_serial_number := COALESCE(v_first_serial, '');
  RETURN NEXT;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. UPDATE ATOMIC RPC: rpc_post_goods_receipt (COST LAYER + BATCH + AUTO GL + VALUATION)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_goods_receipt(
  p_grpo_id UUID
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
  v_grpo RECORD;
  v_po RECORD;
  v_item RECORD;
  v_prod RECORD;
  v_po_items JSONB;
  v_po_elem JSONB;
  v_idx INTEGER;
  v_match_idx INTEGER;
  v_item_count INTEGER := 0;
  v_po_ordered_qty NUMERIC(18,2);
  v_po_fulfilled_qty NUMERIC(18,2);
  v_sum_posted_qty NUMERIC(18,2);
  v_already_received NUMERIC(18,2);
  v_has_prior_grpo BOOLEAN;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_all_fulfilled BOOLEAN := TRUE;
  v_any_fulfilled BOOLEAN := FALSE;
  v_next_po_status TEXT;
  v_wh_name TEXT := '';
  v_mov_count INTEGER := 0;
  v_fx_rate NUMERIC(18,4);
  v_inventory_value_idr NUMERIC(18,2) := 0;
  v_unit_cost_idr NUMERIC(18,2);
  v_line_idr NUMERIC(18,2);
  v_posting_date DATE;
  v_gl_det RECORD;
  v_inv_acc RECORD;
  v_grni_acc RECORD;
  v_journal_id UUID;
  v_layers_created INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting Goods Receipt (GRPO)', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_grpo
  FROM public.goods_receipts
  WHERE id = p_grpo_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_grpo.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen GRPO tidak ditemukan pada tenant ini';
  END IF;
  IF v_grpo.is_posted OR v_grpo.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'GRPO % sudah diposting atau dibatalkan (status: %)', v_grpo.grpo_number, v_grpo.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_grpo.receipt_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_grpo.receipt_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = v_grpo.purchase_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_po.id IS NULL THEN
    RAISE EXCEPTION 'Purchase Order referensi tidak ditemukan';
  END IF;
  IF v_po.status IN ('Draft', 'Submitted', 'Cancelled', 'Closed') THEN
    RAISE EXCEPTION 'Purchase Order % berstatus % dan tidak dapat menerima barang', v_po.po_number, v_po.status;
  END IF;

  IF v_grpo.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_grpo.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_grpo.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  v_fx_rate := CASE WHEN COALESCE(v_grpo.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_grpo.exchange_rate, v_po.exchange_rate, 16250)) END;
  v_po_items := COALESCE(v_po.items, '[]'::jsonb);

  SELECT EXISTS (
    SELECT 1
    FROM public.goods_receipts gr
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND gr.id <> v_grpo.id
  ) INTO v_has_prior_grpo;

  FOR v_item IN
    SELECT *
    FROM public.goods_receipt_items
    WHERE goods_receipt_id = v_grpo.id AND company_id = v_company_id
    ORDER BY po_item_index ASC, id ASC
    FOR UPDATE
  LOOP
    v_item_count := v_item_count + 1;

    IF v_item.received_qty IS NULL OR v_item.received_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas terima pada item % harus lebih dari 0', v_item.product_name;
    END IF;

    v_match_idx := NULL;
    IF v_item.po_item_index >= 0 AND v_item.po_item_index < jsonb_array_length(v_po_items) THEN
      v_po_elem := v_po_items -> v_item.po_item_index;
      IF v_item.product_id IS NULL OR NULLIF(v_po_elem->>'productId', '')::UUID = v_item.product_id THEN
        v_match_idx := v_item.po_item_index;
      END IF;
    END IF;

    IF v_match_idx IS NULL AND v_item.product_id IS NOT NULL THEN
      FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_po_items) - 1) LOOP
        v_po_elem := v_po_items -> v_idx;
        IF NULLIF(v_po_elem->>'productId', '')::UUID = v_item.product_id THEN
          v_match_idx := v_idx;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_match_idx IS NULL THEN
      RAISE EXCEPTION 'Item % tidak ditemukan pada Purchase Order %', v_item.product_name, v_po.po_number;
    END IF;

    v_po_elem := v_po_items -> v_match_idx;
    v_po_ordered_qty := COALESCE((v_po_elem->>'qty')::NUMERIC, 0);
    v_po_fulfilled_qty := COALESCE((v_po_elem->>'fulfilledQty')::NUMERIC, 0);

    SELECT COALESCE(SUM(GREATEST(0, gri.received_qty - gri.returned_qty)), 0)
    INTO v_sum_posted_qty
    FROM public.goods_receipt_items gri
    JOIN public.goods_receipts gr ON gr.id = gri.goods_receipt_id
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND gr.id <> v_grpo.id
      AND (
        gri.po_item_index = v_match_idx
        OR (v_item.product_id IS NOT NULL AND gri.product_id = v_item.product_id)
      );

    IF v_has_prior_grpo THEN
      v_already_received := GREATEST(v_sum_posted_qty, v_po_fulfilled_qty);
    ELSE
      v_already_received := v_po_fulfilled_qty;
    END IF;

    IF v_already_received + v_item.received_qty > v_po_ordered_qty + 0.0001 THEN
      RAISE EXCEPTION 'Over-receipt ditolak untuk %: sisa open PO hanya %, mencoba terima %',
        v_item.product_name,
        ROUND((v_po_ordered_qty - v_already_received)::NUMERIC, 2),
        v_item.received_qty;
    END IF;

    v_unit_cost_idr := ROUND((COALESCE(v_item.unit_price, 0) * v_fx_rate)::NUMERIC, 2);

    IF NOT COALESCE(v_item.is_service, FALSE) THEN
      v_line_idr := ROUND((v_item.received_qty * v_unit_cost_idr)::NUMERIC, 2);
      v_inventory_value_idr := v_inventory_value_idr + v_line_idr;
    END IF;

    IF NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
      IF v_grpo.warehouse_id IS NULL THEN
        RAISE EXCEPTION 'Gudang tujuan wajib diisi untuk penerimaan barang fisik (%)', v_item.product_name;
      END IF;

      SELECT * INTO v_prod
      FROM public.products
      WHERE id = v_item.product_id AND company_id = v_company_id
      FOR UPDATE;

      IF v_prod.id IS NULL THEN
        RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
      END IF;

      IF NOT COALESCE(v_prod.is_service, FALSE) THEN
        v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_grpo.warehouse_id::text)::NUMERIC, 0);
        v_after_qty := ROUND((v_before_qty + v_item.received_qty)::NUMERIC, 2);

        UPDATE public.products
        SET
          warehouse_stocks = jsonb_set(
            COALESCE(warehouse_stocks, '{}'::jsonb),
            ARRAY[v_grpo.warehouse_id::text],
            to_jsonb(v_after_qty),
            TRUE
          ),
          updated_at = NOW()
        WHERE id = v_prod.id AND company_id = v_company_id;

        -- Buat Cost Layer persediaan untuk pelacakan FIFO & Moving Average per gudang
        INSERT INTO public.inventory_cost_layers (
          company_id, product_id, warehouse_id, goods_receipt_id, goods_receipt_item_id,
          source_type, source_document_number, layer_date, valuation_method,
          initial_qty, remaining_qty, base_unit_cost_idr, landed_unit_cost_idr,
          unit_cost_idr, total_cost_idr, batch_number, serial_number, expiry_date,
          notes, created_by
        ) VALUES (
          v_company_id, v_prod.id, v_grpo.warehouse_id, v_grpo.id, v_item.id,
          'GRPO', v_grpo.grpo_number, v_posting_date, COALESCE(v_prod.valuation_method, 'MOVING_AVERAGE'),
          v_item.received_qty, v_item.received_qty, v_unit_cost_idr, 0,
          v_unit_cost_idr, ROUND((v_item.received_qty * v_unit_cost_idr)::NUMERIC, 2),
          COALESCE(v_item.batch_number, ''), COALESCE(v_item.serial_number, ''), COALESCE(v_item.expiry_date, ''),
          'Layer stok masuk dari ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ')',
          v_actor_id
        );
        v_layers_created := v_layers_created + 1;

        -- Jika ada informasi batch/serial/expired, catat pada inventory_batches
        IF NULLIF(v_item.batch_number, '') IS NOT NULL
           OR NULLIF(v_item.serial_number, '') IS NOT NULL
           OR NULLIF(v_item.expiry_date, '') IS NOT NULL
        THEN
          INSERT INTO public.inventory_batches (
            company_id, product_id, product_sku, product_name,
            warehouse_id, warehouse_name, batch_number, serial_number,
            qty, expiry_date, status, notes, created_by
          ) VALUES (
            v_company_id, v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku),
            COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
            v_grpo.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_grpo.warehouse_name, ''),
            COALESCE(NULLIF(v_item.batch_number, ''), 'LOT-' || v_grpo.grpo_number),
            COALESCE(v_item.serial_number, ''),
            v_item.received_qty, COALESCE(v_item.expiry_date, ''), 'Active',
            'Auto-batch dari GRPO ' || v_grpo.grpo_number, v_actor_id
          );
        END IF;

        -- Hitung ulang Moving Average & HPP produk
        PERFORM public.fn_recalculate_inventory_valuation(v_company_id, v_prod.id, v_grpo.warehouse_id);

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
          company_id, movement_number, type, reference_type, reference_id, reference_number,
          product_id, product_sku, product_name, warehouse_id, warehouse_name,
          quantity_delta, before_qty, after_qty, unit_cost, unit_cost_idr, total_cost_idr,
          batch_number, serial_number, expiry_date, notes, created_by, created_by_name
        ) VALUES (
          v_company_id,
          'MOV-GR-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_RECEIPT', 'GOODS_RECEIPT', v_grpo.id, v_grpo.grpo_number,
          v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku), COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_grpo.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_grpo.warehouse_name, ''),
          v_item.received_qty, v_before_qty, v_after_qty,
          v_unit_cost_idr, v_unit_cost_idr, ROUND((v_item.received_qty * v_unit_cost_idr)::NUMERIC, 2),
          COALESCE(v_item.batch_number, ''), COALESCE(v_item.serial_number, ''), COALESCE(v_item.expiry_date, ''),
          'Posting GRPO ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ')',
          v_actor_id, COALESCE(v_actor_name, '')
        );
      END IF;
    END IF;

    v_po_elem := jsonb_set(
      v_po_elem,
      '{fulfilledQty}',
      to_jsonb(ROUND((v_already_received + v_item.received_qty)::NUMERIC, 2)),
      TRUE
    );
    v_po_items := jsonb_set(v_po_items, ARRAY[v_match_idx::text], v_po_elem, FALSE);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'GRPO % tidak memiliki baris item untuk diposting', v_grpo.grpo_number;
  END IF;

  FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_po_items) - 1) LOOP
    v_po_elem := v_po_items -> v_idx;
    v_po_ordered_qty := COALESCE((v_po_elem->>'qty')::NUMERIC, 0);
    v_po_fulfilled_qty := COALESCE((v_po_elem->>'fulfilledQty')::NUMERIC, 0);
    IF v_po_fulfilled_qty > 0 THEN
      v_any_fulfilled := TRUE;
    END IF;
    IF v_po_fulfilled_qty + 0.0001 < v_po_ordered_qty THEN
      v_all_fulfilled := FALSE;
    END IF;
  END LOOP;

  IF v_all_fulfilled AND v_any_fulfilled THEN
    v_next_po_status := 'Fully Received';
  ELSIF v_any_fulfilled THEN
    v_next_po_status := 'Partially Received';
  ELSE
    v_next_po_status := v_po.status;
  END IF;

  UPDATE public.purchase_orders
  SET items = v_po_items, status = v_next_po_status, updated_at = NOW()
  WHERE id = v_po.id AND company_id = v_company_id;

  UPDATE public.goods_receipts
  SET is_posted = TRUE, status = 'Open', posted_at = NOW(), posted_by = v_actor_id, updated_at = NOW()
  WHERE id = v_grpo.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr Persediaan / Cr GRNI
  IF v_inventory_value_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit'
    );
    SELECT * INTO v_grni_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.grni_account_id, ARRAY['2102', '2101'], 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit'
    );

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Pembelian (AP)',
      'GRPO',
      'GOODS_RECEIPT',
      v_grpo.id,
      v_grpo.grpo_number,
      'Penerimaan Barang GRPO ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ' - ' || COALESCE(v_grpo.supplier_name, '') || ')',
      jsonb_build_array(
        jsonb_build_object(
          'accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name,
          'debitIdr', v_inventory_value_idr, 'creditIdr', 0,
          'currency', COALESCE(v_grpo.currency, 'IDR'), 'exchangeRate', v_fx_rate,
          'memo', 'Masuk Persediaan GRPO ' || v_grpo.grpo_number
        ),
        jsonb_build_object(
          'accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name,
          'debitIdr', 0, 'creditIdr', v_inventory_value_idr,
          'currency', COALESCE(v_grpo.currency, 'IDR'), 'exchangeRate', v_fx_rate,
          'memo', 'Akrual GRNI menunggu A/P Invoice (' || v_po.po_number || ')'
        )
      ),
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'goods_receipt_id', v_grpo.id,
    'grpo_number', v_grpo.grpo_number,
    'grpo_status', 'Open',
    'purchase_order_id', v_po.id,
    'po_status', v_next_po_status,
    'items_posted', v_item_count,
    'cost_layers_created', v_layers_created,
    'stock_movements_created', v_mov_count,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. ATOMIC RPC: rpc_post_landed_cost (ALOKASI PROPORSIONAL VALUE/WEIGHT/QTY + RECALC HPP + AUTO GL)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_landed_cost(
  p_landed_cost_id UUID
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
  v_lc RECORD;
  v_grpo RECORD;
  v_posting_date DATE;
  v_grpo_fx NUMERIC(18,4);
  v_total_lc_idr NUMERIC(18,2);
  v_total_basis NUMERIC(18,4) := 0;
  v_phys_count INTEGER := 0;
  v_running_idx INTEGER := 0;
  v_allocated_sum NUMERIC(18,2) := 0;
  v_item RECORD;
  v_prod RECORD;
  v_item_basis NUMERIC(18,4);
  v_item_value_idr NUMERIC(18,2);
  v_item_weight_kg NUMERIC(14,4);
  v_ratio NUMERIC(12,6);
  v_alloc_idr NUMERIC(18,2);
  v_alloc_unit_idr NUMERIC(18,2);
  v_layer RECORD;
  v_new_layer_unit_idr NUMERIC(18,2);
  v_inv_portion_idr NUMERIC(18,2) := 0;
  v_cogs_portion_idr NUMERIC(18,2) := 0;
  v_rem_ratio NUMERIC(12,6);
  v_gl_det RECORD;
  v_inv_acc RECORD;
  v_cogs_acc RECORD;
  v_credit_acc RECORD;
  v_journal_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
  v_alloc_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting Landed Cost', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_lc
  FROM public.landed_costs
  WHERE id = p_landed_cost_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_lc.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen Landed Cost tidak ditemukan pada tenant ini';
  END IF;
  IF v_lc.is_posted OR v_lc.status <> 'Draft' THEN
    RAISE EXCEPTION 'Landed Cost % sudah diposting atau dibatalkan (status: %)', v_lc.landed_cost_number, v_lc.status;
  END IF;

  v_posting_date := COALESCE(v_lc.posting_date, CURRENT_DATE);
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  v_total_lc_idr := ROUND(GREATEST(0,
    COALESCE(v_lc.total_landed_cost_idr, 0),
    COALESCE(v_lc.customs_duty_idr, 0) + COALESCE(v_lc.ocean_freight_idr, 0) + COALESCE(v_lc.insurance_idr, 0) + COALESCE(v_lc.other_charges_idr, 0)
  )::NUMERIC, 2);

  IF v_total_lc_idr <= 0 THEN
    RAISE EXCEPTION 'Total biaya Landed Cost (%) harus lebih besar dari Rp 0', v_lc.landed_cost_number;
  END IF;

  SELECT * INTO v_grpo
  FROM public.goods_receipts
  WHERE id = v_lc.goods_receipt_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_grpo.id IS NULL THEN
    RAISE EXCEPTION 'GRPO referensi tidak ditemukan untuk Landed Cost %', v_lc.landed_cost_number;
  END IF;
  IF NOT COALESCE(v_grpo.is_posted, FALSE) OR v_grpo.status = 'Cancelled' THEN
    RAISE EXCEPTION 'GRPO % harus berstatus Posted sebelum dibebani Landed Cost', v_grpo.grpo_number;
  END IF;

  v_grpo_fx := CASE WHEN COALESCE(v_grpo.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_grpo.exchange_rate, 16250)) END;

  -- Hitung total basis alokasi di seluruh item fisik GRPO
  FOR v_item IN
    SELECT gri.*, COALESCE(p.unit_weight_kg, gri.unit_weight_kg, 1) AS resolved_unit_weight_kg
    FROM public.goods_receipt_items gri
    LEFT JOIN public.products p ON p.id = gri.product_id AND p.company_id = v_company_id
    WHERE gri.goods_receipt_id = v_grpo.id
      AND gri.company_id = v_company_id
      AND NOT COALESCE(gri.is_service, FALSE)
      AND gri.received_qty > 0
    ORDER BY gri.po_item_index ASC, gri.id ASC
  LOOP
    v_phys_count := v_phys_count + 1;
    v_item_value_idr := ROUND((v_item.received_qty * COALESCE(v_item.unit_price, 0) * v_grpo_fx)::NUMERIC, 2);
    v_item_weight_kg := ROUND((v_item.received_qty * GREATEST(0.0001, COALESCE(v_item.resolved_unit_weight_kg, 1)))::NUMERIC, 4);

    v_total_basis := v_total_basis + CASE v_lc.allocation_method
      WHEN 'WEIGHT' THEN v_item_weight_kg
      WHEN 'QTY' THEN v_item.received_qty
      ELSE GREATEST(v_item_value_idr, 1)
    END;
  END LOOP;

  IF v_phys_count = 0 OR v_total_basis <= 0 THEN
    RAISE EXCEPTION 'GRPO % tidak memiliki item fisik yang valid untuk alokasi Landed Cost', v_grpo.grpo_number;
  END IF;

  DELETE FROM public.landed_cost_allocations
  WHERE landed_cost_id = v_lc.id AND company_id = v_company_id;

  FOR v_item IN
    SELECT gri.*, COALESCE(p.unit_weight_kg, gri.unit_weight_kg, 1) AS resolved_unit_weight_kg
    FROM public.goods_receipt_items gri
    LEFT JOIN public.products p ON p.id = gri.product_id AND p.company_id = v_company_id
    WHERE gri.goods_receipt_id = v_grpo.id
      AND gri.company_id = v_company_id
      AND NOT COALESCE(gri.is_service, FALSE)
      AND gri.received_qty > 0
    ORDER BY gri.po_item_index ASC, gri.id ASC
    FOR UPDATE OF gri
  LOOP
    v_running_idx := v_running_idx + 1;
    v_item_value_idr := ROUND((v_item.received_qty * COALESCE(v_item.unit_price, 0) * v_grpo_fx)::NUMERIC, 2);
    v_item_weight_kg := ROUND((v_item.received_qty * GREATEST(0.0001, COALESCE(v_item.resolved_unit_weight_kg, 1)))::NUMERIC, 4);

    v_item_basis := CASE v_lc.allocation_method
      WHEN 'WEIGHT' THEN v_item_weight_kg
      WHEN 'QTY' THEN v_item.received_qty
      ELSE GREATEST(v_item_value_idr, 1)
    END;

    v_ratio := ROUND((v_item_basis / v_total_basis)::NUMERIC, 6);
    IF v_running_idx = v_phys_count THEN
      v_alloc_idr := ROUND((v_total_lc_idr - v_allocated_sum)::NUMERIC, 2);
    ELSE
      v_alloc_idr := ROUND((v_total_lc_idr * (v_item_basis / v_total_basis))::NUMERIC, 2);
      v_allocated_sum := v_allocated_sum + v_alloc_idr;
    END IF;

    v_alloc_unit_idr := ROUND((v_alloc_idr / GREATEST(0.0001, v_item.received_qty))::NUMERIC, 2);

    -- Akumulasi landed cost ke baris GRPO item
    UPDATE public.goods_receipt_items
    SET landed_cost_idr = ROUND((COALESCE(landed_cost_idr, 0) + v_alloc_idr)::NUMERIC, 2)
    WHERE id = v_item.id AND company_id = v_company_id;

    -- Update Cost Layer milik baris GRPO item (pisahkan porsi sisa gudang vs yang terlanjur dikirim)
    SELECT * INTO v_layer
    FROM public.inventory_cost_layers
    WHERE company_id = v_company_id
      AND goods_receipt_item_id = v_item.id
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_layer.id IS NOT NULL THEN
      v_rem_ratio := CASE
        WHEN v_layer.initial_qty > 0 THEN LEAST(1, GREATEST(0, v_layer.remaining_qty / v_layer.initial_qty))
        ELSE 1
      END;
      v_inv_portion_idr := v_inv_portion_idr + ROUND((v_alloc_idr * v_rem_ratio)::NUMERIC, 2);
      v_cogs_portion_idr := v_cogs_portion_idr + ROUND((v_alloc_idr - ROUND((v_alloc_idr * v_rem_ratio)::NUMERIC, 2))::NUMERIC, 2);

      v_new_layer_unit_idr := ROUND((COALESCE(v_layer.unit_cost_idr, 0) + v_alloc_unit_idr)::NUMERIC, 2);

      UPDATE public.inventory_cost_layers
      SET
        landed_unit_cost_idr = ROUND((COALESCE(landed_unit_cost_idr, 0) + v_alloc_unit_idr)::NUMERIC, 2),
        unit_cost_idr = v_new_layer_unit_idr,
        total_cost_idr = ROUND((remaining_qty * v_new_layer_unit_idr)::NUMERIC, 2),
        notes = TRIM(BOTH ' ' FROM COALESCE(notes, '') || ' | +' || v_lc.landed_cost_number),
        updated_at = NOW()
      WHERE id = v_layer.id AND company_id = v_company_id;
    ELSE
      v_inv_portion_idr := v_inv_portion_idr + v_alloc_idr;
      v_new_layer_unit_idr := ROUND(((COALESCE(v_item.unit_price, 0) * v_grpo_fx) + v_alloc_unit_idr)::NUMERIC, 2);
    END IF;

    INSERT INTO public.landed_cost_allocations (
      company_id, landed_cost_id, goods_receipt_item_id, product_id, sku, product_name,
      warehouse_id, qty, base_value_idr, weight_kg, allocation_basis_value, allocation_ratio,
      allocated_cost_idr, allocated_unit_cost_idr, new_unit_cost_idr
    ) VALUES (
      v_company_id, v_lc.id, v_item.id, v_item.product_id, v_item.sku, v_item.product_name,
      v_grpo.warehouse_id, v_item.received_qty, v_item_value_idr, v_item_weight_kg, v_item_basis, v_ratio,
      v_alloc_idr, v_alloc_unit_idr, v_new_layer_unit_idr
    );
    v_alloc_count := v_alloc_count + 1;

    IF v_item.product_id IS NOT NULL THEN
      PERFORM public.fn_recalculate_inventory_valuation(v_company_id, v_item.product_id, v_grpo.warehouse_id);
    END IF;
  END LOOP;

  -- Pastikan total debit jurnal sama persis dengan v_total_lc_idr
  v_cogs_portion_idr := ROUND(GREATEST(0, v_total_lc_idr - v_inv_portion_idr)::NUMERIC, 2);

  UPDATE public.landed_costs
  SET
    total_landed_cost_idr = v_total_lc_idr,
    is_posted = TRUE,
    status = 'Posted',
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_lc.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL seimbang: Dr Persediaan (+ Dr COGS jika ada yg sdh keluar) / Cr AP or Bank
  SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
  SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(
    v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit'
  );
  SELECT * INTO v_cogs_acc FROM public.fn_pick_coa_account(
    v_company_id, v_gl_det.cogs_account_id, ARRAY['5101'], 'Harga Pokok Penjualan (HPP)', 'Beban', 'Debit'
  );

  IF v_lc.credit_account_type = 'CASH_BANK' THEN
    SELECT * INTO v_credit_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.default_cash_bank_account_id, ARRAY['1102', '1103', '1101'], 'Bank Mandiri Korporat', 'Aset', 'Debit'
    );
  ELSIF v_lc.credit_account_type = 'GRNI' THEN
    SELECT * INTO v_credit_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.grni_account_id, ARRAY['2102', '2101'], 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit'
    );
  ELSE
    SELECT * INTO v_credit_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit'
    );
  END IF;

  IF v_inv_portion_idr > 0 THEN
    v_journal_lines := v_journal_lines || jsonb_build_array(
      jsonb_build_object(
        'accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name,
        'debitIdr', v_inv_portion_idr, 'creditIdr', 0,
        'currency', 'IDR', 'exchangeRate', 1,
        'memo', 'Kapitalisasi Landed Cost ' || v_lc.landed_cost_number || ' ke Persediaan'
      )
    );
  END IF;

  IF v_cogs_portion_idr > 0 THEN
    v_journal_lines := v_journal_lines || jsonb_build_array(
      jsonb_build_object(
        'accountId', v_cogs_acc.account_id, 'accountCode', v_cogs_acc.account_code, 'accountName', v_cogs_acc.account_name,
        'debitIdr', v_cogs_portion_idr, 'creditIdr', 0,
        'currency', 'IDR', 'exchangeRate', 1,
        'memo', 'Penyesuaian HPP porsi stok terjual (' || v_lc.landed_cost_number || ')'
      )
    );
  END IF;

  v_journal_lines := v_journal_lines || jsonb_build_array(
    jsonb_build_object(
      'accountId', v_credit_acc.account_id, 'accountCode', v_credit_acc.account_code, 'accountName', v_credit_acc.account_name,
      'debitIdr', 0, 'creditIdr', v_total_lc_idr,
      'currency', 'IDR', 'exchangeRate', 1,
      'memo', 'Beban Landed Cost ' || COALESCE(NULLIF(v_lc.vendor_name, ''), 'Forwarder / Bea Cukai') || ' (' || v_grpo.grpo_number || ')'
    )
  );

  v_journal_id := public.fn_create_auto_journal_entry(
    v_company_id,
    v_posting_date,
    'Pembelian (AP)',
    'LANDED_COST',
    'LANDED_COST',
    v_lc.id,
    v_lc.landed_cost_number,
    'Alokasi Landed Cost ' || v_lc.landed_cost_number || ' ke GRPO ' || v_grpo.grpo_number || ' (' || v_lc.allocation_method || ')',
    v_journal_lines,
    v_actor_id,
    v_actor_name
  );

  RETURN jsonb_build_object(
    'landed_cost_id', v_lc.id,
    'landed_cost_number', v_lc.landed_cost_number,
    'goods_receipt_id', v_grpo.id,
    'allocations_count', v_alloc_count,
    'total_landed_cost_idr', v_total_lc_idr,
    'inventory_capitalized_idr', v_inv_portion_idr,
    'cogs_adjusted_idr', v_cogs_portion_idr,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. UPDATE ATOMIC RPC: rpc_post_delivery_order (KUNCI HPP AKTUAL DARI COST LAYER + AUTO GL)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_delivery_order(
  p_do_id UUID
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
  v_do RECORD;
  v_so RECORD;
  v_item RECORD;
  v_prod RECORD;
  v_consume RECORD;
  v_so_items JSONB;
  v_so_elem JSONB;
  v_idx INTEGER;
  v_match_idx INTEGER;
  v_item_count INTEGER := 0;
  v_so_ordered_qty NUMERIC(18,2);
  v_so_fulfilled_qty NUMERIC(18,2);
  v_sum_posted_qty NUMERIC(18,2);
  v_already_delivered NUMERIC(18,2);
  v_has_prior_do BOOLEAN;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_all_fulfilled BOOLEAN := TRUE;
  v_any_fulfilled BOOLEAN := FALSE;
  v_next_so_status TEXT;
  v_wh_name TEXT := '';
  v_mov_count INTEGER := 0;
  v_unit_cost_idr NUMERIC(18,2);
  v_line_cogs_idr NUMERIC(18,2);
  v_cogs_total_idr NUMERIC(18,2) := 0;
  v_posting_date DATE;
  v_gl_det RECORD;
  v_cogs_acc RECORD;
  v_inv_acc RECORD;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting Delivery Order (DO)', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_do
  FROM public.delivery_orders
  WHERE id = p_do_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_do.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen Delivery Order tidak ditemukan pada tenant ini';
  END IF;
  IF v_do.is_posted OR v_do.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'DO % sudah diposting atau dibatalkan (status: %)', v_do.do_number, v_do.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_do.delivery_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_do.delivery_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = v_do.sales_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_so.id IS NULL THEN
    RAISE EXCEPTION 'Sales Order referensi tidak ditemukan';
  END IF;
  IF v_so.status IN ('Draft', 'Cancelled', 'Closed', 'Invoiced') THEN
    RAISE EXCEPTION 'Sales Order % berstatus % dan tidak dapat dikirim', v_so.so_number, v_so.status;
  END IF;

  IF v_do.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_do.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_do.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  v_so_items := COALESCE(v_so.items, '[]'::jsonb);

  SELECT EXISTS (
    SELECT 1
    FROM public.delivery_orders d
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND d.id <> v_do.id
  ) INTO v_has_prior_do;

  FOR v_item IN
    SELECT *
    FROM public.delivery_order_items
    WHERE delivery_order_id = v_do.id AND company_id = v_company_id
    ORDER BY so_item_index ASC, id ASC
    FOR UPDATE
  LOOP
    v_item_count := v_item_count + 1;

    IF v_item.delivered_qty IS NULL OR v_item.delivered_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas kirim pada item % harus lebih dari 0', v_item.product_name;
    END IF;

    v_match_idx := NULL;
    IF v_item.so_item_index >= 0 AND v_item.so_item_index < jsonb_array_length(v_so_items) THEN
      v_so_elem := v_so_items -> v_item.so_item_index;
      IF v_item.product_id IS NULL OR NULLIF(v_so_elem->>'productId', '')::UUID = v_item.product_id THEN
        v_match_idx := v_item.so_item_index;
      END IF;
    END IF;

    IF v_match_idx IS NULL AND v_item.product_id IS NOT NULL THEN
      FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_so_items) - 1) LOOP
        v_so_elem := v_so_items -> v_idx;
        IF NULLIF(v_so_elem->>'productId', '')::UUID = v_item.product_id THEN
          v_match_idx := v_idx;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_match_idx IS NULL THEN
      RAISE EXCEPTION 'Item % tidak ditemukan pada Sales Order %', v_item.product_name, v_so.so_number;
    END IF;

    v_so_elem := v_so_items -> v_match_idx;
    v_so_ordered_qty := COALESCE((v_so_elem->>'qty')::NUMERIC, 0);
    v_so_fulfilled_qty := COALESCE((v_so_elem->>'fulfilledQty')::NUMERIC, 0);

    SELECT COALESCE(SUM(GREATEST(0, doi.delivered_qty - doi.returned_qty)), 0)
    INTO v_sum_posted_qty
    FROM public.delivery_order_items doi
    JOIN public.delivery_orders d ON d.id = doi.delivery_order_id
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND d.id <> v_do.id
      AND (
        doi.so_item_index = v_match_idx
        OR (v_item.product_id IS NOT NULL AND doi.product_id = v_item.product_id)
      );

    IF v_has_prior_do THEN
      v_already_delivered := GREATEST(v_sum_posted_qty, v_so_fulfilled_qty);
    ELSE
      v_already_delivered := v_so_fulfilled_qty;
    END IF;

    IF v_already_delivered + v_item.delivered_qty > v_so_ordered_qty + 0.0001 THEN
      RAISE EXCEPTION 'Over-delivery ditolak untuk %: sisa open SO hanya %, mencoba kirim %',
        v_item.product_name,
        ROUND((v_so_ordered_qty - v_already_delivered)::NUMERIC, 2),
        v_item.delivered_qty;
    END IF;

    IF NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
      IF v_do.warehouse_id IS NULL THEN
        RAISE EXCEPTION 'Gudang asal wajib diisi untuk pengiriman barang fisik (%)', v_item.product_name;
      END IF;

      SELECT * INTO v_prod
      FROM public.products
      WHERE id = v_item.product_id AND company_id = v_company_id
      FOR UPDATE;

      IF v_prod.id IS NULL THEN
        RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
      END IF;

      IF NOT COALESCE(v_prod.is_service, FALSE) THEN
        v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_do.warehouse_id::text)::NUMERIC, 0);
        IF v_before_qty + 0.0001 < v_item.delivered_qty THEN
          RAISE EXCEPTION 'Stok gudang % tidak mencukupi untuk % (tersedia: %, diminta: %)',
            COALESCE(NULLIF(v_wh_name, ''), v_do.warehouse_id::text),
            v_item.product_name, v_before_qty, v_item.delivered_qty;
        END IF;

        v_after_qty := ROUND(GREATEST(0, v_before_qty - v_item.delivered_qty)::NUMERIC, 2);

        -- Konsumsi Inventory Cost Layers sesuai metode valuasi produk (FIFO / Moving Average) & kunci HPP aktual
        SELECT * INTO v_consume
        FROM public.fn_consume_inventory_layers_for_do(
          v_company_id,
          v_prod.id,
          v_do.warehouse_id,
          v_item.delivered_qty,
          v_prod.valuation_method,
          NULLIF(v_item.batch_number, '')
        );

        v_unit_cost_idr := ROUND(COALESCE(v_consume.unit_cogs_idr, 0)::NUMERIC, 2);
        v_line_cogs_idr := ROUND(COALESCE(v_consume.total_cogs_idr, 0)::NUMERIC, 2);
        v_cogs_total_idr := v_cogs_total_idr + v_line_cogs_idr;

        UPDATE public.delivery_order_items
        SET
          unit_cogs_idr = v_unit_cost_idr,
          total_cogs_idr = v_line_cogs_idr,
          cogs_locked = TRUE,
          batch_number = COALESCE(NULLIF(batch_number, ''), NULLIF(v_consume.resolved_batch_number, ''), ''),
          serial_number = COALESCE(NULLIF(serial_number, ''), NULLIF(v_consume.resolved_serial_number, ''), '')
        WHERE id = v_item.id AND company_id = v_company_id;

        UPDATE public.products
        SET
          warehouse_stocks = jsonb_set(
            COALESCE(warehouse_stocks, '{}'::jsonb),
            ARRAY[v_do.warehouse_id::text],
            to_jsonb(v_after_qty),
            TRUE
          ),
          updated_at = NOW()
        WHERE id = v_prod.id AND company_id = v_company_id;

        PERFORM public.fn_recalculate_inventory_valuation(v_company_id, v_prod.id, v_do.warehouse_id);

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
          company_id, movement_number, type, reference_type, reference_id, reference_number,
          product_id, product_sku, product_name, warehouse_id, warehouse_name,
          quantity_delta, before_qty, after_qty, unit_cost, unit_cost_idr, total_cost_idr,
          batch_number, serial_number, notes, created_by, created_by_name
        ) VALUES (
          v_company_id,
          'MOV-DO-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_ISSUE', 'DELIVERY_ORDER', v_do.id, v_do.do_number,
          v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku), COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_do.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_do.warehouse_name, ''),
          -v_item.delivered_qty, v_before_qty, v_after_qty,
          v_unit_cost_idr, v_unit_cost_idr, v_line_cogs_idr,
          COALESCE(NULLIF(v_item.batch_number, ''), NULLIF(v_consume.resolved_batch_number, ''), ''),
          COALESCE(NULLIF(v_item.serial_number, ''), NULLIF(v_consume.resolved_serial_number, ''), ''),
          'Posting DO ' || v_do.do_number || ' (SO ' || v_so.so_number || ') — HPP Locked ' || COALESCE(v_prod.valuation_method, 'MOVING_AVERAGE'),
          v_actor_id, COALESCE(v_actor_name, '')
        );
      END IF;
    END IF;

    v_so_elem := jsonb_set(
      v_so_elem,
      '{fulfilledQty}',
      to_jsonb(ROUND((v_already_delivered + v_item.delivered_qty)::NUMERIC, 2)),
      TRUE
    );
    v_so_items := jsonb_set(v_so_items, ARRAY[v_match_idx::text], v_so_elem, FALSE);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Delivery Order % tidak memiliki baris item untuk diposting', v_do.do_number;
  END IF;

  FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_so_items) - 1) LOOP
    v_so_elem := v_so_items -> v_idx;
    v_so_ordered_qty := COALESCE((v_so_elem->>'qty')::NUMERIC, 0);
    v_so_fulfilled_qty := COALESCE((v_so_elem->>'fulfilledQty')::NUMERIC, 0);
    IF v_so_fulfilled_qty > 0 THEN
      v_any_fulfilled := TRUE;
    END IF;
    IF v_so_fulfilled_qty + 0.0001 < v_so_ordered_qty THEN
      v_all_fulfilled := FALSE;
    END IF;
  END LOOP;

  IF v_all_fulfilled AND v_any_fulfilled THEN
    v_next_so_status := 'Fully Delivered';
  ELSIF v_any_fulfilled THEN
    v_next_so_status := 'Partially Delivered';
  ELSE
    v_next_so_status := v_so.status;
  END IF;

  UPDATE public.sales_orders
  SET items = v_so_items, status = v_next_so_status, updated_at = NOW()
  WHERE id = v_so.id AND company_id = v_company_id;

  UPDATE public.delivery_orders
  SET is_posted = TRUE, status = 'Open', posted_at = NOW(), posted_by = v_actor_id, updated_at = NOW()
  WHERE id = v_do.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr COGS (HPP Terkunci Aktual) / Cr Persediaan Barang Dagang
  IF v_cogs_total_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_cogs_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.cogs_account_id, ARRAY['5101'], 'Harga Pokok Penjualan (HPP)', 'Beban', 'Debit'
    );
    SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit'
    );

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Penjualan (AR)',
      'DO',
      'DELIVERY_ORDER',
      v_do.id,
      v_do.do_number,
      'Pengakuan HPP Pengiriman DO ' || v_do.do_number || ' (SO ' || v_so.so_number || ' - ' || COALESCE(v_do.customer_name, '') || ')',
      jsonb_build_array(
        jsonb_build_object(
          'accountId', v_cogs_acc.account_id, 'accountCode', v_cogs_acc.account_code, 'accountName', v_cogs_acc.account_name,
          'debitIdr', v_cogs_total_idr, 'creditIdr', 0,
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'HPP Aktual Terkunci DO ' || v_do.do_number
        ),
        jsonb_build_object(
          'accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name,
          'debitIdr', 0, 'creditIdr', v_cogs_total_idr,
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'Pengurangan Persediaan DO ' || v_do.do_number
        )
      ),
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'delivery_order_id', v_do.id,
    'do_number', v_do.do_number,
    'do_status', 'Open',
    'sales_order_id', v_so.id,
    'so_status', v_next_so_status,
    'items_posted', v_item_count,
    'total_cogs_locked_idr', v_cogs_total_idr,
    'stock_movements_created', v_mov_count,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. GRANT EXECUTE KE AUTHENTICATED USERS
-- ----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.fn_recalculate_inventory_valuation(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_consume_inventory_layers_for_do(UUID, UUID, UUID, NUMERIC, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_post_goods_receipt(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_post_landed_cost(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_post_delivery_order(UUID) TO authenticated;
