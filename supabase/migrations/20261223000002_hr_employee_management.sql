-- HR & Employee Management Module Migration
-- PT Domestiq Hub Indonesia ERP

CREATE TABLE IF NOT EXISTS public.hr_employees (
  id text PRIMARY KEY,
  company_id text NOT NULL,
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
  linked_user_id text,
  base_salary_idr numeric(18,2) NOT NULL DEFAULT 0,
  annual_leave_quota integer NOT NULL DEFAULT 12,
  npwp text,
  bpjs_kesehatan text,
  bpjs_ketenagakerjaan text,
  has_ktp_doc boolean NOT NULL DEFAULT true,
  has_contract_doc boolean NOT NULL DEFAULT true,
  address text,
  emergency_contact text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_attendance_logs (
  id text PRIMARY KEY,
  company_id text NOT NULL,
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
  company_id text NOT NULL,
  employee_id text NOT NULL REFERENCES public.hr_employees(id) ON DELETE CASCADE,
  employee_name text NOT NULL,
  department text NOT NULL,
  leave_type text NOT NULL
    CHECK (leave_type IN ('CUTI_TAHUNAN', 'IZIN', 'SAKIT', 'CUTI_MELAHIRKAN', 'CUTI_KHUSUS')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  total_days integer NOT NULL DEFAULT 1,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hr_employees_auth_rw" ON public.hr_employees;
CREATE POLICY "hr_employees_auth_rw" ON public.hr_employees
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "hr_attendance_logs_auth_rw" ON public.hr_attendance_logs;
CREATE POLICY "hr_attendance_logs_auth_rw" ON public.hr_attendance_logs
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "hr_leave_requests_auth_rw" ON public.hr_leave_requests;
CREATE POLICY "hr_leave_requests_auth_rw" ON public.hr_leave_requests
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
