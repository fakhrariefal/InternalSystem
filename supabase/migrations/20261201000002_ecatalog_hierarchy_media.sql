-- ============================================================================
-- MIGRATION: E-Katalog 3-Level Hierarchy, Brand Filter, Multi-Photo Gallery,
-- Variants, & Rich Text HTML Description
-- ============================================================================

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS catalog_brands JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.catalog_categories
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sub_sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_html TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS gallery_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_catalog_categories_parent
  ON public.catalog_categories (company_id, level, parent_id, sort_order ASC);

CREATE OR REPLACE FUNCTION public.get_public_catalog(p_company_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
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
    'logoUrl', c.logo_url,
    'catalogBrands', COALESCE(c.catalog_brands, '[]'::jsonb)
  )
  INTO v_company
  FROM public.companies c
  WHERE c.id = v_company_id
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(row_to_json(cc.*) ORDER BY cc.level ASC, cc.sort_order ASC, cc.name ASC), '[]'::jsonb)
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
