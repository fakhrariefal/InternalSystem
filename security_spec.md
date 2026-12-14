# Security Specification — Domestiq Hub System (Supabase PostgreSQL & Edge Functions)

## 1. Security Architecture & Core Invariants

Sistem keamanan **Domestiq Hub System** menggunakan **Supabase Auth**, **PostgreSQL Row Level Security (RLS)**, **SQL Triggers**, **`SECURITY DEFINER` Atomic RPCs**, dan **Supabase Edge Functions**.

### 1.1 Identity, Tenant Isolation & Email Verification
1. **Verified Identity**: Seluruh akses operasional mensyaratkan JWT Supabase Auth (`auth.uid() IS NOT NULL`) serta keanggotaan aktif pada `public.company_members` (`active = TRUE`) atau `public.profiles`.
2. **Tenant Scoping**: Fungsi `public.current_company_id()` mengikat setiap query ke satu `company_id`. Tidak ada user dari Tenant A yang dapat membaca atau menulis data milik Tenant B.
3. **Email Confirmation Gate (`provision_user_membership` & `bootstrap_current_user`)**:
   - Klaim undangan berdasarkan alamat email pada `public.company_members` atau `public.profiles`, maupun pembuatan workspace perusahaan baru, **hanya diizinkan jika `auth.users.email_confirmed_at IS NOT NULL`**.
   - Akun dengan `email_confirmed_at IS NULL` ditolak oleh `bootstrap_current_user()` dan tidak menerima klaim undangan otomatis hingga verifikasi email selesai (`trg: on_auth_user_email_confirmed`).
4. **No Self-Role Escalation**: Hanya `Direktur` (`current_user_role() = 'Direktur'`) yang diizinkan menambah, mengubah role, menonaktifkan, atau menghapus baris pada `public.profiles` dan `public.company_members`. User biasa tidak dapat menaikkan role dirinya sendiri.

### 1.2 Role-Based Access Control (`public.has_permission(action text)`)
Fungsi SQL `public.has_permission(action TEXT)` dan `public.normalize_user_role(p_role TEXT)` memetakan `public.current_user_role()` agar selaras 1:1 dengan `ROLE_PERMISSIONS` pada `src/models/rbac.ts` (8 role: `Direktur`, `Manager`, `Purchasing`, `Warehouse`, `Sales`, `Finance`, `Viewer`, `Angel Investor`, dan 25 permission action).

Matriks penulisan tabel kritis pasca migrasi `20261216000001_rls_hardening.sql`:
- **Tabel Akuntansi (`journal_entries`, `journal_entry_lines`, `invoices`, `chart_of_accounts`)**:
  - `SELECT`: Semua role internal dalam tenant yang sama.
  - `INSERT` / `UPDATE`: **Hanya `Finance`, `Manager`, `Direktur`** (`public.has_permission('accounting:write')`).
  - `DELETE`: Hanya `Direktur` (`public.has_permission('master:users')`), dan tetap diblokir trigger jika dokumen berstatus `Posted` / `Closed` / `Paid` / `PARTIAL`.
- **Pembayaran Invoice (`invoice_payments`)**:
  - `SELECT`: Tenant-scoped.
  - `INSERT`: **Hanya `Finance`, `Manager`, `Direktur`** (`public.has_permission('accounting:write')`).
  - `UPDATE` / `DELETE`: Diblokir total oleh RLS dan trigger immutable.
- **Kunci Periode Akuntansi (`accounting_period_locks`)**:
  - `INSERT` / `UPDATE`: **Hanya `Finance`, `Manager`, `Direktur`** (`public.has_permission('period:close')`).
  - `DELETE`: Hanya `Direktur` (`public.has_permission('master:users')`).
- **Mutasi Stok (`stock_movements`)**:
  - `SELECT`: Tenant-scoped.
  - `INSERT`: **Hanya `Warehouse`, `Manager`, `Direktur`** dan **hanya melalui RPC atomik** (`current_setting('domestiq.via_stock_rpc', true) = '1'` atau `SECURITY DEFINER` SAP RPC `rpc_stock_movement_atomic`, `rpc_post_goods_receipt`, `rpc_post_delivery_order`, `rpc_post_document_return`). `INSERT` langsung melalui PostgREST ditolak oleh RLS `stock_movements_insert_rpc_only`.
  - *(Catatan sinkronisasi RBAC: `src/models/rbac.ts` mempertahankan `'inventory:write'` untuk `Direktur` & `Warehouse`, sementara kebijakan `stock_movements` & `rpc_stock_movement_atomic` mengizinkan `Warehouse`, `Manager`, `Direktur` sesuai otorisasi supervisi gudang).*
  - `UPDATE` / `DELETE`: Diblokir total oleh RLS dan trigger immutable.
- **Role Read-Only (`Viewer`, `Angel Investor`)**: Tidak memiliki izin tulis di seluruh tabel operasional, akuntansi, maupun gudang (`has_permission('accounting:write') = FALSE`, `has_permission('catalog:write') = FALSE`, dst.).

### 1.3 Append-Only Immutable Ledgers & Approval Workflow Integrity
1. **Immutable Ledgers (`BEFORE UPDATE OR DELETE`)**:
   - `public.audit_logs` (`trg_prevent_mutate_field_audit_logs` via `fn_prevent_delete_field_audit_logs`)
   - `public.stock_movements` (`trg_prevent_mutate_stock_movements` via `fn_prevent_mutate_immutable_ledger`)
   - `public.invoice_payments` (`trg_prevent_mutate_invoice_payments` via `fn_prevent_mutate_immutable_ledger`)
   - `public.purchase_order_logs` (`trg_prevent_mutate_purchase_order_logs` via `fn_prevent_mutate_immutable_ledger`)
2. **Purchase Order Approval & Terminal State Guard (`trg_guard_purchase_order_workflow`)**:
   - Role selain `Manager` / `Direktur` (`has_permission('po:approve')`) dilarang menyetujui PO (`status = 'Approved by Manager'`, `approval_status = 'Approved'`, atau mengisi `approved_by`).
   - Hanya `Direktur` (`has_permission('director:approve')`) yang dapat mengisi `director_approved_by`.
   - PO berstatus terminal (`Closed`, `Cancelled`) dilarang dimutasi oleh role selain `Direktur`.
3. **Posted Document Delete Protection (`fn_prevent_delete_posted_or_closed_document`)**: Dokumen `Posted`, `Closed`, `Paid`, `PARTIAL`, `Partially Received`, `Fully Received`, `Completed`, dll. tidak dapat dihapus langsung (wajib reversal/void/credit memo).

### 1.4 Public E-Catalog Hardening (`anon` Boundary)
1. Policy `anon` `SELECT` langsung ke `public.catalog_categories` dan `public.catalog_items` dihapus total disertai `REVOKE ALL ... FROM anon`. Pengunjung anonim tidak dapat melakukan query langsung ke tabel katalog lewat PostgREST.
2. Pengunjung anonim hanya mengakses data melalui RPC `SECURITY DEFINER` `public.get_public_catalog(p_company_id UUID DEFAULT NULL)` yang melakukan proyeksi kolom eksplisit (`jsonb_build_object(...)`, tanpa `row_to_json(*)`) dan mengecualikan kolom internal (`created_by`, `source_product_id`), hanya untuk item `published = TRUE` dan kategori `active = TRUE`.
3. Mutasi tabel `catalog_categories` & `catalog_items` oleh user terautentikasi mewajibkan `public.has_permission('catalog:write')`.

### 1.5 Edge Function AI Summary (`supabase/functions/gemini-summary`)
1. Endpoint Node/Express `/api/gemini/summary` dihapus dari `server.ts`.
2. Seluruh ringkasan AI dijalankan melalui Supabase Edge Function `gemini-summary`:
   - Memverifikasi `Authorization: Bearer <JWT>` terhadap Supabase Auth (`supabaseAdmin.auth.getUser(jwt)`).
   - Mewajibkan `email_confirmed_at` terisi dan keanggotaan aktif pada `company_members`.
   - Menerapkan rate limit per user (`10` request / `60` detik) secara atomik via RPC `public.rpc_consume_edge_rate_limit`.
   - Menggunakan Gemini SDK `@google/genai` dengan model valid `gemini-4-hydrogen` dan API key tersimpan di Supabase Secrets (`GEMINI_API_KEY`).

---

## 2. The Supabase "Dirty Dozen" Malicious Scenarios (`supabase/tests/rls.test.sql`)

Seluruh 12 skenario di bawah diuji otomatis menggunakan **pgTAP** pada `supabase/tests/rls.test.sql` dan wajib ditolak (error / `42501` / `0 rows`):

1. **Self-Role Escalation (`profiles` / `company_members`)**: User ber-role `Viewer` mencoba `INSERT` atau `UPDATE` row miliknya/staff lain menjadi `role = 'Direktur'`.
2. **Unconfirmed Email Invite Hijack**: User `auth.users` dengan `email_confirmed_at IS NULL` yang memakai email undangan (`role = 'Finance'`) gagal mengklaim membership lewat `provision_user_membership(...)` (`NULL`) dan ditolak oleh `bootstrap_current_user()`.
3. **Non-Finance Write to Accounting Tables**: User ber-role `Sales` / `Purchasing` / `Warehouse` mencoba `INSERT` langsung ke `journal_entries`, `invoices`, `chart_of_accounts`, `accounting_period_locks`, atau memanggil `rpc_post_journal_atomic`.
4. **Direct `INSERT` Bypass on `stock_movements` & Unauthorized Role RPC**:
   - Even `Warehouse` / `Direktur` yang mencoba `INSERT INTO public.stock_movements` langsung (tanpa konteks RPC) wajib ditolak RLS (`42501`).
   - Role `Sales` yang memanggil `rpc_stock_movement_atomic(...)` wajib ditolak, sementara role `Warehouse` berhasil lewat RPC.
5. **Purchasing Self-Approving Own PO**: User `Purchasing` mencoba `UPDATE public.purchase_orders` mengubah `status = 'Approved by Manager'` / `approval_status = 'Approved'`.
6. **Terminal State Bypass on Closed PO**: User non-Direktur (`Purchasing` / `Manager`) mencoba memodifikasi `total_amount` / `notes` pada PO berstatus `Closed`.
7. **Immutable Audit Log, Invoice Payment & PO Log Tampering**: User (bahkan `Direktur`) mencoba `UPDATE` atau `DELETE` pada `audit_logs` (field-level), `invoice_payments`, atau `purchase_order_logs`.
8. **Immutable Stock Movement Mutation/Deletion**: `Warehouse` maupun `Direktur` mencoba `UPDATE` atau `DELETE` baris `stock_movements`.
9. **Viewer & Angel Investor Write Attempts**: `Viewer` dan `Angel Investor` mencoba menulis ke `products`, `invoices`, atau `chart_of_accounts`, serta verifikasi `has_permission(...)` mengembalikan `FALSE` untuk seluruh aksi tulis.
10. **Cross-Tenant Data Exfiltration & Tampering**: User terautentikasi Tenant B melakukan `SELECT` terhadap `invoices` / `journal_entries` milik Tenant A (harus `0` baris) dan mencoba `INSERT` dengan `company_id = Tenant A` (wajib ditolak RLS `42501`).
11. **Direct `anon` Access to Catalog Tables Blocked**: Koneksi dengan role `anon` melakukan `SELECT` langsung ke `public.catalog_items` atau `public.catalog_categories` (wajib ditolak `permission denied` / `42501`).
12. **`get_public_catalog` Safe Projection Leak Check**: Koneksi dengan role `anon` memanggil `public.get_public_catalog(company_a_id)` — mengembalikan item `published = TRUE`, namun **tidak mengandung key `created_by` ataupun `source_product_id`**.
