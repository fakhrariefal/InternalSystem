ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_policy TEXT NOT NULL DEFAULT 'STOCKED';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_stock_policy_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_stock_policy_check
      CHECK (stock_policy IN ('STOCKED', 'NON_STOCK'));
  END IF;
END $$;

UPDATE public.products
SET stock_policy = 'NON_STOCK'
WHERE is_service = TRUE AND stock_policy IS DISTINCT FROM 'NON_STOCK';
