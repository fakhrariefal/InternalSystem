-- Migration: Master Product Multi-Level Hierarchy, Rich Text, Gallery, Variants & Catalog Source Link
-- Safe, idempotent ALTER TABLE migration building on 20261201000002_ecatalog_hierarchy_media.sql

-- 1. Extend public.products so Master Data carries the full hierarchy, brand, rich HTML, gallery & variants
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS catalog_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sub_sub_category_id UUID REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sub_sub_category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_html TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS highlights TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS gallery_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_products_hierarchy
  ON public.products (company_id, catalog_category_id, sub_category_id, sub_sub_category_id);

CREATE INDEX IF NOT EXISTS idx_products_brand
  ON public.products (company_id, brand);

-- 2. Link catalog_items back to Master Data product id when pulled from Master Data
ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS source_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL;

-- 3. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
