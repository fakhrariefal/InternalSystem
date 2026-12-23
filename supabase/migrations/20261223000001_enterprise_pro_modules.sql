-- Migration: Enterprise Pro Modules (Sections 1-4)
-- Finance/Tax: withholding_tax_records, bank_statement_lines, fixed_assets
-- WMS/Fulfillment: wms_delivery_orders, warehouse_bins
-- Sales Governance: sales_quotas
-- Procurement Governance: purchase_requisitions

CREATE TABLE IF NOT EXISTS public.withholding_tax_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  bupot_number TEXT NOT NULL,
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  tax_type TEXT NOT NULL DEFAULT 'PPH23',
  has_npwp BOOLEAN NOT NULL DEFAULT TRUE,
  tax_base_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 2,
  tax_amount_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  net_payable_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  tax_period TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL DEFAULT 'BCA',
  tx_date TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  reference_no TEXT DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'CREDIT',
  amount_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  matched_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  matched_invoice_number TEXT DEFAULT '',
  match_status TEXT NOT NULL DEFAULT 'UNMATCHED',
  reconciled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fixed_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Kendaraan',
  acquisition_date TEXT NOT NULL,
  acquisition_cost_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  residual_value_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  useful_life_months INTEGER NOT NULL DEFAULT 60,
  accumulated_depreciation_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  last_posted_period TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.wms_delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  do_number TEXT NOT NULL,
  sales_order_id UUID REFERENCES public.sales_orders(id) ON DELETE SET NULL,
  so_number TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  ship_date TEXT NOT NULL,
  courier_name TEXT NOT NULL DEFAULT 'Armada Internal',
  tracking_number TEXT DEFAULT '',
  freight_bearer TEXT NOT NULL DEFAULT 'FRANCO',
  freight_cost_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  driver_name TEXT DEFAULT '',
  vehicle_plate TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DISPATCHED',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.warehouse_bins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  zone TEXT NOT NULL DEFAULT 'A',
  aisle TEXT NOT NULL DEFAULT '01',
  rack TEXT NOT NULL DEFAULT '01',
  bin TEXT NOT NULL DEFAULT 'B1',
  max_capacity INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sales_quotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  period_key TEXT NOT NULL,
  target_revenue_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  commission_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 2,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  pr_number TEXT NOT NULL,
  requester_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Operasional',
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  needed_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'NORMAL',
  status TEXT NOT NULL DEFAULT 'PENDING',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  approved_by TEXT DEFAULT '',
  converted_po_number TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  tbl TEXT;
  pro_tables TEXT[] := ARRAY[
    'withholding_tax_records',
    'bank_statement_lines',
    'fixed_assets',
    'wms_delivery_orders',
    'warehouse_bins',
    'sales_quotas',
    'purchase_requisitions'
  ];
BEGIN
  FOREACH tbl IN ARRAY pro_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.%I;',
      'company_isolation_' || tbl,
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (company_id IN (SELECT company_id FROM public.profiles WHERE auth_user_id = auth.uid()));',
      'company_isolation_' || tbl,
      tbl
    );
  END LOOP;
END $$;
