-- ============================================================================
-- DOMESTIQ HUB SYSTEM — ATOMIC RESET RPC PERMISSIONS & SCHEMA RELOAD
-- Path: supabase/migrations/20261217000005_atomic_reset_grants.sql
-- ============================================================================

DO $grants$
BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_reset_company_database_atomic(UUID, TEXT, UUID) FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_reset_company_database_atomic(UUID, TEXT, UUID) TO authenticated';
  PERFORM pg_notify('pgrst', 'reload schema');
END;
$grants$;
