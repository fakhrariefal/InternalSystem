-- Migration: CRM Pipeline, Follow-Up Activities & Public E-Catalog RFQ Auto-Capture
CREATE TABLE IF NOT EXISTS public.crm_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  lead_code TEXT NOT NULL,
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'WHATSAPP',
  stage TEXT NOT NULL DEFAULT 'NEW',
  estimated_value_idr NUMERIC(18, 2) NOT NULL DEFAULT 0,
  probability_percent NUMERIC(5, 2) NOT NULL DEFAULT 15,
  expected_close_date TEXT DEFAULT '',
  next_follow_up_date TEXT DEFAULT '',
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  owner_name TEXT DEFAULT '',
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  converted_quotation_id UUID REFERENCES public.sales_quotations(id) ON DELETE SET NULL,
  converted_quotation_number TEXT DEFAULT '',
  converted_so_id UUID REFERENCES public.sales_orders(id) ON DELETE SET NULL,
  converted_so_number TEXT DEFAULT '',
  lost_reason TEXT DEFAULT '',
  external_ref_code TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.crm_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  activity_type TEXT NOT NULL DEFAULT 'NOTE',
  summary TEXT NOT NULL,
  outcome TEXT DEFAULT '',
  follow_up_date TEXT DEFAULT '',
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_leads_company_stage
  ON public.crm_leads (company_id, stage, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_leads_company_source
  ON public.crm_leads (company_id, source, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_leads_followup
  ON public.crm_leads (company_id, next_follow_up_date);

CREATE INDEX IF NOT EXISTS idx_crm_activities_company_lead
  ON public.crm_activities (company_id, lead_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_activities_company_followup
  ON public.crm_activities (company_id, completed, follow_up_date);

ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  crm_tables TEXT[] := ARRAY['crm_leads', 'crm_activities'];
BEGIN
  FOREACH tbl IN ARRAY crm_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (company_id = public.current_company_id());',
      tbl || '_select_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (company_id = public.current_company_id() AND public.current_user_role() IN (''Direktur'', ''Manager'', ''Sales''));',
      tbl || '_insert_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_tenant', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (company_id = public.current_company_id() AND public.current_user_role() IN (''Direktur'', ''Manager'', ''Sales'')) WITH CHECK (company_id = public.current_company_id() AND public.current_user_role() IN (''Direktur'', ''Manager'', ''Sales''));',
      tbl || '_update_tenant', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_director', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (company_id = public.current_company_id() AND public.current_user_role() IN (''Direktur'', ''Manager'', ''Sales''));',
      tbl || '_delete_director', tbl
    );
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.submit_public_catalog_rfq_lead(
  p_company_id UUID DEFAULT NULL,
  p_ref_code TEXT DEFAULT '',
  p_company_name TEXT DEFAULT '',
  p_contact_name TEXT DEFAULT '',
  p_phone TEXT DEFAULT '',
  p_email TEXT DEFAULT '',
  p_notes TEXT DEFAULT '',
  p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_lead_id UUID;
  v_lead_code TEXT;
  v_today TEXT := TO_CHAR(NOW(), 'YYYY-MM-DD');
  v_year TEXT := TO_CHAR(NOW(), 'YYYY');
  v_seq INT;
BEGIN
  v_company_id := COALESCE(
    p_company_id,
    (SELECT id FROM public.companies ORDER BY created_at ASC LIMIT 1)
  );

  IF v_company_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Company not found');
  END IF;

  IF COALESCE(TRIM(p_company_name), '') = '' OR COALESCE(TRIM(p_contact_name), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Company name and contact name are required');
  END IF;

  SELECT COALESCE(MAX(NULLIF(REGEXP_REPLACE(lead_code, '^CRM-' || v_year || '-', ''), '')::INT), 0) + 1
  INTO v_seq
  FROM public.crm_leads
  WHERE company_id = v_company_id AND lead_code LIKE 'CRM-' || v_year || '-%';

  v_lead_code := 'CRM-' || v_year || '-' || LPAD(v_seq::TEXT, 4, '0');

  INSERT INTO public.crm_leads (
    company_id,
    lead_code,
    company_name,
    contact_name,
    phone,
    email,
    source,
    stage,
    estimated_value_idr,
    probability_percent,
    next_follow_up_date,
    external_ref_code,
    items,
    notes,
    created_by_name
  ) VALUES (
    v_company_id,
    v_lead_code,
    LEFT(TRIM(p_company_name), 160),
    LEFT(TRIM(p_contact_name), 120),
    LEFT(TRIM(COALESCE(p_phone, '')), 60),
    LEFT(TRIM(COALESCE(p_email, '')), 160),
    'CATALOG_RFQ',
    'NEW',
    0,
    15,
    v_today,
    LEFT(TRIM(COALESCE(p_ref_code, '')), 60),
    COALESCE(p_items, '[]'::jsonb),
    LEFT(TRIM(COALESCE(p_notes, '')), 1000),
    'E-Katalog Publik'
  )
  RETURNING id INTO v_lead_id;

  INSERT INTO public.crm_activities (
    company_id,
    lead_id,
    activity_type,
    summary,
    outcome,
    follow_up_date,
    completed,
    created_by_name
  ) VALUES (
    v_company_id,
    v_lead_id,
    'EMAIL',
    'Permintaan penawaran masuk dari E-Katalog Publik (' || COALESCE(NULLIF(TRIM(p_ref_code), ''), v_lead_code) || ')',
    'Segera tindak lanjuti ketersediaan stok dan kirim Quotation.',
    v_today,
    FALSE,
    'E-Katalog Publik'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_lead_id,
    'leadCode', v_lead_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_catalog_rfq_lead(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_catalog_rfq_lead(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
