-- ============================================================================
-- DOMESTIQ HUB SYSTEM — NORMALIZE ROLE CHECKS ON COST LAYER & LANDED COST RLS
-- Path: supabase/migrations/20261217000006_normalize_cost_layer_rls.sql
--
-- Memastikan policy tulis inventory_cost_layers, landed_costs, dan
-- landed_cost_allocations memakai public.normalize_user_role(public.current_user_role())
-- sehingga varian role seperti 'Super Admin' atau perbedaan huruf kapital
-- tetap dikenali sebagai 'Direktur' secara konsisten dengan RLS lainnya.
-- ============================================================================

DROP POLICY IF EXISTS inventory_cost_layers_tenant_write ON public.inventory_cost_layers;
CREATE POLICY inventory_cost_layers_tenant_write ON public.inventory_cost_layers
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing'
    )
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing'
    )
  );

DROP POLICY IF EXISTS landed_costs_tenant_write ON public.landed_costs;
CREATE POLICY landed_costs_tenant_write ON public.landed_costs
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse'
    )
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse'
    )
  );

DROP POLICY IF EXISTS landed_cost_allocations_tenant_write ON public.landed_cost_allocations;
CREATE POLICY landed_cost_allocations_tenant_write ON public.landed_cost_allocations
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse'
    )
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.normalize_user_role(public.current_user_role()) IN (
      'Direktur', 'Manager', 'Purchasing', 'Finance', 'Warehouse'
    )
  );
