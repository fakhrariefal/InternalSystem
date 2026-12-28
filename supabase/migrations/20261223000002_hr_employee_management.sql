-- HR & Employee Management Module Migration
-- PT Domestiq Hub Indonesia ERP
-- Enforces company-level multi-tenant isolation & role-based access control.

CREATE TABLE IF NOT EXISTS public.hr_employees (
  id text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  nik text NOT NULL,
  full_name text NOT NULL,
  email text,
  phone text,
  department text NOT NULL,
  position text NOT NULL,
  employment_status text NOT NULL DEFAULT 'TETAP'
    CHECK (employment_status IN ('TETAP', 'KONTRAK', 'PROBATION', 'MAGANG', 'RESIGN')),
  join_date date NOT NULL,
  contract_end_date date,
  manager_name text,
  linked_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  base_salary_idr numeric(18,2) NOT NULL DEFAULT 0,
  annual_leave_quota integer NOT NULL DEFAULT 12 CHECK (annual_leave_quota >= 0),
  npwp text,
  bpjs_kesehatan text,
  bpjs_ketenagakerjaan text,
  has_ktp_doc boolean NOT NULL DEFAULT true,
  has_contract_doc boolean NOT NULL DEFAULT true,
  address text,
  emergency_contact text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, nik)
);

CREATE TABLE IF NOT EXISTS public.hr_attendance_logs (
  id text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id text NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  status text NOT NULL DEFAULT 'HADIR'
    CHECK (status IN ('HADIR', 'TERLAMBAT', 'IZIN', 'SAKIT', 'CUTI', 'ALPHA')),
  check_in_time text,
  check_out_time text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, employee_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS public.hr_leave_requests (
  id text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id text NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  employee_name text NOT NULL,
  department text NOT NULL,
  leave_type text NOT NULL
    CHECK (leave_type IN ('CUTI_TAHUNAN', 'IZIN', 'SAKIT', 'CUTI_MELAHIRKAN', 'CUTI_KHUSUS')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  total_days integer NOT NULL DEFAULT 1 CHECK (total_days > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_employees_company ON public.hr_employees(company_id);
CREATE INDEX IF NOT EXISTS idx_hr_attendance_company_date ON public.hr_attendance_logs(company_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_hr_leaves_company_status ON public.hr_leave_requests(company_id, status);

ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_requests ENABLE ROW LEVEL SECURITY;

-- hr_employees: tenant-isolated read for operational roles; write/delete restricted to Direktur & Manager
DROP POLICY IF EXISTS "hr_employees_auth_rw" ON public.hr_employees;
DROP POLICY IF EXISTS "hr_employees_select_tenant" ON public.hr_employees;
DROP POLICY IF EXISTS "hr_employees_write_hr_admin" ON public.hr_employees;
CREATE POLICY "hr_employees_select_tenant" ON public.hr_employees
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() <> 'Angel Investor'
  );
CREATE POLICY "hr_employees_write_hr_admin" ON public.hr_employees
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );

-- hr_attendance_logs: tenant-isolated read for operational roles; write/delete restricted to Direktur & Manager
DROP POLICY IF EXISTS "hr_attendance_logs_auth_rw" ON public.hr_attendance_logs;
DROP POLICY IF EXISTS "hr_attendance_select_tenant" ON public.hr_attendance_logs;
DROP POLICY IF EXISTS "hr_attendance_write_hr_admin" ON public.hr_attendance_logs;
CREATE POLICY "hr_attendance_select_tenant" ON public.hr_attendance_logs
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() <> 'Angel Investor'
  );
CREATE POLICY "hr_attendance_write_hr_admin" ON public.hr_attendance_logs
  FOR ALL TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );

-- hr_leave_requests: operational roles can read & submit pending requests; Direktur/Manager approve/update/delete
DROP POLICY IF EXISTS "hr_leave_requests_auth_rw" ON public.hr_leave_requests;
DROP POLICY IF EXISTS "hr_leaves_select_tenant" ON public.hr_leave_requests;
DROP POLICY IF EXISTS "hr_leaves_insert_tenant" ON public.hr_leave_requests;
DROP POLICY IF EXISTS "hr_leaves_update_hr_admin" ON public.hr_leave_requests;
DROP POLICY IF EXISTS "hr_leaves_delete_hr_admin" ON public.hr_leave_requests;
CREATE POLICY "hr_leaves_select_tenant" ON public.hr_leave_requests
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() <> 'Angel Investor'
  );
CREATE POLICY "hr_leaves_insert_tenant" ON public.hr_leave_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
    AND status = 'PENDING'
  );
CREATE POLICY "hr_leaves_update_hr_admin" ON public.hr_leave_requests
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );
CREATE POLICY "hr_leaves_delete_hr_admin" ON public.hr_leave_requests
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager')
  );
