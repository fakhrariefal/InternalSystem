-- Migration: Ensure contact_name in crm_leads has safe default to prevent not-null constraint errors
ALTER TABLE IF EXISTS public.crm_leads ALTER COLUMN contact_name SET DEFAULT 'PIC Purchasing';
