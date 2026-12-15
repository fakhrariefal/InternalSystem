-- ============================================================================
-- DOMESTIQ HUB SYSTEM — AUTOMATED ACCOUNTING & POSTING PERIODS (TAHAP 2)
-- Path: supabase/migrations/20261204000002_automated_accounting_periods.sql
--
-- Cakupan Tahap 2 (Setara SAP Business One):
--   1. Kontrol Periode Akuntansi (`accounting_periods`: Open / Locked / Closed)
--      + Database Trigger pemblokir transaksi mundur / periode terkunci
--   2. Pemetaan Akun Otomatis (`gl_account_determinations`: Inventory, GRNI,
--      COGS, Revenue, A/R, A/P, PPN Masukan/Keluaran, Realized/Unrealized FX)
--   3. Tabel Baris Jurnal Ternormalisasi (`journal_entry_lines`) tersinkronisasi
--      otomatis dengan `journal_entries`
--   4. Event-Driven Double-Entry Journal di tingkat PostgreSQL RPC untuk:
--      - Goods Receipt PO (GRPO): Dr Inventory / Cr GRNI
--      - A/P Invoice (3-Way Match): Dr GRNI (+ PPN Masukan +/- Realized FX) / Cr A/P
--      - Delivery Order (DO): Dr COGS (HPP) / Cr Inventory
--      - A/R Invoice (3-Way Match): Dr A/R / Cr Revenue + Cr PPN Keluaran
--      - Document Return / Credit & Debit Memo: Jurnal pembalik / penyesuaian
--      - Invoice Payment (AP & AR + SAP AP/AR): Cash/Bank vs A/P or A/R +/- FX Gain/Loss
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ENHANCE journal_entries & BUAT TABEL journal_entry_lines
-- ----------------------------------------------------------------------------
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS posting_date DATE,
  ADD COLUMN IF NOT EXISTS is_auto_generated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS source_module TEXT NOT NULL DEFAULT '';

-- Backfill posting_date dari entry_date
UPDATE public.journal_entries
SET posting_date = COALESCE(
  CASE WHEN entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(entry_date, 10)::DATE ELSE NULL END,
  created_at::DATE,
  CURRENT_DATE
)
WHERE posting_date IS NULL;

CREATE TABLE IF NOT EXISTS public.journal_entry_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL DEFAULT 1 CHECK (line_number >= 1),
  account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  account_code TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  debit_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit_idr >= 0),
  credit_idr NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_idr >= 0),
  currency TEXT NOT NULL DEFAULT 'IDR',
  exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  foreign_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  memo TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (journal_entry_id, line_number),
  CONSTRAINT chk_jel_debit_or_credit CHECK (debit_idr >= 0 AND credit_idr >= 0 AND (debit_idr > 0 OR credit_idr > 0))
);

-- Backfill journal_entry_lines dari journal_entries.lines JSONB secara idempoten
INSERT INTO public.journal_entry_lines (
  company_id,
  journal_entry_id,
  line_number,
  account_id,
  account_code,
  account_name,
  debit_idr,
  credit_idr,
  currency,
  exchange_rate,
  foreign_amount,
  memo,
  created_at
)
SELECT
  je.company_id,
  je.id,
  elem.ordinality::INTEGER,
  CASE
    WHEN NULLIF(elem.line->>'accountId', '') IS NOT NULL
      AND (elem.line->>'accountId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND EXISTS (SELECT 1 FROM public.chart_of_accounts coa WHERE coa.id = (elem.line->>'accountId')::UUID)
    THEN (elem.line->>'accountId')::UUID
    ELSE NULL
  END,
  COALESCE(NULLIF(elem.line->>'accountCode', ''), '-'),
  COALESCE(NULLIF(elem.line->>'accountName', ''), '-'),
  GREATEST(0, COALESCE((elem.line->>'debitIdr')::NUMERIC, 0)),
  GREATEST(0, COALESCE((elem.line->>'creditIdr')::NUMERIC, 0)),
  COALESCE(NULLIF(elem.line->>'currency', ''), 'IDR'),
  GREATEST(0.0001, COALESCE((elem.line->>'exchangeRate')::NUMERIC, 1)),
  COALESCE((elem.line->>'foreignAmount')::NUMERIC, 0),
  COALESCE(elem.line->>'memo', ''),
  COALESCE(je.created_at, NOW())
FROM public.journal_entries je
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(je.lines, '[]'::jsonb)) WITH ORDINALITY AS elem(line, ordinality)
WHERE GREATEST(0, COALESCE((elem.line->>'debitIdr')::NUMERIC, 0)) > 0
   OR GREATEST(0, COALESCE((elem.line->>'creditIdr')::NUMERIC, 0)) > 0
ON CONFLICT (journal_entry_id, line_number) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. TABEL accounting_periods ('Open' | 'Locked' | 'Closed')
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period_code TEXT NOT NULL,
  period_name TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Locked', 'Closed')),
  notes TEXT NOT NULL DEFAULT '',
  locked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  locked_by_name TEXT NOT NULL DEFAULT '',
  locked_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  closed_by_name TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, period_code),
  CONSTRAINT chk_accounting_period_dates CHECK (start_date <= end_date)
);

-- Migrasi data eksisting dari accounting_period_locks -> accounting_periods secara idempoten
INSERT INTO public.accounting_periods (
  company_id,
  period_code,
  period_name,
  start_date,
  end_date,
  status,
  notes,
  locked_by,
  locked_by_name,
  locked_at,
  updated_at
)
SELECT
  apl.company_id,
  apl.period_key,
  'Periode ' || apl.period_key,
  to_date(apl.period_key || '-01', 'YYYY-MM-DD'),
  (date_trunc('month', to_date(apl.period_key || '-01', 'YYYY-MM-DD')) + INTERVAL '1 month - 1 day')::DATE,
  CASE WHEN apl.locked THEN 'Locked' ELSE 'Open' END,
  COALESCE(apl.notes, ''),
  apl.locked_by,
  COALESCE(apl.locked_by_name, ''),
  apl.locked_at,
  COALESCE(apl.updated_at, NOW())
FROM public.accounting_period_locks apl
WHERE apl.period_key ~ '^\d{4}-\d{2}$'
ON CONFLICT (company_id, period_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. TABEL gl_account_determinations (G/L Account Determination SAP B1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gl_account_determinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID UNIQUE NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  inventory_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  grni_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  cogs_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  revenue_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  ar_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  ap_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  ppn_masukan_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  ppn_keluaran_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  realized_fx_gain_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  realized_fx_loss_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  unrealized_fx_gain_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  unrealized_fx_loss_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  default_cash_bank_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed akun GL standar yang dibutuhkan (GRNI 2102, Forex Gain/Loss 7101/7102/7201)
-- untuk setiap perusahaan yang sudah ada
DO $$
DECLARE
  v_comp RECORD;
BEGIN
  FOR v_comp IN SELECT id FROM public.companies LOOP
    INSERT INTO public.chart_of_accounts (
      company_id, code, name, category, normal_balance, opening_balance_idr, description, active
    )
    SELECT v_comp.id, '2102', 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit', 0,
           'Akun perantara SAP B1 Goods Receipt Not Invoiced antara GRPO dan A/P Invoice.', TRUE
    WHERE NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '2102'
    );

    INSERT INTO public.chart_of_accounts (
      company_id, code, name, category, normal_balance, opening_balance_idr, description, active
    )
    SELECT v_comp.id, '7101', 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit', 0,
           'Keuntungan selisih kurs mata uang asing saat settlement faktur atau pembayaran.', TRUE
    WHERE NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7101'
    );

    INSERT INTO public.chart_of_accounts (
      company_id, code, name, category, normal_balance, opening_balance_idr, description, active
    )
    SELECT v_comp.id, '7102', 'Selisih Kurs Belum Terealisasi', 'Pendapatan', 'Kredit', 0,
           'Penilaian ulang selisih kurs akhir periode (Unrealized Forex Gain/Loss).', TRUE
    WHERE NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7102'
    );

    INSERT INTO public.chart_of_accounts (
      company_id, code, name, category, normal_balance, opening_balance_idr, description, active
    )
    SELECT v_comp.id, '7201', 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit', 0,
           'Kerugian selisih kurs mata uang asing saat pencocokan faktur atau pembayaran.', TRUE
    WHERE NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7201'
    );

    INSERT INTO public.gl_account_determinations (
      company_id,
      inventory_account_id,
      grni_account_id,
      cogs_account_id,
      revenue_account_id,
      ar_account_id,
      ap_account_id,
      ppn_masukan_account_id,
      ppn_keluaran_account_id,
      realized_fx_gain_account_id,
      realized_fx_loss_account_id,
      unrealized_fx_gain_account_id,
      unrealized_fx_loss_account_id,
      default_cash_bank_account_id
    )
    SELECT
      v_comp.id,
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '1301' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '2102' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '5101' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '4101' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '1201' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '2101' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '1401' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '2201' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7101' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7201' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7102' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code = '7201' LIMIT 1),
      (SELECT id FROM public.chart_of_accounts WHERE company_id = v_comp.id AND code IN ('1102','1103','1101') ORDER BY code LIMIT 1)
    ON CONFLICT (company_id) DO NOTHING;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. INDEXES & ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_accounting_periods_company_dates
  ON public.accounting_periods (company_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_accounting_periods_status
  ON public.accounting_periods (company_id, status);
CREATE INDEX IF NOT EXISTS idx_journal_entries_posting_date
  ON public.journal_entries (company_id, posting_date DESC);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_je
  ON public.journal_entry_lines (journal_entry_id, line_number);
CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_account
  ON public.journal_entry_lines (company_id, account_id);

ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_account_determinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entry_lines ENABLE ROW LEVEL SECURITY;

-- Policies: accounting_periods
DROP POLICY IF EXISTS accounting_periods_select_tenant ON public.accounting_periods;
CREATE POLICY accounting_periods_select_tenant ON public.accounting_periods
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS accounting_periods_insert_finance ON public.accounting_periods;
CREATE POLICY accounting_periods_insert_finance ON public.accounting_periods
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  );

DROP POLICY IF EXISTS accounting_periods_update_finance ON public.accounting_periods;
CREATE POLICY accounting_periods_update_finance ON public.accounting_periods
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  );

DROP POLICY IF EXISTS accounting_periods_delete_director ON public.accounting_periods;
CREATE POLICY accounting_periods_delete_director ON public.accounting_periods
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  );

-- Policies: gl_account_determinations
DROP POLICY IF EXISTS gl_det_select_tenant ON public.gl_account_determinations;
CREATE POLICY gl_det_select_tenant ON public.gl_account_determinations
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS gl_det_insert_finance ON public.gl_account_determinations;
CREATE POLICY gl_det_insert_finance ON public.gl_account_determinations
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  );

DROP POLICY IF EXISTS gl_det_update_finance ON public.gl_account_determinations;
CREATE POLICY gl_det_update_finance ON public.gl_account_determinations
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() IN ('Direktur', 'Manager', 'Finance')
  );

DROP POLICY IF EXISTS gl_det_delete_director ON public.gl_account_determinations;
CREATE POLICY gl_det_delete_director ON public.gl_account_determinations
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  );

-- Policies: journal_entry_lines
DROP POLICY IF EXISTS jel_select_tenant ON public.journal_entry_lines;
CREATE POLICY jel_select_tenant ON public.journal_entry_lines
  FOR SELECT TO authenticated
  USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS jel_insert_tenant ON public.journal_entry_lines;
CREATE POLICY jel_insert_tenant ON public.journal_entry_lines
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  );

DROP POLICY IF EXISTS jel_update_tenant ON public.journal_entry_lines;
CREATE POLICY jel_update_tenant ON public.journal_entry_lines
  FOR UPDATE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND public.current_user_role() NOT IN ('Viewer', 'Angel Investor')
  );

DROP POLICY IF EXISTS jel_delete_director ON public.journal_entry_lines;
CREATE POLICY jel_delete_director ON public.journal_entry_lines
  FOR DELETE TO authenticated
  USING (
    company_id = public.current_company_id()
    AND public.current_user_role() = 'Direktur'
  );

-- ----------------------------------------------------------------------------
-- 5. INTEGRITY TRIGGERS: ACCOUNTING PERIODS & PERIOD LOCK ENFORCEMENT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_guard_accounting_periods()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_overlap_code TEXT;
BEGIN
  IF NEW.start_date > NEW.end_date THEN
    RAISE EXCEPTION 'Tanggal mulai periode (%) tidak boleh melebihi tanggal akhir (%)', NEW.start_date, NEW.end_date;
  END IF;

  -- Mencegah periode dengan status Closed dibuka kembali (SAP B1 Closing Integrity)
  IF TG_OP = 'UPDATE' AND OLD.status = 'Closed' AND NEW.status <> 'Closed' THEN
    RAISE EXCEPTION 'Periode % sudah berstatus Closed permanen dan tidak dapat dibuka kembali.', OLD.period_code;
  END IF;

  IF TG_OP = 'DELETE' AND OLD.status = 'Closed' THEN
    RAISE EXCEPTION 'Periode % berstatus Closed permanen dan tidak boleh dihapus.', OLD.period_code;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT ap.period_code INTO v_overlap_code
    FROM public.accounting_periods ap
    WHERE ap.company_id = NEW.company_id
      AND ap.id <> NEW.id
      AND ap.start_date <= NEW.end_date
      AND ap.end_date >= NEW.start_date
    LIMIT 1;

    IF v_overlap_code IS NOT NULL THEN
      RAISE EXCEPTION 'Rentang tanggal % s/d % bertabrakan dengan periode %',
        NEW.start_date, NEW.end_date, v_overlap_code;
    END IF;
    NEW.updated_at := NOW();
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_accounting_periods ON public.accounting_periods;
CREATE TRIGGER trg_guard_accounting_periods
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounting_periods
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_accounting_periods();

-- Helper reusable untuk mengecek apakah posting_date terkunci/tutup buku
CREATE OR REPLACE FUNCTION public.fn_assert_open_posting_period(
  p_company_id UUID,
  p_posting_date DATE
)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period RECORD;
  v_period_key TEXT;
  v_legacy_locked BOOLEAN;
BEGIN
  IF p_company_id IS NULL OR p_posting_date IS NULL THEN
    RETURN;
  END IF;

  SELECT period_code, status
  INTO v_period
  FROM public.accounting_periods
  WHERE company_id = p_company_id
    AND p_posting_date BETWEEN start_date AND end_date
    AND status IN ('Locked', 'Closed')
  ORDER BY end_date DESC
  LIMIT 1;

  IF v_period.period_code IS NOT NULL THEN
    RAISE EXCEPTION 'Periode Akuntansi % berstatus % — posting/ubah transaksi pada tanggal % ditolak.',
      v_period.period_code, v_period.status, p_posting_date;
  END IF;

  v_period_key := to_char(p_posting_date, 'YYYY-MM');
  SELECT COALESCE(locked, FALSE)
  INTO v_legacy_locked
  FROM public.accounting_period_locks
  WHERE company_id = p_company_id
    AND period_key = v_period_key
  LIMIT 1;

  IF COALESCE(v_legacy_locked, FALSE) THEN
    RAISE EXCEPTION 'Periode Akuntansi % berstatus Locked — transaksi pada tanggal % ditolak.',
      v_period_key, p_posting_date;
  END IF;
END;
$$;

-- Trigger Function utama pemblokir transaksi keuangan pada periode Locked / Closed
CREATE OR REPLACE FUNCTION public.fn_enforce_open_posting_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_posting_date DATE;
  v_raw_date TEXT;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF TG_OP = 'DELETE' THEN
      v_company_id := OLD.company_id;
      v_posting_date := COALESCE(
        OLD.posting_date,
        CASE WHEN OLD.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(OLD.entry_date, 10)::DATE ELSE NULL END,
        OLD.created_at::DATE,
        CURRENT_DATE
      );
      PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
      RETURN OLD;
    END IF;

    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(
      NEW.posting_date,
      CASE WHEN NEW.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(NEW.entry_date, 10)::DATE ELSE NULL END,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    NEW.posting_date := v_posting_date;
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'journal_entry_lines' THEN
    IF TG_OP = 'DELETE' THEN
      SELECT je.company_id, COALESCE(je.posting_date, CASE WHEN je.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(je.entry_date, 10)::DATE ELSE je.created_at::DATE END)
      INTO v_company_id, v_posting_date
      FROM public.journal_entries je
      WHERE je.id = OLD.journal_entry_id;
      PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
      RETURN OLD;
    END IF;

    SELECT je.company_id, COALESCE(je.posting_date, CASE WHEN je.entry_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(je.entry_date, 10)::DATE ELSE je.created_at::DATE END)
    INTO v_company_id, v_posting_date
    FROM public.journal_entries je
    WHERE je.id = NEW.journal_entry_id;
    PERFORM public.fn_assert_open_posting_period(COALESCE(v_company_id, NEW.company_id), v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'goods_receipts' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.receipt_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'delivery_orders' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.delivery_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME IN ('ap_invoices', 'ar_invoices') THEN
    v_company_id := NEW.company_id;
    -- Izinkan pelunasan / penyesuaian paid_amount pada periode pembayaran yg terbuka jika issue_date & total_amount tetap
    IF TG_OP = 'UPDATE'
       AND OLD.status IN ('Open', 'Partially Paid', 'Paid')
       AND NEW.issue_date = OLD.issue_date
       AND NEW.total_amount = OLD.total_amount
    THEN
      RETURN NEW;
    END IF;
    v_raw_date := NULLIF(NEW.issue_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'document_returns' THEN
    v_company_id := NEW.company_id;
    v_raw_date := NULLIF(NEW.return_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.posted_at::DATE,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'invoices' THEN
    v_company_id := NEW.company_id;
    IF TG_OP = 'UPDATE'
       AND NEW.issue_date = OLD.issue_date
       AND NEW.total_amount = OLD.total_amount
       AND (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.balance_due IS DISTINCT FROM OLD.balance_due)
    THEN
      RETURN NEW;
    END IF;
    v_raw_date := NULLIF(NEW.issue_date, '');
    v_posting_date := COALESCE(
      CASE WHEN v_raw_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_raw_date, 10)::DATE ELSE NULL END,
      NEW.created_at::DATE,
      CURRENT_DATE
    );
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'invoice_payments' THEN
    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(NEW.paid_at::DATE, CURRENT_DATE);
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;

  ELSIF TG_TABLE_NAME = 'stock_movements' THEN
    v_company_id := NEW.company_id;
    v_posting_date := COALESCE(NEW.created_at::DATE, CURRENT_DATE);
    PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);
    RETURN NEW;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Pasang trigger penguncian periode pada seluruh tabel transaksi keuangan & gudang
DROP TRIGGER IF EXISTS trg_period_lock_journal_entries ON public.journal_entries;
CREATE TRIGGER trg_period_lock_journal_entries
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_journal_entry_lines ON public.journal_entry_lines;
CREATE TRIGGER trg_period_lock_journal_entry_lines
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_entry_lines
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_goods_receipts ON public.goods_receipts;
CREATE TRIGGER trg_period_lock_goods_receipts
  BEFORE INSERT OR UPDATE ON public.goods_receipts
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_delivery_orders ON public.delivery_orders;
CREATE TRIGGER trg_period_lock_delivery_orders
  BEFORE INSERT OR UPDATE ON public.delivery_orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_ap_invoices ON public.ap_invoices;
CREATE TRIGGER trg_period_lock_ap_invoices
  BEFORE INSERT OR UPDATE ON public.ap_invoices
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_ar_invoices ON public.ar_invoices;
CREATE TRIGGER trg_period_lock_ar_invoices
  BEFORE INSERT OR UPDATE ON public.ar_invoices
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_document_returns ON public.document_returns;
CREATE TRIGGER trg_period_lock_document_returns
  BEFORE INSERT OR UPDATE ON public.document_returns
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_invoices ON public.invoices;
CREATE TRIGGER trg_period_lock_invoices
  BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_invoice_payments ON public.invoice_payments;
CREATE TRIGGER trg_period_lock_invoice_payments
  BEFORE INSERT OR UPDATE ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

DROP TRIGGER IF EXISTS trg_period_lock_stock_movements ON public.stock_movements;
CREATE TRIGGER trg_period_lock_stock_movements
  BEFORE INSERT OR UPDATE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_open_posting_period();

-- Trigger sinkronisasi otomatis dari journal_entries.lines -> journal_entry_lines
-- agar jurnal manual maupun legacy rpc_post_journal_atomic tetap masuk ke journal_entry_lines
CREATE OR REPLACE FUNCTION public.fn_sync_journal_entry_lines()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_elem RECORD;
  v_acc_id UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.lines IS NOT DISTINCT FROM OLD.lines THEN
    RETURN NEW;
  END IF;

  DELETE FROM public.journal_entry_lines WHERE journal_entry_id = NEW.id;

  FOR v_elem IN
    SELECT elem.line, elem.ordinality::INTEGER AS line_no
    FROM jsonb_array_elements(COALESCE(NEW.lines, '[]'::jsonb)) WITH ORDINALITY AS elem(line, ordinality)
  LOOP
    IF GREATEST(0, COALESCE((v_elem.line->>'debitIdr')::NUMERIC, 0)) > 0
       OR GREATEST(0, COALESCE((v_elem.line->>'creditIdr')::NUMERIC, 0)) > 0
    THEN
      v_acc_id := NULL;
      IF NULLIF(v_elem.line->>'accountId', '') IS NOT NULL
         AND (v_elem.line->>'accountId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN
        SELECT id INTO v_acc_id
        FROM public.chart_of_accounts
        WHERE id = (v_elem.line->>'accountId')::UUID
          AND company_id = NEW.company_id
        LIMIT 1;
      END IF;

      INSERT INTO public.journal_entry_lines (
        company_id,
        journal_entry_id,
        line_number,
        account_id,
        account_code,
        account_name,
        debit_idr,
        credit_idr,
        currency,
        exchange_rate,
        foreign_amount,
        memo,
        created_at
      ) VALUES (
        NEW.company_id,
        NEW.id,
        v_elem.line_no,
        v_acc_id,
        COALESCE(NULLIF(v_elem.line->>'accountCode', ''), '-'),
        COALESCE(NULLIF(v_elem.line->>'accountName', ''), '-'),
        ROUND(GREATEST(0, COALESCE((v_elem.line->>'debitIdr')::NUMERIC, 0)), 2),
        ROUND(GREATEST(0, COALESCE((v_elem.line->>'creditIdr')::NUMERIC, 0)), 2),
        COALESCE(NULLIF(v_elem.line->>'currency', ''), 'IDR'),
        GREATEST(0.0001, COALESCE((v_elem.line->>'exchangeRate')::NUMERIC, 1)),
        COALESCE((v_elem.line->>'foreignAmount')::NUMERIC, 0),
        COALESCE(v_elem.line->>'memo', ''),
        COALESCE(NEW.created_at, NOW())
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_journal_entry_lines ON public.journal_entries;
CREATE TRIGGER trg_sync_journal_entry_lines
  AFTER INSERT OR UPDATE OF lines ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_journal_entry_lines();

-- ----------------------------------------------------------------------------
-- 6. HELPER PENENTUAN AKUN GL & PEMBENTUKAN JURNAL OTOMATIS SEIMBANG
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_pick_coa_account(
  p_company_id UUID,
  p_preferred_id UUID,
  p_fallback_codes TEXT[],
  p_default_name TEXT,
  p_default_category TEXT,
  p_default_normal_balance TEXT
)
RETURNS TABLE(account_id UUID, account_code TEXT, account_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc RECORD;
BEGIN
  IF p_preferred_id IS NOT NULL THEN
    SELECT id, code, name INTO v_acc
    FROM public.chart_of_accounts
    WHERE id = p_preferred_id AND company_id = p_company_id
    LIMIT 1;
    IF v_acc.id IS NOT NULL THEN
      account_id := v_acc.id;
      account_code := v_acc.code;
      account_name := v_acc.name;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  SELECT id, code, name INTO v_acc
  FROM public.chart_of_accounts
  WHERE company_id = p_company_id
    AND code = ANY(p_fallback_codes)
  ORDER BY array_position(p_fallback_codes, code) ASC NULLS LAST
  LIMIT 1;

  IF v_acc.id IS NOT NULL THEN
    account_id := v_acc.id;
    account_code := v_acc.code;
    account_name := v_acc.name;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Buat akun standar jika perusahaan baru belum memilikinya
  INSERT INTO public.chart_of_accounts (
    company_id, code, name, category, normal_balance, opening_balance_idr, description, active
  ) VALUES (
    p_company_id, p_fallback_codes[1], p_default_name, p_default_category, p_default_normal_balance, 0,
    'Auto-created by SAP B1 GL Account Determination', TRUE
  )
  RETURNING id, code, name INTO v_acc;

  account_id := v_acc.id;
  account_code := v_acc.code;
  account_name := v_acc.name;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_create_auto_journal_entry(
  p_company_id UUID,
  p_posting_date DATE,
  p_journal_type TEXT,
  p_source_module TEXT,
  p_reference_type TEXT,
  p_reference_id UUID,
  p_reference_number TEXT,
  p_description TEXT,
  p_lines JSONB,
  p_actor_id UUID DEFAULT NULL,
  p_actor_name TEXT DEFAULT 'System Auto-Journal'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_lines JSONB := '[]'::jsonb;
  v_elem JSONB;
  v_debit NUMERIC(18,2);
  v_credit NUMERIC(18,2);
  v_total_debit NUMERIC(18,2) := 0;
  v_total_credit NUMERIC(18,2) := 0;
  v_year TEXT;
  v_next_seq INTEGER;
  v_entry_number TEXT;
  v_journal_id UUID;
BEGIN
  PERFORM public.fn_assert_open_posting_period(p_company_id, COALESCE(p_posting_date, CURRENT_DATE));

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'Jurnal otomatis (%) wajib memiliki minimal 2 baris Debit & Kredit', p_reference_number;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := ROUND(GREATEST(0, COALESCE((v_elem->>'debitIdr')::NUMERIC, 0)), 2);
    v_credit := ROUND(GREATEST(0, COALESCE((v_elem->>'creditIdr')::NUMERIC, 0)), 2);
    IF v_debit > 0 OR v_credit > 0 THEN
      v_total_debit := v_total_debit + v_debit;
      v_total_credit := v_total_credit + v_credit;
      v_clean_lines := v_clean_lines || jsonb_build_array(
        jsonb_build_object(
          'accountId', COALESCE(v_elem->>'accountId', ''),
          'accountCode', COALESCE(v_elem->>'accountCode', '-'),
          'accountName', COALESCE(v_elem->>'accountName', '-'),
          'debitIdr', v_debit,
          'creditIdr', v_credit,
          'currency', COALESCE(NULLIF(v_elem->>'currency', ''), 'IDR'),
          'exchangeRate', GREATEST(0.0001, COALESCE((v_elem->>'exchangeRate')::NUMERIC, 1)),
          'foreignAmount', COALESCE((v_elem->>'foreignAmount')::NUMERIC, 0),
          'memo', COALESCE(v_elem->>'memo', '')
        )
      );
    END IF;
  END LOOP;

  IF jsonb_array_length(v_clean_lines) < 2 OR v_total_debit <= 0 THEN
    RAISE EXCEPTION 'Jurnal otomatis (%) harus bernilai > 0', p_reference_number;
  END IF;

  IF ABS(v_total_debit - v_total_credit) > 0.05 THEN
    RAISE EXCEPTION 'Jurnal otomatis (%) tidak seimbang: Debit (%) vs Kredit (%)',
      p_reference_number, v_total_debit, v_total_credit;
  END IF;

  v_year := to_char(COALESCE(p_posting_date, CURRENT_DATE), 'YYYY');
  SELECT COALESCE(MAX(
    CASE
      WHEN entry_number ~ ('^JRN-' || v_year || '-\d+$')
      THEN substring(entry_number FROM '\d+$')::INTEGER
      ELSE 0
    END
  ), 0) + 1
  INTO v_next_seq
  FROM public.journal_entries
  WHERE company_id = p_company_id;

  v_entry_number := 'JRN-' || v_year || '-' || lpad(v_next_seq::TEXT, 4, '0');
  v_journal_id := gen_random_uuid();

  INSERT INTO public.journal_entries (
    id,
    company_id,
    entry_number,
    entry_date,
    posting_date,
    journal_type,
    reference_type,
    reference_id,
    reference_number,
    description,
    lines,
    total_debit_idr,
    total_credit_idr,
    status,
    is_auto_generated,
    source_module,
    created_by,
    created_by_name,
    created_at,
    updated_at
  ) VALUES (
    v_journal_id,
    p_company_id,
    v_entry_number,
    to_char(COALESCE(p_posting_date, CURRENT_DATE), 'YYYY-MM-DD'),
    COALESCE(p_posting_date, CURRENT_DATE),
    p_journal_type,
    p_reference_type,
    p_reference_id,
    COALESCE(p_reference_number, ''),
    p_description,
    v_clean_lines,
    v_total_debit,
    v_total_credit,
    'Posted',
    TRUE,
    COALESCE(p_source_module, ''),
    p_actor_id,
    COALESCE(NULLIF(p_actor_name, ''), 'SAP Auto-Posting'),
    NOW(),
    NOW()
  );

  RETURN v_journal_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. UPDATE ATOMIC RPC: rpc_post_goods_receipt (STOK + JURNAL Dr Persediaan / Cr GRNI)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_goods_receipt(
  p_grpo_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_grpo RECORD;
  v_po RECORD;
  v_item RECORD;
  v_prod RECORD;
  v_po_items JSONB;
  v_po_elem JSONB;
  v_idx INTEGER;
  v_match_idx INTEGER;
  v_item_count INTEGER := 0;
  v_po_ordered_qty NUMERIC(18,2);
  v_po_fulfilled_qty NUMERIC(18,2);
  v_sum_posted_qty NUMERIC(18,2);
  v_already_received NUMERIC(18,2);
  v_has_prior_grpo BOOLEAN;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_all_fulfilled BOOLEAN := TRUE;
  v_any_fulfilled BOOLEAN := FALSE;
  v_next_po_status TEXT;
  v_wh_name TEXT := '';
  v_mov_count INTEGER := 0;
  v_fx_rate NUMERIC(18,4);
  v_inventory_value_idr NUMERIC(18,2) := 0;
  v_line_idr NUMERIC(18,2);
  v_posting_date DATE;
  v_gl_det RECORD;
  v_inv_acc RECORD;
  v_grni_acc RECORD;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting Goods Receipt (GRPO)', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_grpo
  FROM public.goods_receipts
  WHERE id = p_grpo_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_grpo.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen GRPO tidak ditemukan pada tenant ini';
  END IF;
  IF v_grpo.is_posted OR v_grpo.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'GRPO % sudah diposting atau dibatalkan (status: %)', v_grpo.grpo_number, v_grpo.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_grpo.receipt_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_grpo.receipt_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = v_grpo.purchase_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_po.id IS NULL THEN
    RAISE EXCEPTION 'Purchase Order referensi tidak ditemukan';
  END IF;
  IF v_po.status IN ('Draft', 'Submitted', 'Cancelled', 'Closed') THEN
    RAISE EXCEPTION 'Purchase Order % berstatus % dan tidak dapat menerima barang', v_po.po_number, v_po.status;
  END IF;

  IF v_grpo.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_grpo.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_grpo.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  v_fx_rate := CASE WHEN COALESCE(v_grpo.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_grpo.exchange_rate, v_po.exchange_rate, 16250)) END;
  v_po_items := COALESCE(v_po.items, '[]'::jsonb);

  SELECT EXISTS (
    SELECT 1
    FROM public.goods_receipts gr
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND gr.id <> v_grpo.id
  ) INTO v_has_prior_grpo;

  FOR v_item IN
    SELECT *
    FROM public.goods_receipt_items
    WHERE goods_receipt_id = v_grpo.id AND company_id = v_company_id
    ORDER BY po_item_index ASC, id ASC
    FOR UPDATE
  LOOP
    v_item_count := v_item_count + 1;

    IF v_item.received_qty IS NULL OR v_item.received_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas terima pada item % harus lebih dari 0', v_item.product_name;
    END IF;

    v_match_idx := NULL;
    IF v_item.po_item_index >= 0 AND v_item.po_item_index < jsonb_array_length(v_po_items) THEN
      v_po_elem := v_po_items -> v_item.po_item_index;
      IF v_item.product_id IS NULL OR NULLIF(v_po_elem->>'productId', '')::UUID = v_item.product_id THEN
        v_match_idx := v_item.po_item_index;
      END IF;
    END IF;

    IF v_match_idx IS NULL AND v_item.product_id IS NOT NULL THEN
      FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_po_items) - 1) LOOP
        v_po_elem := v_po_items -> v_idx;
        IF NULLIF(v_po_elem->>'productId', '')::UUID = v_item.product_id THEN
          v_match_idx := v_idx;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_match_idx IS NULL THEN
      RAISE EXCEPTION 'Item % tidak ditemukan pada Purchase Order %', v_item.product_name, v_po.po_number;
    END IF;

    v_po_elem := v_po_items -> v_match_idx;
    v_po_ordered_qty := COALESCE((v_po_elem->>'qty')::NUMERIC, 0);
    v_po_fulfilled_qty := COALESCE((v_po_elem->>'fulfilledQty')::NUMERIC, 0);

    SELECT COALESCE(SUM(GREATEST(0, gri.received_qty - gri.returned_qty)), 0)
    INTO v_sum_posted_qty
    FROM public.goods_receipt_items gri
    JOIN public.goods_receipts gr ON gr.id = gri.goods_receipt_id
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND gr.id <> v_grpo.id
      AND (
        gri.po_item_index = v_match_idx
        OR (v_item.product_id IS NOT NULL AND gri.product_id = v_item.product_id)
      );

    IF v_has_prior_grpo THEN
      v_already_received := GREATEST(v_sum_posted_qty, v_po_fulfilled_qty);
    ELSE
      v_already_received := v_po_fulfilled_qty;
    END IF;

    IF v_already_received + v_item.received_qty > v_po_ordered_qty + 0.0001 THEN
      RAISE EXCEPTION 'Over-receipt ditolak untuk %: sisa open PO hanya %, mencoba terima %',
        v_item.product_name,
        ROUND((v_po_ordered_qty - v_already_received)::NUMERIC, 2),
        v_item.received_qty;
    END IF;

    IF NOT COALESCE(v_item.is_service, FALSE) THEN
      v_line_idr := ROUND((v_item.received_qty * COALESCE(v_item.unit_price, 0) * v_fx_rate)::NUMERIC, 2);
      v_inventory_value_idr := v_inventory_value_idr + v_line_idr;
    END IF;

    IF NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
      IF v_grpo.warehouse_id IS NULL THEN
        RAISE EXCEPTION 'Gudang tujuan wajib diisi untuk penerimaan barang fisik (%)', v_item.product_name;
      END IF;

      SELECT * INTO v_prod
      FROM public.products
      WHERE id = v_item.product_id AND company_id = v_company_id
      FOR UPDATE;

      IF v_prod.id IS NULL THEN
        RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
      END IF;

      IF NOT COALESCE(v_prod.is_service, FALSE) THEN
        v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_grpo.warehouse_id::text)::NUMERIC, 0);
        v_after_qty := ROUND((v_before_qty + v_item.received_qty)::NUMERIC, 2);

        UPDATE public.products
        SET
          warehouse_stocks = jsonb_set(
            COALESCE(warehouse_stocks, '{}'::jsonb),
            ARRAY[v_grpo.warehouse_id::text],
            to_jsonb(v_after_qty),
            TRUE
          ),
          updated_at = NOW()
        WHERE id = v_prod.id AND company_id = v_company_id;

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
          company_id, movement_number, type, reference_type, reference_id, reference_number,
          product_id, product_sku, product_name, warehouse_id, warehouse_name,
          quantity_delta, before_qty, after_qty, unit_cost, notes, created_by, created_by_name
        ) VALUES (
          v_company_id,
          'MOV-GR-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_RECEIPT', 'GOODS_RECEIPT', v_grpo.id, v_grpo.grpo_number,
          v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku), COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_grpo.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_grpo.warehouse_name, ''),
          v_item.received_qty, v_before_qty, v_after_qty,
          ROUND((COALESCE(v_item.unit_price, 0) * v_fx_rate)::NUMERIC, 2),
          'Posting GRPO ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ')',
          v_actor_id, COALESCE(v_actor_name, '')
        );
      END IF;
    END IF;

    v_po_elem := jsonb_set(
      v_po_elem,
      '{fulfilledQty}',
      to_jsonb(ROUND((v_already_received + v_item.received_qty)::NUMERIC, 2)),
      TRUE
    );
    v_po_items := jsonb_set(v_po_items, ARRAY[v_match_idx::text], v_po_elem, FALSE);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'GRPO % tidak memiliki baris item untuk diposting', v_grpo.grpo_number;
  END IF;

  FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_po_items) - 1) LOOP
    v_po_elem := v_po_items -> v_idx;
    v_po_ordered_qty := COALESCE((v_po_elem->>'qty')::NUMERIC, 0);
    v_po_fulfilled_qty := COALESCE((v_po_elem->>'fulfilledQty')::NUMERIC, 0);
    IF v_po_fulfilled_qty > 0 THEN
      v_any_fulfilled := TRUE;
    END IF;
    IF v_po_fulfilled_qty + 0.0001 < v_po_ordered_qty THEN
      v_all_fulfilled := FALSE;
    END IF;
  END LOOP;

  IF v_all_fulfilled AND v_any_fulfilled THEN
    v_next_po_status := 'Fully Received';
  ELSIF v_any_fulfilled THEN
    v_next_po_status := 'Partially Received';
  ELSE
    v_next_po_status := v_po.status;
  END IF;

  UPDATE public.purchase_orders
  SET items = v_po_items, status = v_next_po_status, updated_at = NOW()
  WHERE id = v_po.id AND company_id = v_company_id;

  UPDATE public.goods_receipts
  SET is_posted = TRUE, status = 'Open', posted_at = NOW(), posted_by = v_actor_id, updated_at = NOW()
  WHERE id = v_grpo.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr Persediaan / Cr GRNI
  IF v_inventory_value_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit'
    );
    SELECT * INTO v_grni_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.grni_account_id, ARRAY['2102', '2101'], 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit'
    );

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Pembelian (AP)',
      'GRPO',
      'GOODS_RECEIPT',
      v_grpo.id,
      v_grpo.grpo_number,
      'Penerimaan Barang GRPO ' || v_grpo.grpo_number || ' (PO ' || v_po.po_number || ' - ' || COALESCE(v_grpo.supplier_name, '') || ')',
      jsonb_build_array(
        jsonb_build_object(
          'accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name,
          'debitIdr', v_inventory_value_idr, 'creditIdr', 0,
          'currency', COALESCE(v_grpo.currency, 'IDR'), 'exchangeRate', v_fx_rate,
          'memo', 'Masuk Persediaan GRPO ' || v_grpo.grpo_number
        ),
        jsonb_build_object(
          'accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name,
          'debitIdr', 0, 'creditIdr', v_inventory_value_idr,
          'currency', COALESCE(v_grpo.currency, 'IDR'), 'exchangeRate', v_fx_rate,
          'memo', 'Akrual GRNI menunggu A/P Invoice (' || v_po.po_number || ')'
        )
      ),
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'goods_receipt_id', v_grpo.id,
    'grpo_number', v_grpo.grpo_number,
    'grpo_status', 'Open',
    'purchase_order_id', v_po.id,
    'po_status', v_next_po_status,
    'items_posted', v_item_count,
    'stock_movements_created', v_mov_count,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. UPDATE ATOMIC RPC: rpc_post_delivery_order (STOK + JURNAL Dr COGS / Cr Persediaan)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_delivery_order(
  p_do_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_do RECORD;
  v_so RECORD;
  v_item RECORD;
  v_prod RECORD;
  v_so_items JSONB;
  v_so_elem JSONB;
  v_idx INTEGER;
  v_match_idx INTEGER;
  v_item_count INTEGER := 0;
  v_so_ordered_qty NUMERIC(18,2);
  v_so_fulfilled_qty NUMERIC(18,2);
  v_sum_posted_qty NUMERIC(18,2);
  v_already_delivered NUMERIC(18,2);
  v_has_prior_do BOOLEAN;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_all_fulfilled BOOLEAN := TRUE;
  v_any_fulfilled BOOLEAN := FALSE;
  v_next_so_status TEXT;
  v_wh_name TEXT := '';
  v_mov_count INTEGER := 0;
  v_unit_cost_idr NUMERIC(18,2);
  v_cogs_total_idr NUMERIC(18,2) := 0;
  v_posting_date DATE;
  v_gl_det RECORD;
  v_cogs_acc RECORD;
  v_inv_acc RECORD;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting Delivery Order (DO)', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles
  WHERE id = v_actor_id
  LIMIT 1;

  SELECT * INTO v_do
  FROM public.delivery_orders
  WHERE id = p_do_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_do.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen Delivery Order tidak ditemukan pada tenant ini';
  END IF;
  IF v_do.is_posted OR v_do.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'DO % sudah diposting atau dibatalkan (status: %)', v_do.do_number, v_do.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_do.delivery_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_do.delivery_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = v_do.sales_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_so.id IS NULL THEN
    RAISE EXCEPTION 'Sales Order referensi tidak ditemukan';
  END IF;
  IF v_so.status IN ('Draft', 'Cancelled', 'Closed', 'Invoiced') THEN
    RAISE EXCEPTION 'Sales Order % berstatus % dan tidak dapat dikirim', v_so.so_number, v_so.status;
  END IF;

  IF v_do.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_do.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_do.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  v_so_items := COALESCE(v_so.items, '[]'::jsonb);

  SELECT EXISTS (
    SELECT 1
    FROM public.delivery_orders d
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND d.id <> v_do.id
  ) INTO v_has_prior_do;

  FOR v_item IN
    SELECT *
    FROM public.delivery_order_items
    WHERE delivery_order_id = v_do.id AND company_id = v_company_id
    ORDER BY so_item_index ASC, id ASC
    FOR UPDATE
  LOOP
    v_item_count := v_item_count + 1;

    IF v_item.delivered_qty IS NULL OR v_item.delivered_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas kirim pada item % harus lebih dari 0', v_item.product_name;
    END IF;

    v_match_idx := NULL;
    IF v_item.so_item_index >= 0 AND v_item.so_item_index < jsonb_array_length(v_so_items) THEN
      v_so_elem := v_so_items -> v_item.so_item_index;
      IF v_item.product_id IS NULL OR NULLIF(v_so_elem->>'productId', '')::UUID = v_item.product_id THEN
        v_match_idx := v_item.so_item_index;
      END IF;
    END IF;

    IF v_match_idx IS NULL AND v_item.product_id IS NOT NULL THEN
      FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_so_items) - 1) LOOP
        v_so_elem := v_so_items -> v_idx;
        IF NULLIF(v_so_elem->>'productId', '')::UUID = v_item.product_id THEN
          v_match_idx := v_idx;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_match_idx IS NULL THEN
      RAISE EXCEPTION 'Item % tidak ditemukan pada Sales Order %', v_item.product_name, v_so.so_number;
    END IF;

    v_so_elem := v_so_items -> v_match_idx;
    v_so_ordered_qty := COALESCE((v_so_elem->>'qty')::NUMERIC, 0);
    v_so_fulfilled_qty := COALESCE((v_so_elem->>'fulfilledQty')::NUMERIC, 0);

    SELECT COALESCE(SUM(GREATEST(0, doi.delivered_qty - doi.returned_qty)), 0)
    INTO v_sum_posted_qty
    FROM public.delivery_order_items doi
    JOIN public.delivery_orders d ON d.id = doi.delivery_order_id
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND d.id <> v_do.id
      AND (
        doi.so_item_index = v_match_idx
        OR (v_item.product_id IS NOT NULL AND doi.product_id = v_item.product_id)
      );

    IF v_has_prior_do THEN
      v_already_delivered := GREATEST(v_sum_posted_qty, v_so_fulfilled_qty);
    ELSE
      v_already_delivered := v_so_fulfilled_qty;
    END IF;

    IF v_already_delivered + v_item.delivered_qty > v_so_ordered_qty + 0.0001 THEN
      RAISE EXCEPTION 'Over-delivery ditolak untuk %: sisa open SO hanya %, mencoba kirim %',
        v_item.product_name,
        ROUND((v_so_ordered_qty - v_already_delivered)::NUMERIC, 2),
        v_item.delivered_qty;
    END IF;

    IF NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
      IF v_do.warehouse_id IS NULL THEN
        RAISE EXCEPTION 'Gudang asal wajib diisi untuk pengiriman barang fisik (%)', v_item.product_name;
      END IF;

      SELECT * INTO v_prod
      FROM public.products
      WHERE id = v_item.product_id AND company_id = v_company_id
      FOR UPDATE;

      IF v_prod.id IS NULL THEN
        RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
      END IF;

      IF NOT COALESCE(v_prod.is_service, FALSE) THEN
        v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_do.warehouse_id::text)::NUMERIC, 0);
        IF v_before_qty + 0.0001 < v_item.delivered_qty THEN
          RAISE EXCEPTION 'Stok gudang % tidak mencukupi untuk % (tersedia: %, diminta: %)',
            COALESCE(NULLIF(v_wh_name, ''), v_do.warehouse_id::text),
            v_item.product_name, v_before_qty, v_item.delivered_qty;
        END IF;

        v_after_qty := ROUND(GREATEST(0, v_before_qty - v_item.delivered_qty)::NUMERIC, 2);
        v_unit_cost_idr := ROUND(COALESCE(NULLIF(v_prod.buy_price, 0), v_item.unit_price, 0)::NUMERIC, 2);
        v_cogs_total_idr := v_cogs_total_idr + ROUND((v_item.delivered_qty * v_unit_cost_idr)::NUMERIC, 2);

        UPDATE public.products
        SET
          warehouse_stocks = jsonb_set(
            COALESCE(warehouse_stocks, '{}'::jsonb),
            ARRAY[v_do.warehouse_id::text],
            to_jsonb(v_after_qty),
            TRUE
          ),
          updated_at = NOW()
        WHERE id = v_prod.id AND company_id = v_company_id;

        v_mov_count := v_mov_count + 1;
        INSERT INTO public.stock_movements (
          company_id, movement_number, type, reference_type, reference_id, reference_number,
          product_id, product_sku, product_name, warehouse_id, warehouse_name,
          quantity_delta, before_qty, after_qty, unit_cost, notes, created_by, created_by_name
        ) VALUES (
          v_company_id,
          'MOV-DO-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
          'GOODS_ISSUE', 'DELIVERY_ORDER', v_do.id, v_do.do_number,
          v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku), COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
          v_do.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_do.warehouse_name, ''),
          -v_item.delivered_qty, v_before_qty, v_after_qty, v_unit_cost_idr,
          'Posting DO ' || v_do.do_number || ' (SO ' || v_so.so_number || ')',
          v_actor_id, COALESCE(v_actor_name, '')
        );
      END IF;
    END IF;

    v_so_elem := jsonb_set(
      v_so_elem,
      '{fulfilledQty}',
      to_jsonb(ROUND((v_already_delivered + v_item.delivered_qty)::NUMERIC, 2)),
      TRUE
    );
    v_so_items := jsonb_set(v_so_items, ARRAY[v_match_idx::text], v_so_elem, FALSE);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Delivery Order % tidak memiliki baris item untuk diposting', v_do.do_number;
  END IF;

  FOR v_idx IN 0 .. GREATEST(0, jsonb_array_length(v_so_items) - 1) LOOP
    v_so_elem := v_so_items -> v_idx;
    v_so_ordered_qty := COALESCE((v_so_elem->>'qty')::NUMERIC, 0);
    v_so_fulfilled_qty := COALESCE((v_so_elem->>'fulfilledQty')::NUMERIC, 0);
    IF v_so_fulfilled_qty > 0 THEN
      v_any_fulfilled := TRUE;
    END IF;
    IF v_so_fulfilled_qty + 0.0001 < v_so_ordered_qty THEN
      v_all_fulfilled := FALSE;
    END IF;
  END LOOP;

  IF v_all_fulfilled AND v_any_fulfilled THEN
    v_next_so_status := 'Fully Delivered';
  ELSIF v_any_fulfilled THEN
    v_next_so_status := 'Partially Delivered';
  ELSE
    v_next_so_status := v_so.status;
  END IF;

  UPDATE public.sales_orders
  SET items = v_so_items, status = v_next_so_status, updated_at = NOW()
  WHERE id = v_so.id AND company_id = v_company_id;

  UPDATE public.delivery_orders
  SET is_posted = TRUE, status = 'Open', posted_at = NOW(), posted_by = v_actor_id, updated_at = NOW()
  WHERE id = v_do.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr COGS (HPP) / Cr Persediaan Barang Dagang
  IF v_cogs_total_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_cogs_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.cogs_account_id, ARRAY['5101'], 'Harga Pokok Penjualan (HPP)', 'Beban', 'Debit'
    );
    SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit'
    );

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Penjualan (AR)',
      'DO',
      'DELIVERY_ORDER',
      v_do.id,
      v_do.do_number,
      'Pengakuan HPP Pengiriman DO ' || v_do.do_number || ' (SO ' || v_so.so_number || ' - ' || COALESCE(v_do.customer_name, '') || ')',
      jsonb_build_array(
        jsonb_build_object(
          'accountId', v_cogs_acc.account_id, 'accountCode', v_cogs_acc.account_code, 'accountName', v_cogs_acc.account_name,
          'debitIdr', v_cogs_total_idr, 'creditIdr', 0,
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'HPP Pengiriman ' || v_do.do_number
        ),
        jsonb_build_object(
          'accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name,
          'debitIdr', 0, 'creditIdr', v_cogs_total_idr,
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'Pengurangan Persediaan DO ' || v_do.do_number
        )
      ),
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'delivery_order_id', v_do.id,
    'do_number', v_do.do_number,
    'do_status', 'Open',
    'sales_order_id', v_so.id,
    'so_status', v_next_so_status,
    'items_posted', v_item_count,
    'stock_movements_created', v_mov_count,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. UPDATE ATOMIC RPC: rpc_post_ap_invoice (3-WAY MATCH + CLEARING GRNI + FX)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_ap_invoice(
  p_ap_invoice_id UUID,
  p_price_tolerance_pct NUMERIC DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_inv RECORD;
  v_po RECORD;
  v_gr_item RECORD;
  v_gr RECORD;
  v_line JSONB;
  v_gr_item_id UUID;
  v_line_qty NUMERIC(18,2);
  v_line_price NUMERIC(18,2);
  v_remaining_qty NUMERIC(18,2);
  v_allowed_diff NUMERIC(18,2);
  v_calc_subtotal NUMERIC(18,2) := 0;
  v_touched_gr_ids UUID[] := ARRAY[]::UUID[];
  v_gr_id UUID;
  v_has_open_gr_items BOOLEAN;
  v_po_fully_invoiced BOOLEAN;
  v_match_status TEXT;
  v_balance_due NUMERIC(18,2);
  v_next_inv_status TEXT;
  v_posting_date DATE;
  v_inv_fx NUMERIC(18,4);
  v_gr_fx NUMERIC(18,4);
  v_grni_clear_idr NUMERIC(18,2) := 0;
  v_service_exp_idr NUMERIC(18,2) := 0;
  v_ppn_idr NUMERIC(18,2) := 0;
  v_ap_total_idr NUMERIC(18,2) := 0;
  v_fx_diff_idr NUMERIC(18,2) := 0;
  v_gl_det RECORD;
  v_grni_acc RECORD;
  v_ap_acc RECORD;
  v_ppn_acc RECORD;
  v_exp_acc RECORD;
  v_fx_gain_acc RECORD;
  v_fx_loss_acc RECORD;
  v_jrn_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting A/P Invoice', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  SELECT * INTO v_inv
  FROM public.ap_invoices
  WHERE id = p_ap_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'A/P Invoice tidak ditemukan pada tenant ini';
  END IF;
  IF v_inv.status <> 'Draft' THEN
    RAISE EXCEPTION 'A/P Invoice % sudah berstatus % dan tidak dapat diposting ulang', v_inv.invoice_number, v_inv.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_inv.issue_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_inv.issue_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = v_inv.purchase_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_po.id IS NULL THEN
    RAISE EXCEPTION 'Purchase Order referensi tidak ditemukan';
  END IF;
  IF jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'A/P Invoice % wajib memiliki minimal 1 baris item terhubung ke GRPO', v_inv.invoice_number;
  END IF;

  v_inv_fx := CASE WHEN COALESCE(v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_inv.exchange_rate, 16250)) END;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_gr_item_id := NULLIF(COALESCE(v_line->>'goods_receipt_item_id', v_line->>'goodsReceiptItemId', ''), '')::UUID;
    v_line_qty := COALESCE((v_line->>'qty')::NUMERIC, 0);
    v_line_price := COALESCE((v_line->>'unit_price')::NUMERIC, (v_line->>'unitPrice')::NUMERIC, 0);

    IF v_gr_item_id IS NULL THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Setiap baris A/P Invoice wajib mereferensikan baris Goods Receipt (GRPO)';
    END IF;
    IF v_line_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas tagihan A/P harus lebih dari 0';
    END IF;

    SELECT * INTO v_gr_item
    FROM public.goods_receipt_items
    WHERE id = v_gr_item_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_gr_item.id IS NULL THEN
      RAISE EXCEPTION 'Baris GRPO % tidak ditemukan pada tenant ini', v_gr_item_id;
    END IF;

    SELECT * INTO v_gr
    FROM public.goods_receipts
    WHERE id = v_gr_item.goods_receipt_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_gr.id IS NULL OR NOT v_gr.is_posted OR v_gr.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: GRPO sumber harus sudah diposting sebelum ditagih';
    END IF;
    IF v_gr.purchase_order_id <> v_po.id THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: GRPO % tidak cocok dengan PO %', v_gr.grpo_number, v_po.po_number;
    END IF;

    v_remaining_qty := GREATEST(0, v_gr_item.received_qty - v_gr_item.returned_qty - v_gr_item.invoiced_qty);
    IF v_line_qty > v_remaining_qty + 0.0001 THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Qty invoice (%) melebihi sisa qty diterima yang belum ditagih (%) pada GRPO %',
        v_gr_item.product_name, v_line_qty, v_remaining_qty, v_gr.grpo_number;
    END IF;

    v_allowed_diff := GREATEST(
      0.01,
      ROUND((v_gr_item.unit_price * GREATEST(0, COALESCE(p_price_tolerance_pct, 0)) / 100.0)::NUMERIC, 2)
    );
    IF ABS(v_line_price - v_gr_item.unit_price) > v_allowed_diff THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Harga faktur (%) tidak sesuai dengan harga terkunci PO/GRPO (%)',
        v_gr_item.product_name, v_line_price, v_gr_item.unit_price;
    END IF;

    UPDATE public.goods_receipt_items
    SET invoiced_qty = ROUND((invoiced_qty + v_line_qty)::NUMERIC, 2)
    WHERE id = v_gr_item.id AND company_id = v_company_id;

    v_calc_subtotal := v_calc_subtotal + ROUND((v_line_qty * v_line_price)::NUMERIC, 2);

    v_gr_fx := CASE WHEN COALESCE(v_gr.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_gr.exchange_rate, v_inv_fx)) END;
    IF COALESCE(v_gr_item.is_service, FALSE) THEN
      v_service_exp_idr := v_service_exp_idr + ROUND((v_line_qty * v_line_price * v_inv_fx)::NUMERIC, 2);
    ELSE
      v_grni_clear_idr := v_grni_clear_idr + ROUND((v_line_qty * v_gr_item.unit_price * v_gr_fx)::NUMERIC, 2);
    END IF;

    IF NOT (v_gr.id = ANY(v_touched_gr_ids)) THEN
      v_touched_gr_ids := array_append(v_touched_gr_ids, v_gr.id);
    END IF;
  END LOOP;

  IF ABS(v_calc_subtotal - v_inv.subtotal) > 1.00 THEN
    RAISE EXCEPTION 'Subtotal A/P Invoice (%) tidak sinkron dengan total baris item (%)', v_inv.subtotal, v_calc_subtotal;
  END IF;

  FOREACH v_gr_id IN ARRAY v_touched_gr_ids LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.goods_receipt_items gri
      WHERE gri.goods_receipt_id = v_gr_id
        AND (gri.received_qty - gri.returned_qty - gri.invoiced_qty) > 0.0001
    ) INTO v_has_open_gr_items;

    IF NOT v_has_open_gr_items THEN
      UPDATE public.goods_receipts
      SET status = 'Closed', updated_at = NOW()
      WHERE id = v_gr_id AND company_id = v_company_id;
    END IF;
  END LOOP;

  v_balance_due := GREATEST(
    0,
    ROUND((v_inv.total_amount - v_inv.paid_amount - v_inv.credit_memo_amount + v_inv.debit_memo_amount)::NUMERIC, 2)
  );
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_inv_status := 'Paid';
  ELSIF v_inv.paid_amount > 0 THEN
    v_next_inv_status := 'Partially Paid';
  ELSE
    v_next_inv_status := 'Open';
  END IF;

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.goods_receipt_items gri
    JOIN public.goods_receipts gr ON gr.id = gri.goods_receipt_id
    WHERE gr.company_id = v_company_id
      AND gr.purchase_order_id = v_po.id
      AND gr.is_posted = TRUE
      AND gr.status <> 'Cancelled'
      AND (gri.received_qty - gri.returned_qty - gri.invoiced_qty) > 0.0001
  ) INTO v_po_fully_invoiced;

  IF v_po.status = 'Fully Received' AND v_po_fully_invoiced THEN
    v_match_status := 'MATCHED';
    UPDATE public.purchase_orders
    SET status = 'Closed', updated_at = NOW()
    WHERE id = v_po.id AND company_id = v_company_id;
  ELSE
    v_match_status := 'PARTIAL_GR';
  END IF;

  UPDATE public.ap_invoices
  SET
    status = v_next_inv_status,
    three_way_match_status = v_match_status,
    price_locked = TRUE,
    balance_due = v_balance_due,
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_inv.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr GRNI (+ Dr Biaya Jasa + Dr PPN Masukan +/- Selisih Kurs) / Cr Hutang Usaha (A/P)
  v_ppn_idr := ROUND((COALESCE(v_inv.tax_amount, 0) * v_inv_fx)::NUMERIC, 2);
  v_ap_total_idr := ROUND((COALESCE(v_inv.total_amount, 0) * v_inv_fx)::NUMERIC, 2);

  IF v_ap_total_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_grni_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.grni_account_id, ARRAY['2102', '1301'], 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit'
    );
    SELECT * INTO v_ap_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit'
    );
    SELECT * INTO v_ppn_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.ppn_masukan_account_id, ARRAY['1401'], 'PPN Masukan', 'Aset', 'Debit'
    );

    IF v_grni_clear_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name,
        'debitIdr', v_grni_clear_idr, 'creditIdr', 0,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_inv_fx,
        'memo', 'Clearing GRNI oleh A/P Invoice ' || v_inv.invoice_number
      ));
    END IF;

    IF v_service_exp_idr > 0 THEN
      SELECT * INTO v_exp_acc FROM public.fn_pick_coa_account(
        v_company_id, NULL, ARRAY['6104', '5101'], 'Beban Operasional & Bank', 'Beban', 'Debit'
      );
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_exp_acc.account_id, 'accountCode', v_exp_acc.account_code, 'accountName', v_exp_acc.account_name,
        'debitIdr', v_service_exp_idr, 'creditIdr', 0,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_inv_fx,
        'memo', 'Biaya jasa A/P Invoice ' || v_inv.invoice_number
      ));
    END IF;

    IF v_ppn_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_ppn_acc.account_id, 'accountCode', v_ppn_acc.account_code, 'accountName', v_ppn_acc.account_name,
        'debitIdr', v_ppn_idr, 'creditIdr', 0,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_inv_fx,
        'memo', 'PPN Masukan ' || v_inv.invoice_number
      ));
    END IF;

    v_fx_diff_idr := ROUND((v_ap_total_idr - (v_grni_clear_idr + v_service_exp_idr + v_ppn_idr))::NUMERIC, 2);
    IF ABS(v_fx_diff_idr) > 0.05 THEN
      IF v_fx_diff_idr > 0 THEN
        -- Tagihan IDR lebih tinggi dibanding nilai GRPO IDR -> Rugi selisih kurs (Debit)
        SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(
          v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201', '6104'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit'
        );
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
          'accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name,
          'debitIdr', v_fx_diff_idr, 'creditIdr', 0,
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'Selisih kurs GRPO vs A/P Invoice ' || v_inv.invoice_number
        ));
      ELSE
        -- Tagihan IDR lebih rendah dibanding nilai GRPO IDR -> Laba selisih kurs (Kredit)
        SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(
          v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit'
        );
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
          'accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name,
          'debitIdr', 0, 'creditIdr', ABS(v_fx_diff_idr),
          'currency', 'IDR', 'exchangeRate', 1,
          'memo', 'Laba selisih kurs GRPO vs A/P Invoice ' || v_inv.invoice_number
        ));
      END IF;
    END IF;

    v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
      'accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name,
      'debitIdr', 0, 'creditIdr', v_ap_total_idr,
      'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_inv_fx,
      'memo', 'Hutang Usaha ' || COALESCE(v_inv.supplier_name, '')
    ));

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Pembelian (AP)',
      'AP_INVOICE',
      'INVOICE_AP',
      v_inv.id,
      v_inv.invoice_number,
      'Posting A/P Invoice ' || v_inv.invoice_number || ' (PO ' || v_po.po_number || ' - ' || COALESCE(v_inv.supplier_name, '') || ')',
      v_jrn_lines,
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'ap_invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'status', v_next_inv_status,
    'three_way_match_status', v_match_status,
    'balance_due', v_balance_due,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. UPDATE ATOMIC RPC: rpc_post_ar_invoice (3-WAY MATCH + Dr AR / Cr Revenue & PPN)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_ar_invoice(
  p_ar_invoice_id UUID,
  p_price_tolerance_pct NUMERIC DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_inv RECORD;
  v_so RECORD;
  v_do_item RECORD;
  v_do RECORD;
  v_line JSONB;
  v_do_item_id UUID;
  v_line_qty NUMERIC(18,2);
  v_line_price NUMERIC(18,2);
  v_remaining_qty NUMERIC(18,2);
  v_allowed_diff NUMERIC(18,2);
  v_calc_subtotal NUMERIC(18,2) := 0;
  v_touched_do_ids UUID[] := ARRAY[]::UUID[];
  v_do_id UUID;
  v_has_open_do_items BOOLEAN;
  v_so_fully_invoiced BOOLEAN;
  v_match_status TEXT;
  v_balance_due NUMERIC(18,2);
  v_next_inv_status TEXT;
  v_posting_date DATE;
  v_fx_rate NUMERIC(18,4);
  v_ar_total_idr NUMERIC(18,2) := 0;
  v_rev_idr NUMERIC(18,2) := 0;
  v_ppn_idr NUMERIC(18,2) := 0;
  v_gl_det RECORD;
  v_ar_acc RECORD;
  v_rev_acc RECORD;
  v_ppn_acc RECORD;
  v_jrn_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting A/R Invoice', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  SELECT * INTO v_inv
  FROM public.ar_invoices
  WHERE id = p_ar_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'A/R Invoice tidak ditemukan pada tenant ini';
  END IF;
  IF v_inv.status <> 'Draft' THEN
    RAISE EXCEPTION 'A/R Invoice % sudah berstatus % dan tidak dapat diposting ulang', v_inv.invoice_number, v_inv.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_inv.issue_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_inv.issue_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = v_inv.sales_order_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_so.id IS NULL THEN
    RAISE EXCEPTION 'Sales Order referensi tidak ditemukan';
  END IF;
  IF jsonb_typeof(v_inv.items) <> 'array' OR jsonb_array_length(v_inv.items) = 0 THEN
    RAISE EXCEPTION 'A/R Invoice % wajib memiliki minimal 1 baris item terhubung ke Delivery Order', v_inv.invoice_number;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_inv.items) LOOP
    v_do_item_id := NULLIF(COALESCE(v_line->>'delivery_order_item_id', v_line->>'deliveryOrderItemId', ''), '')::UUID;
    v_line_qty := COALESCE((v_line->>'qty')::NUMERIC, 0);
    v_line_price := COALESCE((v_line->>'unit_price')::NUMERIC, (v_line->>'unitPrice')::NUMERIC, 0);

    IF v_do_item_id IS NULL THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Setiap baris A/R Invoice wajib mereferensikan baris Delivery Order (DO)';
    END IF;
    IF v_line_qty <= 0 THEN
      RAISE EXCEPTION 'Kuantitas tagihan A/R harus lebih dari 0';
    END IF;

    SELECT * INTO v_do_item
    FROM public.delivery_order_items
    WHERE id = v_do_item_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_do_item.id IS NULL THEN
      RAISE EXCEPTION 'Baris Delivery Order % tidak ditemukan pada tenant ini', v_do_item_id;
    END IF;

    SELECT * INTO v_do
    FROM public.delivery_orders
    WHERE id = v_do_item.delivery_order_id AND company_id = v_company_id
    FOR UPDATE;

    IF v_do.id IS NULL OR NOT v_do.is_posted OR v_do.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: Delivery Order sumber harus sudah diposting sebelum ditagih';
    END IF;
    IF v_do.sales_order_id <> v_so.id THEN
      RAISE EXCEPTION '3-Way Matching Ditolak: DO % tidak cocok dengan SO %', v_do.do_number, v_so.so_number;
    END IF;

    v_remaining_qty := GREATEST(0, v_do_item.delivered_qty - v_do_item.returned_qty - v_do_item.invoiced_qty);
    IF v_line_qty > v_remaining_qty + 0.0001 THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Qty invoice (%) melebihi sisa qty terkirim yang belum ditagih (%) pada DO %',
        v_do_item.product_name, v_line_qty, v_remaining_qty, v_do.do_number;
    END IF;

    v_allowed_diff := GREATEST(
      0.01,
      ROUND((v_do_item.unit_price * GREATEST(0, COALESCE(p_price_tolerance_pct, 0)) / 100.0)::NUMERIC, 2)
    );
    IF ABS(v_line_price - v_do_item.unit_price) > v_allowed_diff THEN
      RAISE EXCEPTION '3-Way Matching Ditolak untuk %: Harga faktur (%) tidak sesuai dengan harga terkunci SO/DO (%)',
        v_do_item.product_name, v_line_price, v_do_item.unit_price;
    END IF;

    UPDATE public.delivery_order_items
    SET invoiced_qty = ROUND((invoiced_qty + v_line_qty)::NUMERIC, 2)
    WHERE id = v_do_item.id AND company_id = v_company_id;

    v_calc_subtotal := v_calc_subtotal + ROUND((v_line_qty * v_line_price)::NUMERIC, 2);

    IF NOT (v_do.id = ANY(v_touched_do_ids)) THEN
      v_touched_do_ids := array_append(v_touched_do_ids, v_do.id);
    END IF;
  END LOOP;

  IF ABS(v_calc_subtotal - v_inv.subtotal) > 1.00 THEN
    RAISE EXCEPTION 'Subtotal A/R Invoice (%) tidak sinkron dengan total baris item (%)', v_inv.subtotal, v_calc_subtotal;
  END IF;

  FOREACH v_do_id IN ARRAY v_touched_do_ids LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.delivery_order_items doi
      WHERE doi.delivery_order_id = v_do_id
        AND (doi.delivered_qty - doi.returned_qty - doi.invoiced_qty) > 0.0001
    ) INTO v_has_open_do_items;

    IF NOT v_has_open_do_items THEN
      UPDATE public.delivery_orders
      SET status = 'Closed', updated_at = NOW()
      WHERE id = v_do_id AND company_id = v_company_id;
    END IF;
  END LOOP;

  v_balance_due := GREATEST(
    0,
    ROUND((v_inv.total_amount - v_inv.paid_amount - v_inv.credit_memo_amount + v_inv.debit_memo_amount)::NUMERIC, 2)
  );
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_inv_status := 'Paid';
  ELSIF v_inv.paid_amount > 0 THEN
    v_next_inv_status := 'Partially Paid';
  ELSE
    v_next_inv_status := 'Open';
  END IF;

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.delivery_order_items doi
    JOIN public.delivery_orders d ON d.id = doi.delivery_order_id
    WHERE d.company_id = v_company_id
      AND d.sales_order_id = v_so.id
      AND d.is_posted = TRUE
      AND d.status <> 'Cancelled'
      AND (doi.delivered_qty - doi.returned_qty - doi.invoiced_qty) > 0.0001
  ) INTO v_so_fully_invoiced;

  IF v_so.status = 'Fully Delivered' AND v_so_fully_invoiced THEN
    v_match_status := 'MATCHED';
    UPDATE public.sales_orders
    SET
      status = CASE WHEN v_next_inv_status = 'Paid' THEN 'Closed' ELSE 'Invoiced' END,
      invoice_number = COALESCE(NULLIF(invoice_number, ''), v_inv.invoice_number),
      tax_invoice_number = COALESCE(NULLIF(tax_invoice_number, ''), v_inv.tax_invoice_number),
      updated_at = NOW()
    WHERE id = v_so.id AND company_id = v_company_id;
  ELSE
    v_match_status := 'PARTIAL_DO';
  END IF;

  UPDATE public.ar_invoices
  SET
    status = v_next_inv_status,
    three_way_match_status = v_match_status,
    price_locked = TRUE,
    balance_due = v_balance_due,
    posted_at = NOW(),
    posted_by = v_actor_id,
    updated_at = NOW()
  WHERE id = v_inv.id AND company_id = v_company_id;

  -- Otomatis bentuk jurnal GL: Dr Piutang Usaha (A/R) / Cr Penjualan + Cr PPN Keluaran
  v_fx_rate := CASE WHEN COALESCE(v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_inv.exchange_rate, 16250)) END;
  v_ar_total_idr := ROUND((COALESCE(v_inv.total_amount, 0) * v_fx_rate)::NUMERIC, 2);
  v_ppn_idr := ROUND((COALESCE(v_inv.tax_amount, 0) * v_fx_rate)::NUMERIC, 2);
  v_rev_idr := GREATEST(0, ROUND((v_ar_total_idr - v_ppn_idr)::NUMERIC, 2));

  IF v_ar_total_idr > 0 THEN
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_ar_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.ar_account_id, ARRAY['1201'], 'Piutang Usaha (AR)', 'Aset', 'Debit'
    );
    SELECT * INTO v_rev_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.revenue_account_id, ARRAY['4101'], 'Penjualan Barang Dagang', 'Pendapatan', 'Kredit'
    );
    SELECT * INTO v_ppn_acc FROM public.fn_pick_coa_account(
      v_company_id, v_gl_det.ppn_keluaran_account_id, ARRAY['2201'], 'PPN Keluaran', 'Kewajiban', 'Kredit'
    );

    v_jrn_lines := jsonb_build_array(
      jsonb_build_object(
        'accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name,
        'debitIdr', v_ar_total_idr, 'creditIdr', 0,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_fx_rate,
        'memo', 'Piutang Usaha ' || COALESCE(v_inv.customer_name, '')
      )
    );
    IF v_rev_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_rev_acc.account_id, 'accountCode', v_rev_acc.account_code, 'accountName', v_rev_acc.account_name,
        'debitIdr', 0, 'creditIdr', v_rev_idr,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_fx_rate,
        'memo', 'Pendapatan Penjualan ' || v_inv.invoice_number
      ));
    END IF;
    IF v_ppn_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object(
        'accountId', v_ppn_acc.account_id, 'accountCode', v_ppn_acc.account_code, 'accountName', v_ppn_acc.account_name,
        'debitIdr', 0, 'creditIdr', v_ppn_idr,
        'currency', COALESCE(v_inv.currency, 'IDR'), 'exchangeRate', v_fx_rate,
        'memo', 'PPN Keluaran ' || v_inv.invoice_number
      ));
    END IF;

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Penjualan (AR)',
      'AR_INVOICE',
      'INVOICE_AR',
      v_inv.id,
      v_inv.invoice_number,
      'Posting A/R Invoice ' || v_inv.invoice_number || ' (SO ' || v_so.so_number || ' - ' || COALESCE(v_inv.customer_name, '') || ')',
      v_jrn_lines,
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'ar_invoice_id', v_inv.id,
    'invoice_number', v_inv.invoice_number,
    'status', v_next_inv_status,
    'three_way_match_status', v_match_status,
    'balance_due', v_balance_due,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. UPDATE ATOMIC RPC: rpc_post_document_return (+ JURNAL OTOMATIS RETUR/MEMO)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_post_document_return(
  p_return_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_ret RECORD;
  v_item RECORD;
  v_gr_item RECORD;
  v_do_item RECORD;
  v_prod RECORD;
  v_ap_inv RECORD;
  v_ar_inv RECORD;
  v_before_qty NUMERIC(18,2);
  v_after_qty NUMERIC(18,2);
  v_delta NUMERIC(18,2);
  v_item_count INTEGER := 0;
  v_mov_count INTEGER := 0;
  v_mov_type TEXT;
  v_wh_name TEXT := '';
  v_new_balance NUMERIC(18,2);
  v_new_inv_status TEXT;
  v_posting_date DATE;
  v_fx_rate NUMERIC(18,4);
  v_stock_value_idr NUMERIC(18,2) := 0;
  v_sub_idr NUMERIC(18,2) := 0;
  v_tax_idr NUMERIC(18,2) := 0;
  v_tot_idr NUMERIC(18,2) := 0;
  v_gl_det RECORD;
  v_inv_acc RECORD;
  v_grni_acc RECORD;
  v_cogs_acc RECORD;
  v_ap_acc RECORD;
  v_ar_acc RECORD;
  v_rev_acc RECORD;
  v_ppn_in_acc RECORD;
  v_ppn_out_acc RECORD;
  v_jrn_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Warehouse', 'Finance', 'Purchasing', 'Sales') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting retur/memo', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  SELECT * INTO v_ret
  FROM public.document_returns
  WHERE id = p_return_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_ret.id IS NULL THEN
    RAISE EXCEPTION 'Dokumen retur/memo tidak ditemukan pada tenant ini';
  END IF;
  IF v_ret.is_posted OR v_ret.status NOT IN ('Draft', 'Open') THEN
    RAISE EXCEPTION 'Dokumen % sudah diposting atau dibatalkan (status: %)', v_ret.return_number, v_ret.status;
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN v_ret.return_date ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_ret.return_date, 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  v_fx_rate := CASE WHEN COALESCE(v_ret.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_ret.exchange_rate, 16250)) END;

  IF v_ret.warehouse_id IS NOT NULL THEN
    SELECT COALESCE(name, v_ret.warehouse_name) INTO v_wh_name
    FROM public.warehouses
    WHERE id = v_ret.warehouse_id AND company_id = v_company_id
    LIMIT 1;
  END IF;

  IF v_ret.return_type IN ('GOODS_RETURN', 'SALES_RETURN') THEN
    FOR v_item IN
      SELECT *
      FROM public.document_return_items
      WHERE document_return_id = v_ret.id AND company_id = v_company_id
      FOR UPDATE
    LOOP
      v_item_count := v_item_count + 1;
      IF v_item.qty <= 0 THEN
        RAISE EXCEPTION 'Kuantitas retur untuk % harus lebih dari 0', v_item.product_name;
      END IF;

      IF v_ret.return_type = 'GOODS_RETURN' AND v_item.goods_receipt_item_id IS NOT NULL THEN
        SELECT * INTO v_gr_item
        FROM public.goods_receipt_items
        WHERE id = v_item.goods_receipt_item_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_gr_item.id IS NULL THEN
          RAISE EXCEPTION 'Baris GRPO sumber tidak ditemukan untuk retur %', v_item.product_name;
        END IF;
        IF v_item.qty > (v_gr_item.received_qty - v_gr_item.invoiced_qty - v_gr_item.returned_qty) + 0.0001 THEN
          RAISE EXCEPTION 'Retur ditolak: Qty retur (%) melebihi sisa barang GRPO yang belum ditagih untuk %',
            v_item.qty, v_item.product_name;
        END IF;
        UPDATE public.goods_receipt_items
        SET returned_qty = ROUND((returned_qty + v_item.qty)::NUMERIC, 2)
        WHERE id = v_gr_item.id AND company_id = v_company_id;
      ELSIF v_ret.return_type = 'SALES_RETURN' AND v_item.delivery_order_item_id IS NOT NULL THEN
        SELECT * INTO v_do_item
        FROM public.delivery_order_items
        WHERE id = v_item.delivery_order_item_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_do_item.id IS NULL THEN
          RAISE EXCEPTION 'Baris DO sumber tidak ditemukan untuk retur %', v_item.product_name;
        END IF;
        IF v_item.qty > (v_do_item.delivered_qty - v_do_item.invoiced_qty - v_do_item.returned_qty) + 0.0001 THEN
          RAISE EXCEPTION 'Retur penjualan ditolak: Qty retur (%) melebihi sisa barang DO yang belum ditagih untuk %',
            v_item.qty, v_item.product_name;
        END IF;
        UPDATE public.delivery_order_items
        SET returned_qty = ROUND((returned_qty + v_item.qty)::NUMERIC, 2)
        WHERE id = v_do_item.id AND company_id = v_company_id;
      END IF;

      IF v_ret.affects_stock AND NOT COALESCE(v_item.is_service, FALSE) AND v_item.product_id IS NOT NULL THEN
        IF v_ret.warehouse_id IS NULL THEN
          RAISE EXCEPTION 'Gudang wajib dipilih untuk retur fisik %', v_item.product_name;
        END IF;

        SELECT * INTO v_prod
        FROM public.products
        WHERE id = v_item.product_id AND company_id = v_company_id
        FOR UPDATE;
        IF v_prod.id IS NULL THEN
          RAISE EXCEPTION 'Produk % tidak ditemukan pada master produk', v_item.product_name;
        END IF;

        IF NOT COALESCE(v_prod.is_service, FALSE) THEN
          v_before_qty := COALESCE((v_prod.warehouse_stocks ->> v_ret.warehouse_id::text)::NUMERIC, 0);
          IF v_ret.return_type = 'GOODS_RETURN' THEN
            IF v_before_qty + 0.0001 < v_item.qty THEN
              RAISE EXCEPTION 'Stok gudang tidak cukup untuk retur vendor % (tersedia: %, retur: %)',
                v_item.product_name, v_before_qty, v_item.qty;
            END IF;
            v_delta := -v_item.qty;
            v_mov_type := 'GOODS_ISSUE';
            v_stock_value_idr := v_stock_value_idr + ROUND((v_item.qty * COALESCE(v_item.unit_price, 0) * v_fx_rate)::NUMERIC, 2);
          ELSE
            v_delta := v_item.qty;
            v_mov_type := 'GOODS_RECEIPT';
            v_stock_value_idr := v_stock_value_idr + ROUND((v_item.qty * COALESCE(NULLIF(v_prod.buy_price, 0), v_item.unit_price, 0))::NUMERIC, 2);
          END IF;

          v_after_qty := ROUND(GREATEST(0, v_before_qty + v_delta)::NUMERIC, 2);
          UPDATE public.products
          SET
            warehouse_stocks = jsonb_set(
              COALESCE(warehouse_stocks, '{}'::jsonb),
              ARRAY[v_ret.warehouse_id::text],
              to_jsonb(v_after_qty),
              TRUE
            ),
            updated_at = NOW()
          WHERE id = v_prod.id AND company_id = v_company_id;

          v_mov_count := v_mov_count + 1;
          INSERT INTO public.stock_movements (
            company_id, movement_number, type, reference_type, reference_id, reference_number,
            product_id, product_sku, product_name, warehouse_id, warehouse_name,
            quantity_delta, before_qty, after_qty, unit_cost, notes, created_by, created_by_name
          ) VALUES (
            v_company_id,
            'MOV-RET-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || v_mov_count::text,
            v_mov_type, v_ret.return_type, v_ret.id, v_ret.return_number,
            v_prod.id, COALESCE(NULLIF(v_item.sku, ''), v_prod.sku), COALESCE(NULLIF(v_item.product_name, ''), v_prod.name),
            v_ret.warehouse_id, COALESCE(NULLIF(v_wh_name, ''), v_ret.warehouse_name, ''),
            v_delta, v_before_qty, v_after_qty, COALESCE(v_item.unit_price, 0),
            'Posting ' || v_ret.return_type || ' ' || v_ret.return_number,
            v_actor_id, COALESCE(v_actor_name, '')
          );
        END IF;
      END IF;
    END LOOP;

    IF v_item_count = 0 THEN
      RAISE EXCEPTION 'Dokumen retur % tidak memiliki baris item', v_ret.return_number;
    END IF;
  END IF;

  IF v_ret.return_type IN ('AP_CREDIT_MEMO', 'AP_DEBIT_MEMO') AND v_ret.ap_invoice_id IS NOT NULL THEN
    SELECT * INTO v_ap_inv
    FROM public.ap_invoices WHERE id = v_ret.ap_invoice_id AND company_id = v_company_id FOR UPDATE;
    IF v_ap_inv.id IS NULL THEN
      RAISE EXCEPTION 'A/P Invoice referensi tidak ditemukan';
    END IF;
    IF v_ap_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Memo tidak dapat diterapkan ke A/P Invoice berstatus %', v_ap_inv.status;
    END IF;
    IF v_ret.return_type = 'AP_CREDIT_MEMO' THEN
      v_new_balance := GREATEST(0, ROUND((v_ap_inv.balance_due - v_ret.total_amount)::NUMERIC, 2));
      v_new_inv_status := CASE WHEN v_new_balance <= 0.01 THEN 'Closed' ELSE v_ap_inv.status END;
      UPDATE public.ap_invoices
      SET credit_memo_amount = ROUND((credit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
          balance_due = CASE WHEN v_new_balance <= 0.01 THEN 0 ELSE v_new_balance END,
          status = v_new_inv_status, updated_at = NOW()
      WHERE id = v_ap_inv.id AND company_id = v_company_id;
    ELSE
      v_new_balance := ROUND((v_ap_inv.balance_due + v_ret.total_amount)::NUMERIC, 2);
      UPDATE public.ap_invoices
      SET debit_memo_amount = ROUND((debit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
          balance_due = v_new_balance,
          status = CASE WHEN status IN ('Paid', 'Closed') THEN 'Open' ELSE status END,
          updated_at = NOW()
      WHERE id = v_ap_inv.id AND company_id = v_company_id;
    END IF;
  END IF;

  IF v_ret.return_type IN ('AR_CREDIT_MEMO', 'AR_DEBIT_MEMO') AND v_ret.ar_invoice_id IS NOT NULL THEN
    SELECT * INTO v_ar_inv
    FROM public.ar_invoices WHERE id = v_ret.ar_invoice_id AND company_id = v_company_id FOR UPDATE;
    IF v_ar_inv.id IS NULL THEN
      RAISE EXCEPTION 'A/R Invoice referensi tidak ditemukan';
    END IF;
    IF v_ar_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Memo tidak dapat diterapkan ke A/R Invoice berstatus %', v_ar_inv.status;
    END IF;
    IF v_ret.return_type = 'AR_CREDIT_MEMO' THEN
      v_new_balance := GREATEST(0, ROUND((v_ar_inv.balance_due - v_ret.total_amount)::NUMERIC, 2));
      v_new_inv_status := CASE WHEN v_new_balance <= 0.01 THEN 'Closed' ELSE v_ar_inv.status END;
      UPDATE public.ar_invoices
      SET credit_memo_amount = ROUND((credit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
          balance_due = CASE WHEN v_new_balance <= 0.01 THEN 0 ELSE v_new_balance END,
          status = v_new_inv_status, updated_at = NOW()
      WHERE id = v_ar_inv.id AND company_id = v_company_id;
    ELSE
      v_new_balance := ROUND((v_ar_inv.balance_due + v_ret.total_amount)::NUMERIC, 2);
      UPDATE public.ar_invoices
      SET debit_memo_amount = ROUND((debit_memo_amount + v_ret.total_amount)::NUMERIC, 2),
          balance_due = v_new_balance,
          status = CASE WHEN status IN ('Paid', 'Closed') THEN 'Open' ELSE status END,
          updated_at = NOW()
      WHERE id = v_ar_inv.id AND company_id = v_company_id;
    END IF;
  END IF;

  UPDATE public.document_returns
  SET is_posted = TRUE, status = 'Closed', posted_at = NOW(), posted_by = v_actor_id, updated_at = NOW()
  WHERE id = v_ret.id AND company_id = v_company_id;

  -- Bentuk jurnal GL otomatis sesuai jenis retur/memo
  SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
  SELECT * INTO v_inv_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.inventory_account_id, ARRAY['1301'], 'Persediaan Barang Dagang', 'Aset', 'Debit');
  SELECT * INTO v_grni_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.grni_account_id, ARRAY['2102', '2101'], 'Hutang Penerimaan Belum Ditagih (GRNI)', 'Kewajiban', 'Kredit');
  SELECT * INTO v_cogs_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.cogs_account_id, ARRAY['5101'], 'Harga Pokok Penjualan (HPP)', 'Beban', 'Debit');
  SELECT * INTO v_ap_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit');
  SELECT * INTO v_ar_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ar_account_id, ARRAY['1201'], 'Piutang Usaha (AR)', 'Aset', 'Debit');
  SELECT * INTO v_rev_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.revenue_account_id, ARRAY['4101'], 'Penjualan Barang Dagang', 'Pendapatan', 'Kredit');
  SELECT * INTO v_ppn_in_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ppn_masukan_account_id, ARRAY['1401'], 'PPN Masukan', 'Aset', 'Debit');
  SELECT * INTO v_ppn_out_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ppn_keluaran_account_id, ARRAY['2201'], 'PPN Keluaran', 'Kewajiban', 'Kredit');

  v_tot_idr := ROUND((COALESCE(v_ret.total_amount, 0) * v_fx_rate)::NUMERIC, 2);
  v_tax_idr := ROUND((COALESCE(v_ret.tax_amount, 0) * v_fx_rate)::NUMERIC, 2);
  v_sub_idr := GREATEST(0, ROUND((v_tot_idr - v_tax_idr)::NUMERIC, 2));

  IF v_ret.return_type = 'GOODS_RETURN' AND v_stock_value_idr > 0 THEN
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name, 'debitIdr', v_stock_value_idr, 'creditIdr', 0, 'memo', 'Pembalik GRNI ' || v_ret.return_number),
      jsonb_build_object('accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name, 'debitIdr', 0, 'creditIdr', v_stock_value_idr, 'memo', 'Retur Persediaan ' || v_ret.return_number)
    );
  ELSIF v_ret.return_type = 'SALES_RETURN' AND v_stock_value_idr > 0 THEN
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_inv_acc.account_id, 'accountCode', v_inv_acc.account_code, 'accountName', v_inv_acc.account_name, 'debitIdr', v_stock_value_idr, 'creditIdr', 0, 'memo', 'Retur Masuk Persediaan ' || v_ret.return_number),
      jsonb_build_object('accountId', v_cogs_acc.account_id, 'accountCode', v_cogs_acc.account_code, 'accountName', v_cogs_acc.account_name, 'debitIdr', 0, 'creditIdr', v_stock_value_idr, 'memo', 'Pembalik HPP ' || v_ret.return_number)
    );
  ELSIF v_ret.return_type = 'AP_CREDIT_MEMO' AND v_tot_idr > 0 THEN
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name, 'debitIdr', v_tot_idr, 'creditIdr', 0, 'memo', 'Pengurangan A/P ' || v_ret.return_number)
    );
    IF v_sub_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name, 'debitIdr', 0, 'creditIdr', v_sub_idr, 'memo', 'A/P Credit Memo ' || v_ret.return_number));
    END IF;
    IF v_tax_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_ppn_in_acc.account_id, 'accountCode', v_ppn_in_acc.account_code, 'accountName', v_ppn_in_acc.account_name, 'debitIdr', 0, 'creditIdr', v_tax_idr, 'memo', 'Koreksi PPN Masukan ' || v_ret.return_number));
    END IF;
  ELSIF v_ret.return_type = 'AP_DEBIT_MEMO' AND v_tot_idr > 0 THEN
    IF v_sub_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_grni_acc.account_id, 'accountCode', v_grni_acc.account_code, 'accountName', v_grni_acc.account_name, 'debitIdr', v_sub_idr, 'creditIdr', 0, 'memo', 'A/P Debit Memo ' || v_ret.return_number));
    END IF;
    IF v_tax_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_ppn_in_acc.account_id, 'accountCode', v_ppn_in_acc.account_code, 'accountName', v_ppn_in_acc.account_name, 'debitIdr', v_tax_idr, 'creditIdr', 0, 'memo', 'PPN Masukan Tambahan ' || v_ret.return_number));
    END IF;
    v_jrn_lines := v_jrn_lines || jsonb_build_array(
      jsonb_build_object('accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name, 'debitIdr', 0, 'creditIdr', v_tot_idr, 'memo', 'Penambahan A/P ' || v_ret.return_number)
    );
  ELSIF v_ret.return_type = 'AR_CREDIT_MEMO' AND v_tot_idr > 0 THEN
    IF v_sub_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_rev_acc.account_id, 'accountCode', v_rev_acc.account_code, 'accountName', v_rev_acc.account_name, 'debitIdr', v_sub_idr, 'creditIdr', 0, 'memo', 'Koreksi Penjualan ' || v_ret.return_number));
    END IF;
    IF v_tax_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_ppn_out_acc.account_id, 'accountCode', v_ppn_out_acc.account_code, 'accountName', v_ppn_out_acc.account_name, 'debitIdr', v_tax_idr, 'creditIdr', 0, 'memo', 'Koreksi PPN Keluaran ' || v_ret.return_number));
    END IF;
    v_jrn_lines := v_jrn_lines || jsonb_build_array(
      jsonb_build_object('accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name, 'debitIdr', 0, 'creditIdr', v_tot_idr, 'memo', 'Pengurangan Piutang ' || v_ret.return_number)
    );
  ELSIF v_ret.return_type = 'AR_DEBIT_MEMO' AND v_tot_idr > 0 THEN
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name, 'debitIdr', v_tot_idr, 'creditIdr', 0, 'memo', 'Penambahan Piutang ' || v_ret.return_number)
    );
    IF v_sub_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_rev_acc.account_id, 'accountCode', v_rev_acc.account_code, 'accountName', v_rev_acc.account_name, 'debitIdr', 0, 'creditIdr', v_sub_idr, 'memo', 'A/R Debit Memo ' || v_ret.return_number));
    END IF;
    IF v_tax_idr > 0 THEN
      v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_ppn_out_acc.account_id, 'accountCode', v_ppn_out_acc.account_code, 'accountName', v_ppn_out_acc.account_name, 'debitIdr', 0, 'creditIdr', v_tax_idr, 'memo', 'PPN Keluaran Tambahan ' || v_ret.return_number));
    END IF;
  END IF;

  IF jsonb_array_length(v_jrn_lines) >= 2 THEN
    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id,
      v_posting_date,
      'Penyesuaian',
      v_ret.return_type,
      v_ret.return_type,
      v_ret.id,
      v_ret.return_number,
      'Posting ' || v_ret.return_type || ' ' || v_ret.return_number || ' (' || COALESCE(v_ret.counterparty_name, '') || ')',
      v_jrn_lines,
      v_actor_id,
      v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'document_return_id', v_ret.id,
    'return_number', v_ret.return_number,
    'return_type', v_ret.return_type,
    'status', 'Closed',
    'stock_movements_created', v_mov_count,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. UPDATE PAYMENT RPC (LEGACY & SAP AP/AR) + AUTOMATED JOURNAL & FOREX
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_invoice_payment_atomic(
  p_invoice_id UUID,
  p_payment JSONB,
  p_journal JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_inv RECORD;
  v_pay_amt NUMERIC(18,2);
  v_new_paid NUMERIC(18,2);
  v_balance_due NUMERIC(18,2);
  v_next_status TEXT;
  v_payment_id UUID;
  v_posting_date DATE;
  v_pay_fx NUMERIC(18,4);
  v_inv_fx NUMERIC(18,4);
  v_pay_idr NUMERIC(18,2);
  v_inv_idr NUMERIC(18,2);
  v_fx_diff NUMERIC(18,2);
  v_gl_det RECORD;
  v_cash_acc RECORD;
  v_ap_acc RECORD;
  v_ar_acc RECORD;
  v_fx_gain_acc RECORD;
  v_fx_loss_acc RECORD;
  v_jrn_lines JSONB := '[]'::jsonb;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role IN ('Viewer', 'Angel Investor') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin mencatat pembayaran', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND company_id = v_company_id
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'Invoice tidak ditemukan pada tenant ini';
  END IF;

  v_pay_amt := COALESCE((p_payment->>'amount')::NUMERIC, 0);
  IF v_pay_amt <= 0 OR v_pay_amt > v_inv.balance_due + 0.01 THEN
    RAISE EXCEPTION 'Nominal pembayaran (%) tidak valid terhadap sisa tagihan (%)', v_pay_amt, v_inv.balance_due;
  END IF;

  v_posting_date := COALESCE((p_payment->>'paid_at')::TIMESTAMPTZ::DATE, CURRENT_DATE);
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  v_new_paid := LEAST(v_inv.total_amount, v_inv.paid_amount + v_pay_amt);
  v_balance_due := GREATEST(0, ROUND((v_inv.total_amount - v_new_paid)::NUMERIC, 2));
  IF v_balance_due <= 0.01 THEN
    v_balance_due := 0;
    v_next_status := 'PAID';
  ELSIF v_new_paid > 0 THEN
    v_next_status := 'PARTIAL';
  ELSE
    v_next_status := v_inv.status;
  END IF;

  v_payment_id := COALESCE(NULLIF(p_payment->>'id', '')::UUID, gen_random_uuid());
  v_inv_fx := CASE WHEN COALESCE(v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_inv.exchange_rate, 16250)) END;
  v_pay_fx := CASE WHEN COALESCE(p_payment->>'currency', v_inv.currency, 'IDR') = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE((p_payment->>'exchange_rate')::NUMERIC, v_inv_fx)) END;

  INSERT INTO public.invoice_payments (
    id, company_id, invoice_id, amount, currency, exchange_rate,
    payment_method, reference_no, notes, recorded_by, recorded_by_name, paid_at
  ) VALUES (
    v_payment_id, v_company_id, p_invoice_id, v_pay_amt,
    COALESCE(p_payment->>'currency', v_inv.currency),
    v_pay_fx,
    COALESCE(p_payment->>'payment_method', 'Transfer Bank'),
    COALESCE(p_payment->>'reference_no', ''),
    COALESCE(p_payment->>'notes', ''),
    COALESCE(NULLIF(p_payment->>'recorded_by', '')::UUID, v_actor_id),
    COALESCE(NULLIF(p_payment->>'recorded_by_name', ''), v_actor_name),
    COALESCE((p_payment->>'paid_at')::TIMESTAMPTZ, NOW())
  );

  UPDATE public.invoices
  SET paid_amount = v_new_paid, balance_due = v_balance_due, status = v_next_status, updated_at = NOW()
  WHERE id = p_invoice_id AND company_id = v_company_id;

  IF p_journal IS NOT NULL AND jsonb_typeof(p_journal) = 'object' THEN
    PERFORM public.rpc_post_journal_atomic(p_journal);
  ELSE
    -- Bentuk jurnal pembayaran otomatis di sisi database termasuk selisih kurs terealisasi
    SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
    SELECT * INTO v_cash_acc FROM public.fn_pick_coa_account(
      v_company_id,
      NULLIF(p_payment->>'cash_bank_account_id', '')::UUID,
      ARRAY[
        CASE
          WHEN COALESCE(p_payment->>'payment_method', '') ILIKE '%kas%' THEN '1101'
          WHEN COALESCE(p_payment->>'payment_method', '') ILIKE '%bca%' THEN '1103'
          ELSE '1102'
        END,
        '1102'
      ],
      'Bank Mandiri Korporat', 'Aset', 'Debit'
    );

    v_pay_idr := ROUND((v_pay_amt * v_pay_fx)::NUMERIC, 2);
    v_inv_idr := ROUND((v_pay_amt * v_inv_fx)::NUMERIC, 2);
    v_fx_diff := ROUND((v_pay_idr - v_inv_idr)::NUMERIC, 2);

    IF v_inv.ledger_type = 'AP' THEN
      SELECT * INTO v_ap_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit');
      v_jrn_lines := jsonb_build_array(
        jsonb_build_object('accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name, 'debitIdr', v_inv_idr, 'creditIdr', 0, 'memo', 'Pelunasan ' || v_inv.invoice_number),
        jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', 0, 'creditIdr', v_pay_idr, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank'))
      );
      IF ABS(v_fx_diff) > 0.05 THEN
        IF v_fx_diff > 0 THEN
          SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', v_fx_diff, 'creditIdr', 0, 'memo', 'Rugi kurs pelunasan ' || v_inv.invoice_number));
        ELSE
          SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', ABS(v_fx_diff), 'memo', 'Laba kurs pelunasan ' || v_inv.invoice_number));
        END IF;
      END IF;
    ELSE
      SELECT * INTO v_ar_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ar_account_id, ARRAY['1201'], 'Piutang Usaha (AR)', 'Aset', 'Debit');
      v_jrn_lines := jsonb_build_array(
        jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', v_pay_idr, 'creditIdr', 0, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank')),
        jsonb_build_object('accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name, 'debitIdr', 0, 'creditIdr', v_inv_idr, 'memo', 'Pelunasan ' || v_inv.invoice_number)
      );
      IF ABS(v_fx_diff) > 0.05 THEN
        IF v_fx_diff > 0 THEN
          SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', v_fx_diff, 'memo', 'Laba kurs penerimaan ' || v_inv.invoice_number));
        ELSE
          SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
          v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', ABS(v_fx_diff), 'creditIdr', 0, 'memo', 'Rugi kurs penerimaan ' || v_inv.invoice_number));
        END IF;
      END IF;
    END IF;

    v_journal_id := public.fn_create_auto_journal_entry(
      v_company_id, v_posting_date, 'Kas & Bank', 'PAYMENT',
      CASE WHEN v_inv.ledger_type = 'AP' THEN 'PAYMENT_AP' ELSE 'PAYMENT_AR' END,
      v_inv.id, COALESCE(NULLIF(p_payment->>'reference_no', ''), v_inv.invoice_number),
      CASE WHEN v_inv.ledger_type = 'AP'
        THEN 'Pembayaran Hutang ' || v_inv.invoice_number || ' ke ' || COALESCE(v_inv.counterparty_name, 'Supplier')
        ELSE 'Penerimaan Piutang ' || v_inv.invoice_number || ' dari ' || COALESCE(v_inv.counterparty_name, 'Customer')
      END,
      v_jrn_lines, v_actor_id, v_actor_name
    );
  END IF;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice_id,
    'payment_id', v_payment_id,
    'paid_amount', v_new_paid,
    'balance_due', v_balance_due,
    'status', v_next_status,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- RPC Khusus Pembayaran SAP ap_invoices & ar_invoices + Auto-Jurnal GL & Forex
CREATE OR REPLACE FUNCTION public.rpc_post_sap_invoice_payment(
  p_ledger_type TEXT,
  p_invoice_id UUID,
  p_payment JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_ap RECORD;
  v_ar RECORD;
  v_inv_no TEXT;
  v_party_name TEXT;
  v_cur TEXT;
  v_inv_fx NUMERIC(18,4);
  v_pay_fx NUMERIC(18,4);
  v_pay_amt NUMERIC(18,2);
  v_curr_paid NUMERIC(18,2);
  v_curr_bal NUMERIC(18,2);
  v_total_amt NUMERIC(18,2);
  v_new_paid NUMERIC(18,2);
  v_new_bal NUMERIC(18,2);
  v_next_status TEXT;
  v_posting_date DATE;
  v_pay_idr NUMERIC(18,2);
  v_inv_idr NUMERIC(18,2);
  v_fx_diff NUMERIC(18,2);
  v_gl_det RECORD;
  v_cash_acc RECORD;
  v_ap_acc RECORD;
  v_ar_acc RECORD;
  v_fx_gain_acc RECORD;
  v_fx_loss_acc RECORD;
  v_jrn_lines JSONB;
  v_journal_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memposting pembayaran faktur', v_role;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  v_pay_amt := COALESCE((p_payment->>'amount')::NUMERIC, 0);
  IF v_pay_amt <= 0 THEN
    RAISE EXCEPTION 'Nominal pembayaran harus lebih dari 0';
  END IF;

  v_posting_date := COALESCE(
    CASE WHEN (p_payment->>'paid_at') ~ '^\d{4}-\d{2}-\d{2}' THEN left(p_payment->>'paid_at', 10)::DATE ELSE NULL END,
    CURRENT_DATE
  );
  PERFORM public.fn_assert_open_posting_period(v_company_id, v_posting_date);

  IF upper(COALESCE(p_ledger_type, '')) = 'AP' THEN
    SELECT * INTO v_ap FROM public.ap_invoices WHERE id = p_invoice_id AND company_id = v_company_id FOR UPDATE;
    IF v_ap.id IS NULL THEN
      RAISE EXCEPTION 'A/P Invoice tidak ditemukan pada tenant ini';
    END IF;
    IF v_ap.status IN ('Draft', 'Cancelled', 'Paid', 'Closed') THEN
      RAISE EXCEPTION 'A/P Invoice % berstatus % tidak menerima pembayaran baru', v_ap.invoice_number, v_ap.status;
    END IF;
    v_inv_no := v_ap.invoice_number;
    v_party_name := v_ap.supplier_name;
    v_cur := v_ap.currency;
    v_inv_fx := CASE WHEN v_cur = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_ap.exchange_rate, 16250)) END;
    v_curr_paid := v_ap.paid_amount;
    v_curr_bal := v_ap.balance_due;
    v_total_amt := v_ap.total_amount;
  ELSIF upper(COALESCE(p_ledger_type, '')) = 'AR' THEN
    SELECT * INTO v_ar FROM public.ar_invoices WHERE id = p_invoice_id AND company_id = v_company_id FOR UPDATE;
    IF v_ar.id IS NULL THEN
      RAISE EXCEPTION 'A/R Invoice tidak ditemukan pada tenant ini';
    END IF;
    IF v_ar.status IN ('Draft', 'Cancelled', 'Paid', 'Closed') THEN
      RAISE EXCEPTION 'A/R Invoice % berstatus % tidak menerima pembayaran baru', v_ar.invoice_number, v_ar.status;
    END IF;
    v_inv_no := v_ar.invoice_number;
    v_party_name := v_ar.customer_name;
    v_cur := v_ar.currency;
    v_inv_fx := CASE WHEN v_cur = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE(v_ar.exchange_rate, 16250)) END;
    v_curr_paid := v_ar.paid_amount;
    v_curr_bal := v_ar.balance_due;
    v_total_amt := v_ar.total_amount;
  ELSE
    RAISE EXCEPTION 'Tipe ledger pembayaran harus AP atau AR';
  END IF;

  IF v_pay_amt > v_curr_bal + 0.01 THEN
    RAISE EXCEPTION 'Nominal pembayaran (%) melebihi sisa tagihan (%) pada faktur %', v_pay_amt, v_curr_bal, v_inv_no;
  END IF;

  v_new_paid := ROUND((v_curr_paid + v_pay_amt)::NUMERIC, 2);
  v_new_bal := GREATEST(0, ROUND((v_curr_bal - v_pay_amt)::NUMERIC, 2));
  IF v_new_bal <= 0.01 THEN
    v_new_bal := 0;
    v_next_status := 'Paid';
  ELSE
    v_next_status := 'Partially Paid';
  END IF;

  IF upper(p_ledger_type) = 'AP' THEN
    UPDATE public.ap_invoices
    SET paid_amount = v_new_paid, balance_due = v_new_bal, status = v_next_status, updated_at = NOW()
    WHERE id = p_invoice_id AND company_id = v_company_id;
  ELSE
    UPDATE public.ar_invoices
    SET paid_amount = v_new_paid, balance_due = v_new_bal, status = v_next_status, updated_at = NOW()
    WHERE id = p_invoice_id AND company_id = v_company_id;
  END IF;

  v_pay_fx := CASE WHEN v_cur = 'IDR' THEN 1 ELSE GREATEST(1, COALESCE((p_payment->>'exchange_rate')::NUMERIC, v_inv_fx)) END;
  v_pay_idr := ROUND((v_pay_amt * v_pay_fx)::NUMERIC, 2);
  v_inv_idr := ROUND((v_pay_amt * v_inv_fx)::NUMERIC, 2);
  v_fx_diff := ROUND((v_pay_idr - v_inv_idr)::NUMERIC, 2);

  SELECT * INTO v_gl_det FROM public.gl_account_determinations WHERE company_id = v_company_id LIMIT 1;
  SELECT * INTO v_cash_acc FROM public.fn_pick_coa_account(
    v_company_id,
    COALESCE(NULLIF(p_payment->>'cash_bank_account_id', '')::UUID, v_gl_det.default_cash_bank_account_id),
    ARRAY['1102', '1103', '1101'], 'Bank Mandiri Korporat', 'Aset', 'Debit'
  );

  IF upper(p_ledger_type) = 'AP' THEN
    SELECT * INTO v_ap_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ap_account_id, ARRAY['2101'], 'Hutang Usaha (AP)', 'Kewajiban', 'Kredit');
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_ap_acc.account_id, 'accountCode', v_ap_acc.account_code, 'accountName', v_ap_acc.account_name, 'debitIdr', v_inv_idr, 'creditIdr', 0, 'currency', v_cur, 'exchangeRate', v_inv_fx, 'memo', 'Pelunasan ' || v_inv_no),
      jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', 0, 'creditIdr', v_pay_idr, 'currency', v_cur, 'exchangeRate', v_pay_fx, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank'))
    );
    IF ABS(v_fx_diff) > 0.05 THEN
      IF v_fx_diff > 0 THEN
        SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', v_fx_diff, 'creditIdr', 0, 'memo', 'Rugi kurs pelunasan ' || v_inv_no));
      ELSE
        SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', ABS(v_fx_diff), 'memo', 'Laba kurs pelunasan ' || v_inv_no));
      END IF;
    END IF;
  ELSE
    SELECT * INTO v_ar_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.ar_account_id, ARRAY['1201'], 'Piutang Usaha (AR)', 'Aset', 'Debit');
    v_jrn_lines := jsonb_build_array(
      jsonb_build_object('accountId', v_cash_acc.account_id, 'accountCode', v_cash_acc.account_code, 'accountName', v_cash_acc.account_name, 'debitIdr', v_pay_idr, 'creditIdr', 0, 'currency', v_cur, 'exchangeRate', v_pay_fx, 'memo', COALESCE(p_payment->>'payment_method', 'Transfer Bank')),
      jsonb_build_object('accountId', v_ar_acc.account_id, 'accountCode', v_ar_acc.account_code, 'accountName', v_ar_acc.account_name, 'debitIdr', 0, 'creditIdr', v_inv_idr, 'currency', v_cur, 'exchangeRate', v_inv_fx, 'memo', 'Penerimaan ' || v_inv_no)
    );
    IF ABS(v_fx_diff) > 0.05 THEN
      IF v_fx_diff > 0 THEN
        SELECT * INTO v_fx_gain_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_gain_account_id, ARRAY['7101'], 'Laba Selisih Kurs Terealisasi', 'Pendapatan', 'Kredit');
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_gain_acc.account_id, 'accountCode', v_fx_gain_acc.account_code, 'accountName', v_fx_gain_acc.account_name, 'debitIdr', 0, 'creditIdr', v_fx_diff, 'memo', 'Laba kurs penerimaan ' || v_inv_no));
      ELSE
        SELECT * INTO v_fx_loss_acc FROM public.fn_pick_coa_account(v_company_id, v_gl_det.realized_fx_loss_account_id, ARRAY['7201'], 'Rugi Selisih Kurs Terealisasi', 'Beban', 'Debit');
        v_jrn_lines := v_jrn_lines || jsonb_build_array(jsonb_build_object('accountId', v_fx_loss_acc.account_id, 'accountCode', v_fx_loss_acc.account_code, 'accountName', v_fx_loss_acc.account_name, 'debitIdr', ABS(v_fx_diff), 'creditIdr', 0, 'memo', 'Rugi kurs penerimaan ' || v_inv_no));
      END IF;
    END IF;
  END IF;

  v_journal_id := public.fn_create_auto_journal_entry(
    v_company_id, v_posting_date, 'Kas & Bank', 'SAP_PAYMENT',
    CASE WHEN upper(p_ledger_type) = 'AP' THEN 'PAYMENT_AP' ELSE 'PAYMENT_AR' END,
    p_invoice_id, COALESCE(NULLIF(p_payment->>'reference_no', ''), v_inv_no),
    CASE WHEN upper(p_ledger_type) = 'AP'
      THEN 'Pembayaran A/P Invoice ' || v_inv_no || ' ke ' || COALESCE(v_party_name, '')
      ELSE 'Penerimaan A/R Invoice ' || v_inv_no || ' dari ' || COALESCE(v_party_name, '')
    END,
    v_jrn_lines, v_actor_id, v_actor_name
  );

  RETURN jsonb_build_object(
    'ledger_type', upper(p_ledger_type),
    'invoice_id', p_invoice_id,
    'invoice_number', v_inv_no,
    'paid_amount', v_new_paid,
    'balance_due', v_new_bal,
    'status', v_next_status,
    'journal_entry_id', v_journal_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. RPC MANAJEMEN POSTING PERIODS & GL ACCOUNT DETERMINATION
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_manage_posting_period(
  p_period_id UUID DEFAULT NULL,
  p_period_code TEXT DEFAULT NULL,
  p_period_name TEXT DEFAULT '',
  p_start_date DATE DEFAULT NULL,
  p_end_date DATE DEFAULT NULL,
  p_status TEXT DEFAULT 'Open',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_existing RECORD;
  v_period_id UUID;
  v_code TEXT;
  v_start DATE;
  v_end DATE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin mengelola Posting Periods', v_role;
  END IF;
  IF p_status NOT IN ('Open', 'Locked', 'Closed') THEN
    RAISE EXCEPTION 'Status periode tidak valid: %. Gunakan Open, Locked, atau Closed', p_status;
  END IF;

  SELECT COALESCE(display_name, email, 'User') INTO v_actor_name
  FROM public.profiles WHERE id = v_actor_id LIMIT 1;

  IF p_period_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.accounting_periods
    WHERE id = p_period_id AND company_id = v_company_id FOR UPDATE;
  ELSIF NULLIF(trim(p_period_code), '') IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.accounting_periods
    WHERE period_code = trim(p_period_code) AND company_id = v_company_id FOR UPDATE;
  END IF;

  v_code := COALESCE(NULLIF(trim(p_period_code), ''), v_existing.period_code);
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'period_code wajib diisi (contoh: 2026-12)';
  END IF;

  v_start := COALESCE(
    p_start_date,
    v_existing.start_date,
    CASE WHEN v_code ~ '^\d{4}-\d{2}$' THEN to_date(v_code || '-01', 'YYYY-MM-DD') ELSE NULL END
  );
  v_end := COALESCE(
    p_end_date,
    v_existing.end_date,
    CASE WHEN v_start IS NOT NULL THEN (date_trunc('month', v_start) + INTERVAL '1 month - 1 day')::DATE ELSE NULL END
  );

  IF v_start IS NULL OR v_end IS NULL THEN
    RAISE EXCEPTION 'start_date dan end_date periode wajib valid';
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.accounting_periods
    SET
      period_name = COALESCE(NULLIF(p_period_name, ''), period_name, 'Periode ' || v_code),
      start_date = v_start,
      end_date = v_end,
      status = p_status,
      notes = COALESCE(p_notes, notes),
      locked_by = CASE WHEN p_status = 'Locked' THEN v_actor_id WHEN p_status = 'Open' THEN NULL ELSE locked_by END,
      locked_by_name = CASE WHEN p_status = 'Locked' THEN COALESCE(v_actor_name, '') WHEN p_status = 'Open' THEN '' ELSE locked_by_name END,
      locked_at = CASE WHEN p_status = 'Locked' THEN NOW() WHEN p_status = 'Open' THEN NULL ELSE locked_at END,
      closed_by = CASE WHEN p_status = 'Closed' THEN v_actor_id ELSE closed_by END,
      closed_by_name = CASE WHEN p_status = 'Closed' THEN COALESCE(v_actor_name, '') ELSE closed_by_name END,
      closed_at = CASE WHEN p_status = 'Closed' THEN NOW() ELSE closed_at END,
      updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING id INTO v_period_id;
  ELSE
    INSERT INTO public.accounting_periods (
      company_id, period_code, period_name, start_date, end_date, status, notes,
      locked_by, locked_by_name, locked_at, closed_by, closed_by_name, closed_at
    ) VALUES (
      v_company_id, v_code, COALESCE(NULLIF(p_period_name, ''), 'Periode ' || v_code),
      v_start, v_end, p_status, COALESCE(p_notes, ''),
      CASE WHEN p_status = 'Locked' THEN v_actor_id ELSE NULL END,
      CASE WHEN p_status = 'Locked' THEN COALESCE(v_actor_name, '') ELSE '' END,
      CASE WHEN p_status = 'Locked' THEN NOW() ELSE NULL END,
      CASE WHEN p_status = 'Closed' THEN v_actor_id ELSE NULL END,
      CASE WHEN p_status = 'Closed' THEN COALESCE(v_actor_name, '') ELSE '' END,
      CASE WHEN p_status = 'Closed' THEN NOW() ELSE NULL END
    )
    RETURNING id INTO v_period_id;
  END IF;

  -- Sinkronkan juga ke tabel legacy accounting_period_locks jika format YYYY-MM
  IF v_code ~ '^\d{4}-\d{2}$' THEN
    INSERT INTO public.accounting_period_locks (
      company_id, period_key, locked, notes, locked_by, locked_by_name, locked_at, updated_at
    ) VALUES (
      v_company_id, v_code, p_status IN ('Locked', 'Closed'), COALESCE(p_notes, ''),
      v_actor_id, COALESCE(v_actor_name, ''), NOW(), NOW()
    )
    ON CONFLICT (company_id, period_key) DO UPDATE SET
      locked = EXCLUDED.locked,
      notes = EXCLUDED.notes,
      locked_by = EXCLUDED.locked_by,
      locked_by_name = EXCLUDED.locked_by_name,
      locked_at = EXCLUDED.locked_at,
      updated_at = NOW();
  END IF;

  RETURN jsonb_build_object(
    'id', v_period_id,
    'period_code', v_code,
    'start_date', v_start,
    'end_date', v_end,
    'status', p_status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_upsert_gl_account_determination(
  p_config JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id UUID;
  v_role TEXT;
  v_actor_id UUID;
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_company_id := public.current_company_id();
  v_role := public.current_user_role();
  v_actor_id := public.current_profile_id();

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Company tenant context not found';
  END IF;
  IF v_role NOT IN ('Direktur', 'Manager', 'Finance') THEN
    RAISE EXCEPTION 'Role % tidak memiliki izin memperbarui GL Account Determination', v_role;
  END IF;

  INSERT INTO public.gl_account_determinations (
    company_id,
    inventory_account_id,
    grni_account_id,
    cogs_account_id,
    revenue_account_id,
    ar_account_id,
    ap_account_id,
    ppn_masukan_account_id,
    ppn_keluaran_account_id,
    realized_fx_gain_account_id,
    realized_fx_loss_account_id,
    unrealized_fx_gain_account_id,
    unrealized_fx_loss_account_id,
    default_cash_bank_account_id,
    updated_by,
    updated_at
  ) VALUES (
    v_company_id,
    NULLIF(p_config->>'inventory_account_id', '')::UUID,
    NULLIF(p_config->>'grni_account_id', '')::UUID,
    NULLIF(p_config->>'cogs_account_id', '')::UUID,
    NULLIF(p_config->>'revenue_account_id', '')::UUID,
    NULLIF(p_config->>'ar_account_id', '')::UUID,
    NULLIF(p_config->>'ap_account_id', '')::UUID,
    NULLIF(p_config->>'ppn_masukan_account_id', '')::UUID,
    NULLIF(p_config->>'ppn_keluaran_account_id', '')::UUID,
    NULLIF(p_config->>'realized_fx_gain_account_id', '')::UUID,
    NULLIF(p_config->>'realized_fx_loss_account_id', '')::UUID,
    NULLIF(p_config->>'unrealized_fx_gain_account_id', '')::UUID,
    NULLIF(p_config->>'unrealized_fx_loss_account_id', '')::UUID,
    NULLIF(p_config->>'default_cash_bank_account_id', '')::UUID,
    v_actor_id,
    NOW()
  )
  ON CONFLICT (company_id) DO UPDATE SET
    inventory_account_id = EXCLUDED.inventory_account_id,
    grni_account_id = EXCLUDED.grni_account_id,
    cogs_account_id = EXCLUDED.cogs_account_id,
    revenue_account_id = EXCLUDED.revenue_account_id,
    ar_account_id = EXCLUDED.ar_account_id,
    ap_account_id = EXCLUDED.ap_account_id,
    ppn_masukan_account_id = EXCLUDED.ppn_masukan_account_id,
    ppn_keluaran_account_id = EXCLUDED.ppn_keluaran_account_id,
    realized_fx_gain_account_id = EXCLUDED.realized_fx_gain_account_id,
    realized_fx_loss_account_id = EXCLUDED.realized_fx_loss_account_id,
    unrealized_fx_gain_account_id = EXCLUDED.unrealized_fx_gain_account_id,
    unrealized_fx_loss_account_id = EXCLUDED.unrealized_fx_loss_account_id,
    default_cash_bank_account_id = EXCLUDED.default_cash_bank_account_id,
    updated_by = EXCLUDED.updated_by,
    updated_at = NOW()
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'company_id', v_company_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_post_goods_receipt(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_goods_receipt(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_post_delivery_order(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_delivery_order(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_post_ap_invoice(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_ap_invoice(UUID, NUMERIC) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_post_ar_invoice(UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_ar_invoice(UUID, NUMERIC) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_post_document_return(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_document_return(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_invoice_payment_atomic(UUID, JSONB, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_post_sap_invoice_payment(TEXT, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_post_sap_invoice_payment(TEXT, UUID, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_manage_posting_period(UUID, TEXT, TEXT, DATE, DATE, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_manage_posting_period(UUID, TEXT, TEXT, DATE, DATE, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_upsert_gl_account_determination(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_gl_account_determination(JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
