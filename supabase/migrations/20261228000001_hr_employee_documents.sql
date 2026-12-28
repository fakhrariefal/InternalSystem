-- HR Employee Documents Table Migration
-- Supports multi-document uploads (PDF <= 1 MB and auto-compressed photos) per employee.
-- Enforces company-level multi-tenant isolation & sensitive HR RBAC.

CREATE TABLE IF NOT EXISTS public.hr_employee_documents (
  id text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id text NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'LAINNYA'
    CHECK (category IN ('KTP', 'NPWP', 'BPJS', 'KONTRAK', 'IJAZAH', 'KK', 'SKCK', 'SERTIFIKAT', 'LAINNYA')),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  original_size_bytes bigint NOT NULL CHECK (original_size_bytes > 0),
  stored_size_bytes bigint NOT NULL CHECK (stored_size_bytes > 0),
  compressed boolean NOT NULL DEFAULT false,
  storage_url text NOT NULL,
  storage_kind text NOT NULL DEFAULT 'supabase'
    CHECK (storage_kind IN ('supabase', 'indexeddb', 'inline')),
  uploaded_by text,
  notes text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_employee_docs_company_emp
  ON public.hr_employee_documents(company_id, employee_id);

ALTER TABLE public.hr_employee_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hr_employee_docs_select_sensitive" ON public.hr_employee_documents;
DROP POLICY IF EXISTS "hr_employee_docs_write_hr_admin" ON public.hr_employee_documents;

CREATE POLICY "hr_employee_docs_select_sensitive" ON public.hr_employee_documents
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  );

CREATE POLICY "hr_employee_docs_write_hr_admin" ON public.hr_employee_documents
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );
