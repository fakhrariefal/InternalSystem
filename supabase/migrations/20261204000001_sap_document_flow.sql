-- ============================================================================
-- DOMESTIQ HUB SYSTEM — SAP BUSINESS ONE DOCUMENT FLOW & 3-WAY MATCHING (TAHAP 1)
-- Path: supabase/migrations/20261204000001_sap_document_flow.sql
--
-- Alur Dokumen Bertingkat:
--   Procurement: Purchase Order (PO) -> Goods Receipt PO (GRPO) -> A/P Invoice
--   Sales:       Sales Order (SO)    -> Delivery Order (DO)     -> A/R Invoice
--   Returns:     Goods Return / Sales Return / AP & AR Credit & Debit Memo
--
-- Prinsip SAP Business One:
--   1. Pembuatan/Persetujuan PO & SO TIDAK mengubah stok gudang.
--   2. Stok gudang HANYA bertambah saat rpc_post_goods_receipt() diposting
--      dan HANYA berkurang saat rpc_post_delivery_order() diposting.
--   3. Faktur AP/AR mengunci kuantitas & harga terhadap GRPO/DO via 3-Way Match.
--   4. Mendukung Partial Delivery / Partial Receipt & multi-invoice per PO/SO.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. PERLUAS CHECK CONSTRAINT STATUS PO & SO (BACKWARD COMPATIBLE)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  -- Perbarui constraint status pada purchase_orders agar mendukung status 'Open'
  FOR v_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.purchase_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS %I;', v_constraint_name);
  END LOOP;

  ALTER TABLE public.purchase_orders
    ADD CONSTRAINT purchase_orders_status_check
    CHECK (status IN (
      'Draft',
      'Open',
      'Submitted',
      'Approved by Manager',
      'Ordered',
      'Partially Received',
      'Fully Received',
      'Closed',
      'Cancelled'
    ));

  -- Perbarui constraint status pada sales_orders agar mendukung 'Open' & 'Cancelled'
  FOR v_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.sales_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.sales_orders DROP CONSTRAINT IF EXISTS %I;', v_constraint_name);
  END LOOP;

  ALTER TABLE public.sales_orders
    ADD CONSTRAINT sales_orders_status_check
    CHECK (status IN (
      'Draft',
      'Open',
      'Confirmed',
      'Partially Delivered',
      'Fully Delivered',
      'Invoiced',
      'Closed',
      'Cancelled'
    ));
END $$;

-- ----------------------------------------------------------------------------
-- 1. GOODS RECEIPT PO (GRPO) & LINE ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  grpo_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  purchase_order_number TEXT NOT NULL DEFAULT '',
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL DEFAULT '',
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  warehouse_name TEXT NOT NULL DEFAULT '',
  receipt_date TEXT NOT NULL DEFAULT '',
  delivery_note_number TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft','Open','Partially Received','Closed','Cancelled')),
  is_posted BOOLEAN NOT NULL DEFAULT FALSE,
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes TEXT DEFAULT '',
  attachment_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, grpo_number)
);

CREATE TABLE IF NOT EXISTS public.goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  goods_receipt_id UUID NOT NULL REFERENCES public.goods_receipts(id) ON DELETE CASCADE,
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  po_item_index INTEGER NOT NULL DEFAULT 0 CHECK (po_item_index >= 0),
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  uom_code TEXT NOT NULL DEFAULT 'PCS',
  is_service BOOLEAN NOT NULL DEFAULT FALSE,
  ordered_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (ordered_qty >= 0),
  received_qty NUMERIC(18,2) NOT NULL CHECK (received_qty > 0),
  invoiced_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (invoiced_qty >= 0),
  returned_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  unit_price NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  batch_number TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_grpo_item_invoiced_returned
    CHECK (invoiced_qty + returned_qty <= received_qty + 0.0001)
);

-- ----------------------------------------------------------------------------
-- 2. DELIVERY ORDER (DO / SURAT JALAN) & LINE ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  do_number TEXT NOT NULL,
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
  sales_order_number TEXT NOT NULL DEFAULT '',
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  warehouse_name TEXT NOT NULL DEFAULT '',
  delivery_date TEXT NOT NULL DEFAULT '',
  shipping_address TEXT DEFAULT '',
  driver_name TEXT DEFAULT '',
  vehicle_plate TEXT DEFAULT '',
  tracking_number TEXT DEFAULT '',
  pod_receiver_name TEXT DEFAULT '',
  pod_image_url TEXT DEFAULT '',
  pod_timestamp TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft','Open','Partially Delivered','Closed','Cancelled')),
  is_posted BOOLEAN NOT NULL DEFAULT FALSE,
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, do_number)
);

CREATE TABLE IF NOT EXISTS public.delivery_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  delivery_order_id UUID NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
  so_item_index INTEGER NOT NULL DEFAULT 0 CHECK (so_item_index >= 0),
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  uom_code TEXT NOT NULL DEFAULT 'PCS',
  is_service BOOLEAN NOT NULL DEFAULT FALSE,
  ordered_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (ordered_qty >= 0),
  delivered_qty NUMERIC(18,2) NOT NULL CHECK (delivered_qty > 0),
  invoiced_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (invoiced_qty >= 0),
  returned_qty NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  unit_price NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_do_item_invoiced_returned
    CHECK (invoiced_qty + returned_qty <= delivered_qty + 0.0001)
);

-- ----------------------------------------------------------------------------
-- 3. AP INVOICES & AR INVOICES (3-WAY MATCHING LOCKED TO GRPO / DO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ap_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  vendor_invoice_number TEXT DEFAULT '',
  tax_invoice_number TEXT DEFAULT '',
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  purchase_order_number TEXT NOT NULL DEFAULT '',
  goods_receipt_id UUID REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  goods_receipt_number TEXT DEFAULT '',
  source_grpo_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft','Open','Partially Paid','Paid','Closed','Cancelled')),
  three_way_match_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (three_way_match_status IN ('PENDING','MATCHED','PARTIAL_GR','VARIANCE_BLOCKED')),
  price_locked BOOLEAN NOT NULL DEFAULT TRUE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  credit_memo_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_memo_amount >= 0),
  debit_memo_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit_memo_amount >= 0),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  balance_due NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  issue_date TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS public.ar_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  tax_invoice_number TEXT DEFAULT '',
  sales_order_id UUID NOT NULL REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
  sales_order_number TEXT NOT NULL DEFAULT '',
  delivery_order_id UUID REFERENCES public.delivery_orders(id) ON DELETE RESTRICT,
  delivery_order_number TEXT DEFAULT '',
  source_do_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft','Open','Partially Paid','Paid','Closed','Cancelled')),
  three_way_match_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (three_way_match_status IN ('PENDING','MATCHED','PARTIAL_DO','VARIANCE_BLOCKED')),
  price_locked BOOLEAN NOT NULL DEFAULT TRUE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  credit_memo_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_memo_amount >= 0),
  debit_memo_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit_memo_amount >= 0),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  balance_due NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  issue_date TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, invoice_number)
);

-- ----------------------------------------------------------------------------
-- 4. DOCUMENT RETURNS & CREDIT / DEBIT MEMO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  return_number TEXT NOT NULL,
  return_type TEXT NOT NULL CHECK (return_type IN (
    'GOODS_RETURN',
    'SALES_RETURN',
    'AP_CREDIT_MEMO',
    'AP_DEBIT_MEMO',
    'AR_CREDIT_MEMO',
    'AR_DEBIT_MEMO'
  )),
  flow_side TEXT NOT NULL CHECK (flow_side IN ('PURCHASING','SALES')),
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft','Open','Closed','Cancelled')),
  is_posted BOOLEAN NOT NULL DEFAULT FALSE,
  affects_stock BOOLEAN NOT NULL DEFAULT TRUE,
  reference_order_id UUID,
  reference_order_number TEXT DEFAULT '',
  goods_receipt_id UUID REFERENCES public.goods_receipts(id) ON DELETE RESTRICT,
  delivery_order_id UUID REFERENCES public.delivery_orders(id) ON DELETE RESTRICT,
  ap_invoice_id UUID REFERENCES public.ap_invoices(id) ON DELETE RESTRICT,
  ar_invoice_id UUID REFERENCES public.ar_invoices(id) ON DELETE RESTRICT,
  counterparty_id UUID,
  counterparty_name TEXT NOT NULL DEFAULT '',
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  warehouse_name TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD')),
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 16250 CHECK (exchange_rate > 0),
  return_date TEXT NOT NULL DEFAULT '',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  reason TEXT NOT NULL DEFAULT '',
  posted_at TIMESTAMPTZ,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, return_number)
);

CREATE TABLE IF NOT EXISTS public.document_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  document_return_id UUID NOT NULL REFERENCES public.document_returns(id) ON DELETE CASCADE,
  goods_receipt_item_id UUID REFERENCES public.goods_receipt_items(id) ON DELETE RESTRICT,
  delivery_order_item_id UUID REFERENCES public.delivery_order_items(id) ON DELETE RESTRICT,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  uom_code TEXT NOT NULL DEFAULT 'PCS',
  is_service BOOLEAN NOT NULL DEFAULT FALSE,
  qty NUMERIC(18,2) NOT NULL CHECK (qty > 0),
  unit_price NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. INDEXES UNTUK QUERY PERFORMA & TRACEABILITY
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_goods_receipts_company_po
  ON public.goods_receipts (company_id, purchase_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_goods_receipts_status
  ON public.goods_receipts (company_id, status);
CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_grpo
  ON public.goods_receipt_items (goods_receipt_id);
CREATE INDEX IF NOT EXISTS idx_goods_receipt_items_po
  ON public.goods_receipt_items (company_id, purchase_order_id, product_id);

CREATE INDEX IF NOT EXISTS idx_delivery_orders_company_so
  ON public.delivery_orders (company_id, sales_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_status
  ON public.delivery_orders (company_id, status);
CREATE INDEX IF NOT EXISTS idx_delivery_order_items_do
  ON public.delivery_order_items (delivery_order_id);
CREATE INDEX IF NOT EXISTS idx_delivery_order_items_so
  ON public.delivery_order_items (company_id, sales_order_id, product_id);

CREATE INDEX IF NOT EXISTS idx_ap_invoices_company_po
  ON public.ap_invoices (company_id, purchase_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ap_invoices_grpo
  ON public.ap_invoices (company_id, goods_receipt_id);
CREATE INDEX IF NOT EXISTS idx_ap_invoices_status
  ON public.ap_invoices (company_id, status);

CREATE INDEX IF NOT EXISTS idx_ar_invoices_company_so
  ON public.ar_invoices (company_id, sales_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ar_invoices_do
  ON public.ar_invoices (company_id, delivery_order_id);
CREATE INDEX IF NOT EXISTS idx_ar_invoices_status
  ON public.ar_invoices (company_id, status);

CREATE INDEX IF NOT EXISTS idx_document_returns_company_type
  ON public.document_returns (company_id, return_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_return_items_ret
  ON public.document_return_items (document_return_id);

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) MULTI-TENANT & ROLE-BASED
-- ----------------------------------------------------------------------------
ALTER TABLE public.goods_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goods_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ap_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ar_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_return_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  sap_tables TEXT[] := ARRAY[
    'goods_receipts',
    'goods_receipt_items',
    'delivery_orders',
    'delivery_order_items',
    'ap_invoices',
    'ar_invoices',
    'document_returns',
    'document_return_items'
  ];
BEGIN
  FOREACH tbl IN ARRAY sap_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (company_id = public.current_company_id());',
      tbl || '_select_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (company_id = public.current_company_id() AND public.current_user_role() NOT IN (''Viewer'', ''Angel Investor''));',
      tbl || '_insert_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (company_id = public.current_company_id() AND public.current_user_role() NOT IN (''Viewer'', ''Angel Investor'')) WITH CHECK (company_id = public.current_company_id() AND public.current_user_role() NOT IN (''Viewer'', ''Angel Investor''));',
      tbl || '_update_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_director', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (company_id = public.current_company_id() AND public.current_user_role() = ''Direktur'');',
      tbl || '_delete_director', tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. HELPER INTERNAL: RESOLVE PROFILE ID DARI AUTH.UID()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT cm.profile_id
      FROM public.company_members cm
      WHERE cm.user_id = auth.uid() AND cm.active = TRUE AND cm.profile_id IS NOT NULL
      LIMIT 1
    ),
    (
      SELECT p.id
      FROM public.profiles p
      WHERE p.auth_user_id = auth.uid() AND p.active = TRUE
      LIMIT 1
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- 8. ATOMIC RPC: POST GOODS RECEIPT PO (GRPO)
--    - Menambah stok gudang HANYA saat GRPO diposting (bukan saat PO dibuat)
--    - Memvalidasi kuantitas terhadap sisa open PO agar tidak over-receipt
--    - Memperbarui fulfilledQty & status Purchase Order secara atomik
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

  -- Lock GRPO header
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

  -- Lock parent Purchase Order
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

    -- Temukan index baris pada purchase_orders.items JSONB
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

    -- Mutasi stok fisik HANYA jika item non-jasa & punya product_id + warehouse_id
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

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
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
          quantity_delta,
          before_qty,
          after_qty,
          unit_cost,
          notes,
          created_by,
          created_by_name
        ) VALUES (
          v_company_id,
          'MOV-GR-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_RECEIPT',
          'GOODS_RECEIPT',
          v_grpo.id,
          v_grpo.grpo_number,
          v_prod.id,
          COALESCE(NULLIF(v_item.sku, ''), v_prod.sku),
          COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_grpo.warehouse_id,
          COALESCE(NULLIF(v_wh_name, ''), v_grpo.warehouse_name, ''),
          v_item.received_qty,
          v_before_qty,
          v_after_qty,
          COALESCE(v_item.unit_price, 0),
          'Posting GRPO ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ')',
          v_actor_id,
          COALESCE(v_actor_name, '')
        );
      END IF;
    END IF;

    -- Perbarui fulfilledQty pada elemen PO JSONB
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

  -- Hitung status terbaru Purchase Order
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
  SET
    items = v_po_items,
    status = v_next_po_status,
    updated_at = NOW()
  WHERE id = v_po.id AND company_id = v_company_id;

  -- Tandai GRPO sebagai Open (siap ditagih oleh A/P Invoice)
  UPDATE public.goods_receipts
  SET
    is_posted = TRUE,
    status = 'Open',
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_grpo.id AND company_id = v_company_id;

  RETURN jsonb_build_object(
    'goods_receipt_id', v_grpo.id,
    'grpo_number', v_grpo.grpo_number,
    'grpo_status', 'Open',
    'purchase_order_id', v_po.id,
    'po_status', v_next_po_status,
    'items_posted', v_item_count,
    'stock_movements_created', v_mov_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_goods_receipt(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_goods_receipt(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. ATOMIC RPC: POST DELIVERY ORDER (DO / SURAT JALAN)
--    - Mengurangi stok gudang HANYA saat DO diposting (bukan saat SO dibuat)
--    - Memvalidasi ketersediaan stok gudang & batas sisa open SO qty
--    - Memperbarui fulfilledQty & status Sales Order secara atomik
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

  -- Lock Delivery Order header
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

  -- Lock parent Sales Order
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

    -- Temukan baris pada sales_orders.items JSONB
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

    -- Kurangi stok gudang HANYA untuk item fisik (non-jasa)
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
            v_item.product_name,
            v_before_qty,
            v_item.delivered_qty;
        END IF;

        v_after_qty := ROUND(GREATEST(0, v_before_qty - v_item.delivered_qty)::NUMERIC, 2);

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

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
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
          quantity_delta,
          before_qty,
          after_qty,
          unit_cost,
          notes,
          created_by,
          created_by_name
        ) VALUES (
          v_company_id,
          'MOV-DO-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_ISSUE',
          'DELIVERY_ORDER',
          v_do.id,
          v_do.do_number,
          v_prod.id,
          COALESCE(NULLIF(v_item.sku, ''), v_prod.sku),
          COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_do.warehouse_id,
          COALESCE(NULLIF(v_wh_name, ''), v_do.warehouse_name, ''),
          -v_item.delivered_qty,
          v_before_qty,
          v_after_qty,
          COALESCE(v_prod.buy_price, v_item.unit_price, 0),
          'Posting DO ' || v_do.do_number || ' (SO ' || v_so.so_number || ')',
          v_actor_id,
          COALESCE(v_actor_name, '')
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

  -- Hitung status terbaru Sales Order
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
  SET
    items = v_so_items,
    status = v_next_so_status,
    updated_at = NOW()
  WHERE id = v_so.id AND company_id = v_company_id;

  -- Tandai DO sebagai Open (siap ditagih oleh A/R Invoice)
  UPDATE public.delivery_orders
  SET
    is_posted = TRUE,
    status = 'Open',
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_do.id AND company_id = v_company_id;

  RETURN jsonb_build_object(
    'delivery_order_id', v_do.id,
    'do_number', v_do.do_number,
    'do_status', 'Open',
    'sales_order_id', v_so.id,
    'so_status', v_next_so_status,
    'items_posted', v_item_count,
    'stock_movements_created', v_mov_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_delivery_order(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_delivery_order(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. ATOMIC RPC: POST A/P INVOICE DENGAN VALIDASI 3-WAY MATCHING
--     - Memastikan setiap baris invoice terhubung ke goods_receipt_items yg posted
--     - Mencegah over-invoicing melebihi (received_qty - returned_qty - invoiced_qty)
--     - Mengunci unit_price sesuai harga GRPO/PO (toleransi default 0%)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_ap_invoice(
  p_ap_invoice_id UUID,
  p_price_tolerance_pct NUMERIC DEFAULT 0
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
  v_inv RECORD;
  v_po RECORD;
  v_gr_item RECORD;
  v_gr RECORD;
  v_line JSONB;
  v_gr_item_id UUID;
  v_line_qty NUMERIC(18,2);
  v_line_price NUMERIC(18,2);
  v_remaining_qty NUMERIC(18,2);
  v_allowed_diff NUMERIC(18,2);
  v_calc_subtotal NUMERIC(18,2) := 0;
  v_touched_gr_ids UUID[] := ARRAY[]::UUID[];
  v_gr_id UUID;
  v_has_open_gr_items BOOLEAN;
  v_po_fully_invoiced BOOLEAN;
  v_period_key TEXT;
  v_is_locked BOOLEAN;
  v_match_status TEXT;
  v_balance_due NUMERIC(18,2);
  v_next_inv_status TEXT;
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
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting A/P Invoice', v_role;
  END IF;

  SELECT * INTO v_inv
  FROM public.ap_invoices
  WHERE id = p_ap_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'A/P Invoice tidak ditemukan pada tenant ini';
  END IF;
  IF v_inv.status <> 'Draft' THEN
    RAISE EXCEPTION 'A/P Invoice % sudah berstatus % dan tidak dapat diposting ulang', v_inv.invoice_number, v_inv.status;
  END IF;

  v_period_key := left(COALESCE(NULLIF(v_inv.issue_date, ''), to_char(NOW(), 'YYYY-MM-DD')), 7);
  SELECT COALESCE(locked, FALSE) INTO v_is_locked
  FROM public.accounting_period_locks
  WHERE company_id = v_company_id AND period_key = v_period_key
  LIMIT 1;
  IF COALESCE(v_is_locked, FALSE) THEN
    RAISE EXCEPTION 'Periode akuntansi % sudah ditutup (Closed)', v_period_key;
  END IF;

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = v_inv.purchase_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_po.id IS NULL THEN
    RAISE EXCEPTION 'Purchase Order referensi tidak ditemukan';
  END IF;

  IF jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'A/P Invoice % wajib memiliki minimal 1 baris item terhubung ke GRPO', v_inv.invoice_number;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_gr_item_id := NULLIF(COALESCE(v_line->>'goods_receipt_item_id', v_line->>'goodsReceiptItemId', ''), '')::UUID;
    v_line_qty := COALESCE((v_line->>'qty')::NUMERIC, 0);
    v_line_price := COALESCE((v_line->>'unit_price')::NUMERIC, (v_line->>'unitPrice')::NUMERIC, 0);

    IF v_gr_item_id IS NULL THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Setiap baris A/P Invoice wajib mereferensikan baris Goods Receipt (GRPO)';
    END IF;
    IF v_line_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas tagihan A/P harus lebih dari 0';
    END IF;

    SELECT * INTO v_gr_item
    FROM public.goods_receipt_items
    WHERE id = v_gr_item_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_gr_item.id IS NULL THEN
      RAISE EXCEPTION 'Baris GRPO % tidak ditemukan pada tenant ini', v_gr_item_id;
    END IF;

    SELECT * INTO v_gr
    FROM public.goods_receipts
    WHERE id = v_gr_item.goods_receipt_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_gr.id IS NULL OR NOT v_gr.is_posted OR v_gr.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: GRPO sumber harus sudah diposting sebelum ditagih';
    END IF;
    IF v_gr.purchase_order_id <> v_po.id THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: GRPO % tidak cocok dengan PO %', v_gr.grpo_number, v_po.po_number;
    END IF;

    v_remaining_qty := GREATEST(0, v_gr_item.received_qty - v_gr_item.returned_qty - v_gr_item.invoiced_qty);
    IF v_line_qty > v_remaining_qty + 0.0001 THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Qty invoice (%) melebihi sisa qty diterima yang belum ditagih (%) pada GRPO %',
        v_gr_item.product_name, v_line_qty, v_remaining_qty, v_gr.grpo_number;
    END IF;

    v_allowed_diff := GREATEST(
      0.01,
      ROUND((v_gr_item.unit_price * GREATEST(0, COALESCE(p_price_tolerance_pct, 0)) / 100.0)::NUMERIC, 2)
    );
    IF ABS(v_line_price - v_gr_item.unit_price) > v_allowed_diff THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Harga faktur (%) tidak sesuai dengan harga terkunci PO/GRPO (%)',
        v_gr_item.product_name, v_line_price, v_gr_item.unit_price;
    END IF;

    UPDATE public.goods_receipt_items
    SET invoiced_qty = ROUND((invoiced_qty + v_line_qty)::NUMERIC, 2)
    WHERE id = v_gr_item.id AND company_id = v_company_id;

    v_calc_subtotal := v_calc_subtotal + ROUND((v_line_qty * v_line_price)::NUMERIC, 2);

    IF NOT (v_gr.id = ANY(v_touched_gr_ids)) THEN
      v_touched_gr_ids := array_append(v_touched_gr_ids, v_gr.id);
    END IF;
  END LOOP;

  IF ABS(v_calc_subtotal - v_inv.subtotal) > 1.00 THEN
    RAISE EXCEPTION 'Subtotal A/P Invoice (%) tidak sinkron dengan total baris item (%)', v_inv.subtotal, v_calc_subtotal;
  END IF;

  -- Tutup GRPO yang seluruh item-nya sudah habis ditagih/diretur
  FOREACH v_gr_id IN ARRAY v_touched_gr_ids LOOP
    SELECT EXISTS (
      SELECT 1
      FROM public.goods_receipt_items gri
      WHERE gri.goods_receipt_id = v_gr_id
        AND (gri.received_qty - gri.returned_qty - gri.invoiced_qty) > 0.0001
    ) INTO v_has_open_gr_items;

    IF NOT v_has_open_gr_items THEN
      UPDATE public.goods_receipts
      SET status = 'Closed', updated_at = NOW()
      WHERE id = v_gr_id AND company_id = v_company_id;
    END IF;
  END LOOP;

  v_balance_due := GREATEST(
    0,
    ROUND((v_inv.total_amount - v_inv.paid_amount - v_inv.credit_memo_amount + v_inv.debit_memo_amount)::NUMERIC, 2)
  );
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_inv_status := 'Paid';
  ELSIF v_inv.paid_amount > 0 THEN
    v_next_inv_status := 'Partially Paid';
  ELSE
    v_next_inv_status := 'Open';
  END IF;

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.goods_receipt_items gri
    JOIN public.goods_receipts gr ON gr.id = gri.goods_receipt_id
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND (gri.received_qty - gri.returned_qty - gri.invoiced_qty) > 0.0001
  ) INTO v_po_fully_invoiced;

  IF v_po.status = 'Fully Received' AND v_po_fully_invoiced THEN
    v_match_status := 'MATCHED';
    UPDATE public.purchase_orders
    SET status = 'Closed', updated_at = NOW()
    WHERE id = v_po.id AND company_id = v_company_id;
  ELSE
    v_match_status := 'PARTIAL_GR';
  END IF;

  UPDATE public.ap_invoices
  SET
    status = v_next_inv_status,
    three_way_match_status = v_match_status,
    price_locked = TRUE,
    balance_due = v_balance_due,
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_inv.id AND company_id = v_company_id;

  RETURN jsonb_build_object(
    'ap_invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'status', v_next_inv_status,
    'three_way_match_status', v_match_status,
    'balance_due', v_balance_due
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_ap_invoice(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_ap_invoice(UUID, NUMERIC) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. ATOMIC RPC: POST A/R INVOICE DENGAN VALIDASI 3-WAY MATCHING
--     - Memastikan setiap baris invoice terhubung ke delivery_order_items yg posted
--     - Mencegah over-invoicing melebihi (delivered_qty - returned_qty - invoiced_qty)
--     - Mengunci unit_price sesuai harga DO/SO (toleransi default 0%)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_ar_invoice(
  p_ar_invoice_id UUID,
  p_price_tolerance_pct NUMERIC DEFAULT 0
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
  v_inv RECORD;
  v_so RECORD;
  v_do_item RECORD;
  v_do RECORD;
  v_line JSONB;
  v_do_item_id UUID;
  v_line_qty NUMERIC(18,2);
  v_line_price NUMERIC(18,2);
  v_remaining_qty NUMERIC(18,2);
  v_allowed_diff NUMERIC(18,2);
  v_calc_subtotal NUMERIC(18,2) := 0;
  v_touched_do_ids UUID[] := ARRAY[]::UUID[];
  v_do_id UUID;
  v_has_open_do_items BOOLEAN;
  v_so_fully_invoiced BOOLEAN;
  v_period_key TEXT;
  v_is_locked BOOLEAN;
  v_match_status TEXT;
  v_balance_due NUMERIC(18,2);
  v_next_inv_status TEXT;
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
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting A/R Invoice', v_role;
  END IF;

  SELECT * INTO v_inv
  FROM public.ar_invoices
  WHERE id = p_ar_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'A/R Invoice tidak ditemukan pada tenant ini';
  END IF;
  IF v_inv.status <> 'Draft' THEN
    RAISE EXCEPTION 'A/R Invoice % sudah berstatus % dan tidak dapat diposting ulang', v_inv.invoice_number, v_inv.status;
  END IF;

  v_period_key := left(COALESCE(NULLIF(v_inv.issue_date, ''), to_char(NOW(), 'YYYY-MM-DD')), 7);
  SELECT COALESCE(locked, FALSE) INTO v_is_locked
  FROM public.accounting_period_locks
  WHERE company_id = v_company_id AND period_key = v_period_key
  LIMIT 1;
  IF COALESCE(v_is_locked, FALSE) THEN
    RAISE EXCEPTION 'Periode akuntansi % sudah ditutup (Closed)', v_period_key;
  END IF;

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = v_inv.sales_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_so.id IS NULL THEN
    RAISE EXCEPTION 'Sales Order referensi tidak ditemukan';
  END IF;

  IF jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'A/R Invoice % wajib memiliki minimal 1 baris item terhubung ke Delivery Order', v_inv.invoice_number;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_do_item_id := NULLIF(COALESCE(v_line->>'delivery_order_item_id', v_line->>'deliveryOrderItemId', ''), '')::UUID;
    v_line_qty := COALESCE((v_line->>'qty')::NUMERIC, 0);
    v_line_price := COALESCE((v_line->>'unit_price')::NUMERIC, (v_line->>'unitPrice')::NUMERIC, 0);

    IF v_do_item_id IS NULL THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Setiap baris A/R Invoice wajib mereferensikan baris Delivery Order (DO)';
    END IF;
    IF v_line_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas tagihan A/R harus lebih dari 0';
    END IF;

    SELECT * INTO v_do_item
    FROM public.delivery_order_items
    WHERE id = v_do_item_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_do_item.id IS NULL THEN
      RAISE EXCEPTION 'Baris Delivery Order % tidak ditemukan pada tenant ini', v_do_item_id;
    END IF;

    SELECT * INTO v_do
    FROM public.delivery_orders
    WHERE id = v_do_item.delivery_order_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_do.id IS NULL OR NOT v_do.is_posted OR v_do.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Delivery Order sumber harus sudah diposting sebelum ditagih';
    END IF;
    IF v_do.sales_order_id <> v_so.id THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: DO % tidak cocok dengan SO %', v_do.do_number, v_so.so_number;
    END IF;

    v_remaining_qty := GREATEST(0, v_do_item.delivered_qty - v_do_item.returned_qty - v_do_item.invoiced_qty);
    IF v_line_qty > v_remaining_qty + 0.0001 THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Qty invoice (%) melebihi sisa qty terkirim yang belum ditagih (%) pada DO %',
        v_do_item.product_name, v_line_qty, v_remaining_qty, v_do.do_number;
    END IF;

    v_allowed_diff := GREATEST(
      0.01,
      ROUND((v_do_item.unit_price * GREATEST(0, COALESCE(p_price_tolerance_pct, 0)) / 100.0)::NUMERIC, 2)
    );
    IF ABS(v_line_price - v_do_item.unit_price) > v_allowed_diff THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Harga faktur (%) tidak sesuai dengan harga terkunci SO/DO (%)',
        v_do_item.product_name, v_line_price, v_do_item.unit_price;
    END IF;

    UPDATE public.delivery_order_items
    SET invoiced_qty = ROUND((invoiced_qty + v_line_qty)::NUMERIC, 2)
    WHERE id = v_do_item.id AND company_id = v_company_id;

    v_calc_subtotal := v_calc_subtotal + ROUND((v_line_qty * v_line_price)::NUMERIC, 2);

    IF NOT (v_do.id = ANY(v_touched_do_ids)) THEN
      v_touched_do_ids := array_append(v_touched_do_ids, v_do.id);
    END IF;
  END LOOP;

  IF ABS(v_calc_subtotal - v_inv.subtotal) > 1.00 THEN
    RAISE EXCEPTION 'Subtotal A/R Invoice (%) tidak sinkron dengan total baris item (%)', v_inv.subtotal, v_calc_subtotal;
  END IF;

  -- Tutup DO yang seluruh item-nya sudah habis ditagih/diretur
  FOREACH v_do_id IN ARRAY v_touched_do_ids LOOP
    SELECT EXISTS (
      SELECT 1
      FROM public.delivery_order_items doi
      WHERE doi.delivery_order_id = v_do_id
        AND (doi.delivered_qty - doi.returned_qty - doi.invoiced_qty) > 0.0001
    ) INTO v_has_open_do_items;

    IF NOT v_has_open_do_items THEN
      UPDATE public.delivery_orders
      SET status = 'Closed', updated_at = NOW()
      WHERE id = v_do_id AND company_id = v_company_id;
    END IF;
  END LOOP;

  v_balance_due := GREATEST(
    0,
    ROUND((v_inv.total_amount - v_inv.paid_amount - v_inv.credit_memo_amount + v_inv.debit_memo_amount)::NUMERIC, 2)
  );
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_inv_status := 'Paid';
  ELSIF v_inv.paid_amount > 0 THEN
    v_next_inv_status := 'Partially Paid';
  ELSE
    v_next_inv_status := 'Open';
  END IF;

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.delivery_order_items doi
    JOIN public.delivery_orders d ON d.id = doi.delivery_order_id
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND (doi.delivered_qty - doi.returned_qty - doi.invoiced_qty) > 0.0001
  ) INTO v_so_fully_invoiced;

  IF v_so.status = 'Fully Delivered' AND v_so_fully_invoiced THEN
    v_match_status := 'MATCHED';
    UPDATE public.sales_orders
    SET
      status = CASE WHEN v_next_inv_status = 'Paid' THEN 'Closed' ELSE 'Invoiced' END,
      invoice_number = COALESCE(NULLIF(invoice_number, ''), v_inv.invoice_number),
      tax_invoice_number = COALESCE(NULLIF(tax_invoice_number, ''), v_inv.tax_invoice_number),
      updated_at = NOW()
    WHERE id = v_so.id AND company_id = v_company_id;
  ELSE
    v_match_status := 'PARTIAL_DO';
  END IF;

  UPDATE public.ar_invoices
  SET
    status = v_next_inv_status,
    three_way_match_status = v_match_status,
    price_locked = TRUE,
    balance_due = v_balance_due,
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_inv.id AND company_id = v_company_id;

  RETURN jsonb_build_object(
    'ar_invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'status', v_next_inv_status,
    'three_way_match_status', v_match_status,
    'balance_due', v_balance_due
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_ar_invoice(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_ar_invoice(UUID, NUMERIC) TO authenticated;

-- ----------------------------------------------------------------------------
-- 12. ATOMIC RPC: POST DOCUMENT RETURN & CREDIT / DEBIT MEMO
--     - GOODS_RETURN / SALES_RETURN memutasi stok gudang & returned_qty GRPO/DO
--     - AP/AR CREDIT & DEBIT MEMO menyesuaikan saldo terbuka A/P atau A/R Invoice
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_document_return(
  p_return_id UUID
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
  v_ret RECORD;
  v_item RECORD;
  v_gr_item RECORD;
  v_do_item RECORD;
  v_prod RECORD;
  v_ap_inv RECORD;
  v_ar_inv RECORD;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_delta NUMERIC(18,2);
  v_item_count INTEGER := 0;
  v_mov_count INTEGER := 0;
  v_mov_type TEXT;
  v_wh_name TEXT := '';
  v_new_balance NUMERIC(18,2);
  v_new_inv_status TEXT;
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
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing', 'Sales') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting retur/memo', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_ret
  FROM public.document_returns
  WHERE id = p_return_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_ret.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen retur/memo tidak ditemukan pada tenant ini';
  END IF;
  IF v_ret.is_posted OR v_ret.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'Dokumen % sudah diposting atau dibatalkan (status: %)', v_ret.return_number, v_ret.status;
  END IF;

  IF v_ret.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_ret.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_ret.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  -- Proses item fisik untuk GOODS_RETURN / SALES_RETURN
  IF v_ret.return_type IN ('GOODS_RETURN', 'SALES_RETURN') THEN
    FOR v_item IN
      SELECT *
      FROM public.document_return_items
      WHERE document_return_id = v_ret.id AND company_id = v_company_id
      FOR UPDATE
    LOOP
      v_item_count := v_item_count + 1;
      IF v_item.qty <= 0 THEN
        RAISE EXCEPTION 'Kuantitas retur untuk % harus lebih dari 0', v_item.product_name;
      END IF;

      IF v_ret.return_type = 'GOODS_RETURN' AND v_item.goods_receipt_item_id IS NOT NULL THEN
        SELECT * INTO v_gr_item
        FROM public.goods_receipt_items
        WHERE id = v_item.goods_receipt_item_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_gr_item.id IS NULL THEN
          RAISE EXCEPTION 'Baris GRPO sumber tidak ditemukan untuk retur %', v_item.product_name;
        END IF;
        IF v_item.qty > (v_gr_item.received_qty - v_gr_item.invoiced_qty - v_gr_item.returned_qty) + 0.0001 THEN
          RAISE EXCEPTION 'Retur ditolak: Qty retur (%) melebihi sisa barang GRPO yang belum ditagih untuk %',
            v_item.qty, v_item.product_name;
        END IF;

        UPDATE public.goods_receipt_items
        SET returned_qty = ROUND((returned_qty + v_item.qty)::NUMERIC, 2)
        WHERE id = v_gr_item.id AND company_id = v_company_id;
      ELSIF v_ret.return_type = 'SALES_RETURN' AND v_item.delivery_order_item_id IS NOT NULL THEN
        SELECT * INTO v_do_item
        FROM public.delivery_order_items
        WHERE id = v_item.delivery_order_item_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_do_item.id IS NULL THEN
          RAISE EXCEPTION 'Baris DO sumber tidak ditemukan untuk retur %', v_item.product_name;
        END IF;
        IF v_item.qty > (v_do_item.delivered_qty - v_do_item.invoiced_qty - v_do_item.returned_qty) + 0.0001 THEN
          RAISE EXCEPTION 'Retur penjualan ditolak: Qty retur (%) melebihi sisa barang DO yang belum ditagih untuk %',
            v_item.qty, v_item.product_name;
        END IF;

        UPDATE public.delivery_order_items
        SET returned_qty = ROUND((returned_qty + v_item.qty)::NUMERIC, 2)
        WHERE id = v_do_item.id AND company_id = v_company_id;
      END IF;

      IF v_ret.affects_stock AND NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
        IF v_ret.warehouse_id IS NULL THEN
          RAISE EXCEPTION 'Gudang wajib dipilih untuk retur fisik %', v_item.product_name;
        END IF;

        SELECT * INTO v_prod
        FROM public.products
        WHERE id = v_item.product_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_prod.id IS NULL THEN
          RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
        END IF;

        IF NOT COALESCE(v_prod.is_service, FALSE) THEN
          v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_ret.warehouse_id::text)::NUMERIC, 0);
          IF v_ret.return_type = 'GOODS_RETURN' THEN
            IF v_before_qty + 0.0001 < v_item.qty THEN
              RAISE EXCEPTION 'Stok gudang tidak cukup untuk retur vendor % (tersedia: %, retur: %)',
                v_item.product_name, v_before_qty, v_item.qty;
            END IF;
            v_delta := -v_item.qty;
            v_mov_type := 'GOODS_ISSUE';
          ELSE
            v_delta := v_item.qty;
            v_mov_type := 'GOODS_RECEIPT';
          END IF;

          v_after_qty := ROUND(GREATEST(0, v_before_qty + v_delta)::NUMERIC, 2);

          UPDATE public.products
          SET
            warehouse_stocks = jsonb_set(
              COALESCE(warehouse_stocks, '{}'::jsonb),
              ARRAY[v_ret.warehouse_id::text],
              to_jsonb(v_after_qty),
              TRUE
            ),
            updated_at = NOW()
          WHERE id = v_prod.id AND company_id = v_company_id;

          v_mov_count := v_mov_count + 1;
          INSERT INTO public.stock_movements (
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
            quantity_delta,
            before_qty,
            after_qty,
            unit_cost,
            notes,
            created_by,
            created_by_name
          ) VALUES (
            v_company_id,
            'MOV-RET-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
            v_mov_type,
            v_ret.return_type,
            v_ret.id,
            v_ret.return_number,
            v_prod.id,
            COALESCE(NULLIF(v_item.sku, ''), v_prod.sku),
            COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
            v_ret.warehouse_id,
            COALESCE(NULLIF(v_wh_name, ''), v_ret.warehouse_name, ''),
            v_delta,
            v_before_qty,
            v_after_qty,
            COALESCE(v_item.unit_price, 0),
            'Posting ' || v_ret.return_type || ' ' || v_ret.return_number,
            v_actor_id,
            COALESCE(v_actor_name, '')
          );
        END IF;
      END IF;
    END LOOP;

    IF v_item_count = 0 THEN
      RAISE EXCEPTION 'Dokumen retur % tidak memiliki baris item', v_ret.return_number;
    END IF;
  END IF;

  -- Penyesuaian saldo A/P Invoice untuk AP_CREDIT_MEMO / AP_DEBIT_MEMO
  IF v_ret.return_type IN ('AP_CREDIT_MEMO', 'AP_DEBIT_MEMO') AND v_ret.ap_invoice_id IS NOT NULL THEN
    SELECT * INTO v_ap_inv
    FROM public.ap_invoices
    WHERE id = v_ret.ap_invoice_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_ap_inv.id IS NULL THEN
      RAISE EXCEPTION 'A/P Invoice referensi tidak ditemukan';
    END IF;
    IF v_ap_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Memo tidak dapat diterapkan ke A/P Invoice berstatus %', v_ap_inv.status;
    END IF;

    IF v_ret.return_type = 'AP_CREDIT_MEMO' THEN
      v_new_balance := GREATEST(0, ROUND((v_ap_inv.balance_due - v_ret.total_amount)::NUMERIC, 2));
      v_new_inv_status := CASE WHEN v_new_balance <= 0.01 THEN 'Closed' ELSE v_ap_inv.status END;
      UPDATE public.ap_invoices
      SET
        credit_memo_amount = ROUND((credit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
        balance_due = CASE WHEN v_new_balance <= 0.01 THEN 0 ELSE v_new_balance END,
        status = v_new_inv_status,
        updated_at = NOW()
      WHERE id = v_ap_inv.id AND company_id = v_company_id;
    ELSE
      v_new_balance := ROUND((v_ap_inv.balance_due + v_ret.total_amount)::NUMERIC, 2);
      UPDATE public.ap_invoices
      SET
        debit_memo_amount = ROUND((debit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
        balance_due = v_new_balance,
        status = CASE WHEN status IN ('Paid', 'Closed') THEN 'Open' ELSE status END,
        updated_at = NOW()
      WHERE id = v_ap_inv.id AND company_id = v_company_id;
    END IF;
  END IF;

  -- Penyesuaian saldo A/R Invoice untuk AR_CREDIT_MEMO / AR_DEBIT_MEMO
  IF v_ret.return_type IN ('AR_CREDIT_MEMO', 'AR_DEBIT_MEMO') AND v_ret.ar_invoice_id IS NOT NULL THEN
    SELECT * INTO v_ar_inv
    FROM public.ar_invoices
    WHERE id = v_ret.ar_invoice_id AND company_id = v_company_id
    FOR UPDATE;
    IF v_ar_inv.id IS NULL THEN
      RAISE EXCEPTION 'A/R Invoice referensi tidak ditemukan';
    END IF;
    IF v_ar_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Memo tidak dapat diterapkan ke A/R Invoice berstatus %', v_ar_inv.status;
    END IF;

    IF v_ret.return_type = 'AR_CREDIT_MEMO' THEN
      v_new_balance := GREATEST(0, ROUND((v_ar_inv.balance_due - v_ret.total_amount)::NUMERIC, 2));
      v_new_inv_status := CASE WHEN v_new_balance <= 0.01 THEN 'Closed' ELSE v_ar_inv.status END;
      UPDATE public.ar_invoices
      SET
        credit_memo_amount = ROUND((credit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
        balance_due = CASE WHEN v_new_balance <= 0.01 THEN 0 ELSE v_new_balance END,
        status = v_new_inv_status,
        updated_at = NOW()
      WHERE id = v_ar_inv.id AND company_id = v_company_id;
    ELSE
      v_new_balance := ROUND((v_ar_inv.balance_due + v_ret.total_amount)::NUMERIC, 2);
      UPDATE public.ar_invoices
      SET
        debit_memo_amount = ROUND((debit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
        balance_due = v_new_balance,
        status = CASE WHEN status IN ('Paid', 'Closed') THEN 'Open' ELSE status END,
        updated_at = NOW()
      WHERE id = v_ar_inv.id AND company_id = v_company_id;
    END IF;
  END IF;

  UPDATE public.document_returns
  SET
    is_posted = TRUE,
    status = 'Closed',
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_ret.id AND company_id = v_company_id;

  RETURN jsonb_build_object(
    'document_return_id', v_ret.id,
    'return_number', v_ret.return_number,
    'return_type', v_ret.return_type,
    'status', 'Closed',
    'stock_movements_created', v_mov_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_document_return(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_document_return(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
