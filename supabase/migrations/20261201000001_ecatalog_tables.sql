-- Migration: E-Katalog Produk & Public Catalog View
CREATE TABLE IF NOT EXISTS public.catalog_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.catalog_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  category_name TEXT DEFAULT '',
  name TEXT NOT NULL,
  sku TEXT DEFAULT '',
  description TEXT DEFAULT '',
  highlights TEXT DEFAULT '',
  unit_label TEXT DEFAULT '',
  price_display TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  published BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_categories_company
  ON public.catalog_categories (company_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_catalog_items_company_pub
  ON public.catalog_items (company_id, published, category_id, sort_order ASC);

ALTER TABLE public.catalog_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  catalog_tables TEXT[] := ARRAY['catalog_categories', 'catalog_items'];
BEGIN
  FOREACH tbl IN ARRAY catalog_tables LOOP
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
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (company_id = public.current_company_id() AND public.current_user_role() NOT IN (''Viewer'', ''Angel Investor''));',
      tbl || '_delete_editor', tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS catalog_categories_public_read ON public.catalog_categories;
CREATE POLICY catalog_categories_public_read ON public.catalog_categories
  FOR SELECT TO anon
  USING (active = TRUE);

DROP POLICY IF EXISTS catalog_items_public_read ON public.catalog_items;
CREATE POLICY catalog_items_public_read ON public.catalog_items
  FOR SELECT TO anon
  USING (published = TRUE);

CREATE OR REPLACE FUNCTION public.get_public_catalog(p_company_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_company JSONB;
  v_categories JSONB;
  v_items JSONB;
BEGIN
  v_company_id := COALESCE(
    p_company_id,
    (SELECT id FROM public.companies ORDER BY created_at ASC LIMIT 1)
  );

  IF v_company_id IS NULL THEN
    RETURN jsonb_build_object(
      'company', NULL,
      'categories', '[]'::jsonb,
      'items', '[]'::jsonb
    );
  END IF;

  SELECT jsonb_build_object(
    'id', c.id,
    'companyName', c.company_name,
    'tagline', c.tagline,
    'address', c.address,
    'phone', c.phone,
    'email', c.email,
    'logoUrl', c.logo_url
  )
  INTO v_company
  FROM public.companies c
  WHERE c.id = v_company_id
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(row_to_json(cc.*) ORDER BY cc.sort_order ASC, cc.name ASC), '[]'::jsonb)
  INTO v_categories
  FROM public.catalog_categories cc
  WHERE cc.company_id = v_company_id AND cc.active = TRUE;

  SELECT COALESCE(jsonb_agg(row_to_json(ci.*) ORDER BY ci.is_featured DESC, ci.sort_order ASC, ci.name ASC), '[]'::jsonb)
  INTO v_items
  FROM public.catalog_items ci
  WHERE ci.company_id = v_company_id AND ci.published = TRUE;

  RETURN jsonb_build_object(
    'company', v_company,
    'categories', v_categories,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_catalog(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(UUID) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
