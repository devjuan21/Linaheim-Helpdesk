# Linaheim IT Helpdesk — Supabase SQL Review, Corrected Scripts & Deployment Package

> [!IMPORTANT]
> **Live Database Untouched:** In strict compliance with your safety rules, **zero SQL statements have been executed against your live Supabase database**, no user accounts or records have been created or modified, and no `.env` values or credentials are exposed in this document. All 10 corrected SQL scripts have also been saved to [`database/supabase/`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql) and the Edge Function to [`supabase/functions/admin-provision-user/index.ts`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts).

---

## A. Review Report

### Inspection Inventory

All 10 requested SQL files in `database/supabase/` were present and inspected line-by-line in full (`0` missing files):

1. [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql)
2. [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql)
3. [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql)
4. [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql)
5. [05_verification.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/05_verification.sql)
6. [06_admin_provision_user.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql)
7. [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql)
8. [08_account_security_tests.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/08_account_security_tests.sql)
9. [run_all.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql)
10. [supabase_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/supabase_schema.sql)

Frontend integration files ([authCore.js](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js), [authService.js](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authService.js), [ticketService.js](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/ticketService.js), and [passwordTicketService.js](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/passwordTicketService.js)) were also inspected to verify exact RPC signatures, table column projections, and client flows.

---

### A.1 Verified Problems (Confirmed Defects in Inspected SQL)

| # | Filename | Relevant SQL Statement / Function | Severity | Finding & Implemented Correction |
| :--- | :--- | :--- | :--- | :--- |
| **V-01** | [run_all.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql) | `\ir 01_init_schema.sql` ... `\ir 07_fix_user_deletion_and_rbac.sql` | **Critical** | **Incompatible with Supabase Dashboard SQL Editor.** `\ir` and `\i` are `psql` CLI meta-commands and fail immediately with PostgreSQL syntax error `42601` in the web SQL Editor. **Correction:** Replaced `run_all.sql` with a 100% pure-SQL, read-only **Preflight Diagnostic & Execution Order Guide** (`Order 0`) that inspects existing tables, `tickets.id` data type, `public.profiles` triggers/function bodies, foreign keys, and deployed RPCs. |
| **V-02** | [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql) & [supabase_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/supabase_schema.sql) | `UPDATE public.profiles SET role_id = (SELECT id FROM public.roles WHERE slug = 'super_admin' LIMIT 1) WHERE role_id IS NULL;` + `LOWER(p.role) LIKE '%admin%'` | **Critical (Security)** | **Automatic privilege escalation to `super_admin`.** Any pre-existing profile row with `role_id IS NULL` was automatically promoted to `super_admin`, violating least privilege and the 4-role model. **Correction:** Changed fallback assignment to least-privilege `'end_user'`, tightened legacy string matching to exact role names/slugs, and added a `RAISE NOTICE` if zero active `super_admin` profiles exist so you can promote only your designated owner account explicitly. |
| **V-03** | [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) & [supabase_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/supabase_schema.sql) | `DROP TABLE IF EXISTS public.ticket_activity, public.ticket_attachments, public.ticket_messages, public.tickets CASCADE;` | **Critical (Data Loss)** | **Silent destructive data wipe.** If an older schema had `tickets.id` typed as `text`/`varchar`, running `01_init_schema.sql` unconditionally dropped all four ticket tables and erased existing tickets, replies, work notes, attachments, and activity logs. **Correction:** Replaced `DROP TABLE ... CASCADE` with a non-destructive preflight `DO` block that halts cleanly with `RAISE EXCEPTION` if `public.tickets.id` exists and is not `uuid`. |
| **V-04** | [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql) & [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) | `tickets_select`, `tickets_insert`, `tickets_update`, `messages_select`, `messages_insert`, `attachments_select`, `attachments_insert`, `activity_select`, `notifications_own`, `roles_read` | **High (Security)** | **Deactivated users retained live database access until JWT expiration, and non-`it_support` `assigned_to` lacked role check.** Policies checked `requester_id = auth.uid()`, `assigned_to = auth.uid()`, or `user_id = auth.uid()` without checking `public.current_user_role() IS NOT NULL` (`is_active = TRUE`). Thus a deactivated user holding an unexpired JWT could continue reading/creating tickets, replies, attachments, and notifications. Furthermore, `tickets_select` and `tickets_update` allowed `assigned_to = auth.uid()` without requiring `public.current_user_role() = 'it_support'`. **Correction:** Added `public.current_user_role() IS NOT NULL` to every operational policy and scoped `assigned_to = auth.uid()` strictly to `public.current_user_role() = 'it_support'`. |
| **V-05** | [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql) & [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) | `fn_tickets_before_insert`, `fn_tickets_before_update`, `ALTER COLUMN ticket_number SET DEFAULT ...` | **High (Security & Integrity)** | **Client ticket-number/status spoofing & workflow bypasses:** (1) `fn_tickets_before_insert` only generated `TKT-XXXXXX` when `NEW.ticket_number` was `NULL`/`''`, letting clients spoof custom `ticket_number`, `status = 'Closed'`, or `assigned_to` on `INSERT`, while `01_init_schema.sql` also attached a `nextval` column `DEFAULT` (causing double sequence increments if trigger always overwrote it). (2) `fn_tickets_before_update` allowed `end_user` to set `status = 'Resolved'` or edit core ticket metadata after creation, allowed `it_support` to edit original requester fields, and allowed closing tickets that were never `'Resolved'`. **Correction:** Dropped the column `DEFAULT` on `tickets.ticket_number`, made `fn_tickets_before_insert` unconditionally assign `'TKT-' \|\| LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0')` and force `status = 'New'` / `assigned_to = NULL` / `requester_id = auth.uid()` for non-admins, and hardened `fn_tickets_before_update` so `end_user` can only transition `'Resolved' -> 'Closed'/'Reopened'` and `OLD.status = 'Resolved'` is required before `'Closed'`. |
| **V-06** | [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql) & [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql) | `messages_insert`, `attachments_insert`, `profiles_select_own_or_staff`, `companies_admin_write`, `settings_admin_modify` | **High (Security)** | **Author spoofing & 4-role boundary gaps:** (1) `messages_insert` did not enforce `author_id = auth.uid()` and `ticket_messages` had no `BEFORE INSERT` trigger, allowing a user to spoof `author_id`, `author_name`, or `author_role`. (2) `attachments_insert` omitted `uploaded_by = auth.uid()` on staff branches. (3) `profiles_select_own_or_staff` let `it_support` read every profile in the company directory instead of requesters of assigned tickets. (4) `companies_admin_write` and `settings_admin_modify` (`FOR ALL`) allowed `admin` to modify global `'security'`/`'general'` configuration and `DELETE` company/settings rows (reserved for `super_admin`). **Correction:** Added `fn_ticket_messages_before_insert` + `author_id = auth.uid()`, enforced `uploaded_by = auth.uid()` on all `attachments_insert` branches, scoped `it_support` profile reads to assigned tickets, restricted `companies` writes to `super_admin`, and split `system_settings` into `settings_super_admin_all` vs `settings_admin_update_authorized` (`UPDATE` on `'tickets'`, `'storage'` only). |
| **V-07** | [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) | `DO` loop dropping `DELETE` triggers on `public.profiles` + duplicate re-definitions of Migration `02`/`03` objects | **High (Safety)** | **Indiscriminate `DROP TRIGGER` loop & root-cause verification:** Previous error `P0001: You are not authorized to delete this profile.` (causing HTTP `500 DELETE /auth/v1/admin/users/{id}`) was raised by a legacy `BEFORE DELETE` trigger on `public.profiles` that rejected GoTrue's internal `ON DELETE CASCADE` (`session_user = supabase_auth_admin`, `auth.uid() IS NULL`). However, `07_fix_user_deletion_and_rbac.sql` blindly dropped *every* non-internal `DELETE` trigger on `public.profiles` without checking its function body, and duplicated ~500 lines of `02`/`03`. **Correction:** `07_fix_user_deletion_and_rbac.sql` now inspects `pg_proc.prosrc` and drops **only** legacy `DELETE` triggers whose function raises `'You are not authorized to delete this profile'`, emitting a `RAISE WARNING` (without dropping) on any unrecognized trigger, while attaching `trg_profiles_before_delete` (`fn_profiles_before_delete`). |
| **V-08** | [05_verification.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/05_verification.sql) | `INSERT INTO public.tickets` inside `DO` exception-rollback block | **Medium-High** | **Permanent sequence advancement during verification.** Although `05_verification.sql` raised a rollback exception at the end of its `DO` block, PostgreSQL `SEQUENCE` `nextval('public.ticket_number_seq')` calls **never roll back**, permanently burning two ticket numbers (e.g., skipping `TKT-000001` and `TKT-000002`) every time verification ran. **Correction:** Rewrote `05_verification.sql` (`Order 7`) to be **100% read-only** (`SELECT` only, zero `INSERT`/`nextval()` calls). |
| **V-09** | [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql) | `submit_forgot_password_request`, `fn_tickets_after_update`, `SET search_path`, `REVOKE ALL FROM PUBLIC` | **Medium** | **Department overwrite bug, hardcoded actor name, and missing `PUBLIC` revokes:** (1) In `submit_forgot_password_request`, `SELECT id, department_id INTO v_user_id, v_department_id FROM public.profiles` overwrote the department looked up from `p_department_name` with `NULL` whenever the email was not yet in `profiles`. (2) `fn_tickets_after_update` logged `'System / Admin'` instead of the actual authenticated user's profile name and `actor_id`. (3) Trigger functions and `role_slug_by_id` lacked explicit `REVOKE ALL ... FROM PUBLIC`. **Correction:** Separated `v_input_dept_id` and `v_profile_dept_id` (`COALESCE(v_profile_dept_id, v_input_dept_id)`), looked up real `actor_id`/`actor_name` in `fn_tickets_after_update`, set explicit `search_path` on every function, and revoked `PUBLIC` execution across all functions. |

---

### A.2 Potential & Architectural Risks (Unsupported Internal Coupling, Indexes & Idempotency)

| # | Filename | Relevant SQL Statement / Function | Severity | Risk Explanation & Implemented Correction |
| :--- | :--- | :--- | :--- | :--- |
| **R-01** | [06_admin_provision_user.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql) & [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) | Direct `INSERT INTO auth.users`, `INSERT INTO auth.identities`, `UPDATE auth.users`, `DELETE FROM auth.sessions`, `DELETE FROM auth.users` | **High (Architectural / Supportability)** | **Unsupported direct SQL writes to internal GoTrue `auth.*` tables.** Supabase Auth owns `auth.users`, `auth.identities`, `auth.sessions`, and `auth.refresh_tokens` and may add non-nullable columns, hash formats, or internal hooks across GoTrue releases (which previously caused GoTrue `NULL` token scan `500` errors when columns like `confirmation_token` were omitted). **Correction:** Removed all direct SQL writes/deletes on `auth.*` from Migrations `06` and `07`. Replaced them with: (a) SQL RBAC authorization & profile-sync RPCs (`admin_authorize_provision`, `service_role`-only `admin_complete_user_provisioning`, `admin_set_user_active_status`, `admin_authorize_user_deletion`, `admin_stamp_deletion_audit`), and (b) the trusted [`admin-provision-user`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts) Supabase Edge Function calling `auth.admin.createUser`, `auth.admin.updateUserById`, and `auth.admin.deleteUser` with automatic compensating rollback if profile sync fails. |
| **R-02** | [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) | Foreign keys lacking supporting indexes | **Medium (Performance / Locking)** | **Sequential scans during RLS joins and `ON DELETE SET NULL`.** Twelve foreign-key/lookup columns (`profiles.role_id`, `profiles.department_id`, `profiles.company_id`, `tickets.department_id`, `tickets.subcategory_id`, `ticket_messages.author_id`, `ticket_attachments.message_id`, `ticket_attachments.uploaded_by`, `ticket_activity.actor_id`, `notifications.ticket_id`, `audit_logs(entity_type, entity_id)`, `system_settings.updated_by`) lacked indexes, risking table scans on every RLS policy check and profile deletion. **Correction:** Added `CREATE INDEX IF NOT EXISTS` for all 12 columns in `01_init_schema.sql`. |
| **R-03** | [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql) | `companies` (`ON CONFLICT (name)`) & `departments` (`company_id` `NULL` handling) | **Low-Medium (Idempotency)** | **Potential duplicate seed errors on pre-populated databases.** `companies` has two `UNIQUE` constraints (`name` and `code`), so `ON CONFLICT (name)` still failed if code `'LINA'` existed under a slightly different company display name. Also, legacy `departments` rows with `company_id IS NULL` would duplicate when seeding `company_id = LINA.id` because PostgreSQL treats `NULL` as distinct in `UNIQUE (company_id, name)`. **Correction:** Made company seed check `NOT EXISTS (... WHERE name = 'Linaheim Corporate' OR code = 'LINA')` and reconciled `company_id IS NULL` departments before `INSERT ... ON CONFLICT (company_id, name) DO NOTHING`. |
| **R-04** | [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) – [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) | Missing `BEGIN; ... COMMIT;` and preflight dependency checks | **Medium (Deployment Safety)** | **Partial migration state if pasted out of order.** Previously, pasting a migration out of order or hitting an error halfway through left earlier statements in the same file committed. **Correction:** Wrapped every mutating migration (`01`, `02`, `03`, `04`, `06`, `07`, and `supabase_schema.sql`) in explicit `BEGIN; ... COMMIT;` blocks with `DO` preflight precondition checks at the top. |

---

## B. Corrected SQL Files (Complete Contents & Execution Order)

### SQL-Only vs. Non-SQL Operations Matrix

| Execution Order | Exact Filename | Execution Layer | Database Effect | Rerun / Idempotency Verification |
| :--- | :--- | :--- | :--- | :--- |
| **Order 0** | [run_all.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql) | **SQL Editor Only** | **Read-Only** (`SELECT` only) | Verified safe to run any number of times; zero schema or row changes. |
| **Order 1** | [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) | **SQL Editor Only** | **Mutates Schema** (`BEGIN...COMMIT`) | Uses `IF NOT EXISTS` / `duplicate_object` guards; halts safely if `tickets.id` is non-UUID. |
| **Order 2** | [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql) | **SQL Editor Only** | **Mutates Functions/Triggers** (`BEGIN...COMMIT`) | Uses `CREATE OR REPLACE FUNCTION` and `DROP TRIGGER IF EXISTS` inside transaction. |
| **Order 3** | [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql) | **SQL Editor Only** | **Mutates RLS Policies** (`BEGIN...COMMIT`) | Uses `ENABLE ROW LEVEL SECURITY` and `DROP POLICY IF EXISTS` + `CREATE POLICY` atomically. |
| **Order 4** | [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql) | **SQL Editor Only** | **Mutates Reference Rows** (`BEGIN...COMMIT`) | Conflict-safe (`ON CONFLICT` / `WHERE NOT EXISTS`); backfills only `role_id IS NULL` to `'end_user'`. |
| **Order 5** | [06_admin_provision_user.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql) | **SQL Editor + Edge Function (Sec. C)** | **Mutates RPCs & Grants** (`BEGIN...COMMIT`) | SQL defines RBAC & sync RPCs cleanly; **actual `auth.users` creation requires the Edge Function in Section C**. |
| **Order 6** | [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) | **SQL Editor + Edge Function (Sec. C)** | **Mutates FKs, Triggers & RPCs** (`BEGIN...COMMIT`) | Reconciles FKs & `admin_set_user_active_status` in pure SQL; **GoTrue ban sync & permanent `auth.users` deletion require the Edge Function in Section C (or Dashboard -> Auth -> Users)**. |
| **Order 7** | [05_verification.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/05_verification.sql) | **SQL Editor Only** | **Read-Only** (`SELECT` only) | Verified 100% read-only; zero `INSERT` or `nextval()` calls. |
| **Order 8** | [08_account_security_tests.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/08_account_security_tests.sql) | **SQL Editor (Dev/Staging Only)** | **Rolls back rows, advances sequences** | Wraps all test rows in `BEGIN; ... ROLLBACK;`, **but advances `ticket_number_seq` (`nextval` is non-transactional in PostgreSQL)**. Run on dev/staging only. |
| **Reference** | [supabase_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/supabase_schema.sql) | **Consolidated Reference** | Single-file union of Orders 1–6 | **Do NOT paste if applying Orders 1–6 individually.** Kept synchronized as single-file schema reference. |

---

### Order 0 — `run_all.sql` (Read-Only Preflight Diagnostic — Paste First)

Source file: [run_all.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql)

```sql
-- =============================================================================
-- File: run_all.sql (Order 0 — Preflight Diagnostic)
--
-- Execution Order:
--   0. run_all.sql
--   1. 01_init_schema.sql
--   2. 02_functions_and_triggers.sql
--   3. 03_rls_security_policies.sql
--   4. 04_seed_data.sql
--   5. 06_admin_provision_user.sql
--   6. 07_fix_user_deletion_and_rbac.sql
--   7. 05_verification.sql
--   8. 08_account_security_tests.sql
-- =============================================================================

-- 1. Tables and ID types
SELECT
    t.table_name,
    (
        SELECT c.data_type
        FROM information_schema.columns c
        WHERE c.table_schema = 'public'
          AND c.table_name = t.table_name
          AND c.column_name = 'id'
        LIMIT 1
    ) AS id_data_type
FROM information_schema.tables t
WHERE t.table_schema = 'public'
ORDER BY t.table_name;

-- 2. Triggers on public.profiles
SELECT
    t.tgname AS trigger_name,
    p.proname AS function_name,
    CASE
        WHEN (t.tgtype & 2) = 2 THEN 'BEFORE'
        WHEN (t.tgtype & 64) = 64 THEN 'INSTEAD OF'
        ELSE 'AFTER'
    END AS timing,
    CONCAT_WS(',',
        CASE WHEN (t.tgtype & 4) = 4 THEN 'INSERT' END,
        CASE WHEN (t.tgtype & 8) = 8 THEN 'DELETE' END,
        CASE WHEN (t.tgtype & 16) = 16 THEN 'UPDATE' END
    ) AS events,
    pg_get_functiondef(t.tgfoid) AS function_definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE NOT t.tgisinternal
  AND n.nspname = 'public'
  AND c.relname = 'profiles'
ORDER BY t.tgname;

-- 3. Foreign Keys
SELECT
    n.nspname AS table_schema,
    c.relname AS table_name,
    con.conname AS constraint_name,
    att.attname AS column_name,
    NOT att.attnotnull AS is_nullable,
    fn.nspname || '.' || fc.relname AS referenced_table,
    CASE con.confdeltype
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'c' THEN 'CASCADE'
        WHEN 'n' THEN 'SET NULL'
        WHEN 'd' THEN 'SET DEFAULT'
    END AS on_delete_action
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_class fc ON fc.oid = con.confrelid
JOIN pg_namespace fn ON fn.oid = fc.relnamespace
JOIN pg_attribute att ON att.attrelid = c.oid AND att.attnum = con.conkey[1]
WHERE con.contype = 'f'
  AND (
      (fn.nspname = 'public' AND fc.relname = 'profiles')
      OR (fn.nspname = 'auth' AND fc.relname = 'users' AND n.nspname = 'public')
  )
ORDER BY n.nspname, c.relname, att.attname;

-- 4. Account Management RPCs
SELECT
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef AS is_security_definer,
    p.proconfig AS function_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'current_user_role',
      'role_slug_by_id',
      'admin_provision_user',
      'admin_authorize_provision',
      'admin_complete_user_provisioning',
      'admin_set_user_active_status',
      'admin_authorize_user_deletion',
      'admin_delete_user',
      'submit_forgot_password_request'
  )
ORDER BY p.proname;
```

---

### Order 1 — `01_init_schema.sql` (Core Tables, Enums, Sequence & Foreign-Key Indexes)

Source file: [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql)

```sql
-- =============================================================================
-- File: 01_init_schema.sql (Order 1 of 7)
-- =============================================================================

BEGIN;

-- 1. Extensions & Types
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$ BEGIN
    CREATE TYPE public.ticket_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('Low'), ('Medium'), ('High'), ('Critical')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_priority' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_priority ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.ticket_status AS ENUM ('New', 'In Progress', 'Pending', 'Resolved', 'Closed', 'Reopened');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('New'), ('In Progress'), ('Pending'), ('Resolved'), ('Closed'), ('Reopened')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_status' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_status ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.ticket_source AS ENUM ('portal', 'email', 'forgot_password', 'phone', 'walk_in', 'system');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('portal'), ('email'), ('forgot_password'), ('phone'), ('walk_in'), ('system')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_source' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_source ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'it_support', 'end_user');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('super_admin'), ('admin'), ('it_support'), ('end_user')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'app_role' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.app_role ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

-- 2. Preflight Guard
DO $$
DECLARE
    v_tickets_id_type TEXT;
    v_profiles_id_type TEXT;
BEGIN
    SELECT c.data_type
    INTO v_tickets_id_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'tickets'
      AND c.column_name = 'id';

    IF v_tickets_id_type IS NOT NULL AND v_tickets_id_type <> 'uuid' THEN
        RAISE EXCEPTION 'Migration halted safely: public.tickets.id has type "%" instead of "uuid". Back up and migrate legacy rows manually instead of dropping tables.', v_tickets_id_type;
    END IF;

    SELECT c.data_type
    INTO v_profiles_id_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'profiles'
      AND c.column_name = 'id';

    IF v_profiles_id_type IS NOT NULL AND v_profiles_id_type <> 'uuid' THEN
        RAISE EXCEPTION 'Migration halted safely: public.profiles.id has type "%" instead of "uuid".', v_profiles_id_type;
    END IF;
END $$;

-- 3. Sequence & Ticket Number Preparation
CREATE SEQUENCE IF NOT EXISTS public.ticket_number_seq START WITH 1 INCREMENT BY 1;

DO $$
DECLARE
    v_max_existing BIGINT := 0;
    v_current_seq BIGINT := 0;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'ticket_number'
    ) THEN
        SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM '^TKT-([0-9]+)$')::BIGINT), 0)
        INTO v_max_existing
        FROM public.tickets
        WHERE ticket_number ~ '^TKT-[0-9]+$';

        SELECT last_value INTO v_current_seq FROM public.ticket_number_seq;

        IF v_max_existing >= v_current_seq THEN
            PERFORM setval('public.ticket_number_seq', v_max_existing + 1, false);
        END IF;
    END IF;
END $$;

-- 4. Tables & Additive Columns
CREATE TABLE IF NOT EXISTS public.companies (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    code VARCHAR(50) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.departments (
    id SERIAL PRIMARY KEY,
    company_id INT REFERENCES public.companies(id) ON DELETE SET NULL,
    name VARCHAR(150) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_dept_company_name UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS public.roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    slug public.app_role NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    first_name VARCHAR(100) NOT NULL DEFAULT '',
    last_name VARCHAR(100) NOT NULL DEFAULT '',
    phone_number VARCHAR(50),
    role_id INT REFERENCES public.roles(id),
    company_id INT REFERENCES public.companies(id) ON DELETE SET NULL,
    department_id INT REFERENCES public.departments(id) ON DELETE SET NULL,
    avatar_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS first_name VARCHAR(100) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_name VARCHAR(100) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_id INT REFERENCES public.roles(id);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_id INT REFERENCES public.companies(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department_id INT REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.ticket_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ticket_subcategories (
    id SERIAL PRIMARY KEY,
    category_id INT NOT NULL REFERENCES public.ticket_categories(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_cat_subcat UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS public.tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number VARCHAR(30) NOT NULL UNIQUE,
    requester_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    requester_name VARCHAR(150) NOT NULL,
    requester_email VARCHAR(255) NOT NULL,
    department_id INT REFERENCES public.departments(id) ON DELETE SET NULL,
    category_id INT NOT NULL REFERENCES public.ticket_categories(id),
    subcategory_id INT NOT NULL REFERENCES public.ticket_subcategories(id),
    subject VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    priority public.ticket_priority NOT NULL DEFAULT 'Medium',
    status public.ticket_status NOT NULL DEFAULT 'New',
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    request_source public.ticket_source NOT NULL DEFAULT 'portal',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ
);

ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS ticket_number VARCHAR(30);
ALTER TABLE public.tickets ALTER COLUMN ticket_number DROP DEFAULT;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS requester_name VARCHAR(150);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS requester_email VARCHAR(255);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS department_id INT REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS category_id INT REFERENCES public.ticket_categories(id);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS subcategory_id INT REFERENCES public.ticket_subcategories(id);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS subject VARCHAR(255);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS priority public.ticket_priority DEFAULT 'Medium';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS status public.ticket_status DEFAULT 'New';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS request_source public.ticket_source NOT NULL DEFAULT 'portal';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.ticket_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    author_name VARCHAR(150) NOT NULL,
    author_role VARCHAR(50) NOT NULL DEFAULT 'End User',
    body TEXT NOT NULL,
    is_internal BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS author_role VARCHAR(50) DEFAULT 'End User';
ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS body TEXT;
ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.ticket_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    message_id UUID REFERENCES public.ticket_messages(id) ON DELETE SET NULL,
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    storage_path TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS message_id UUID REFERENCES public.ticket_messages(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS file_name VARCHAR(255);
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS mime_type VARCHAR(100);
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS storage_path TEXT;

CREATE TABLE IF NOT EXISTS public.ticket_activity (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name VARCHAR(150) NOT NULL,
    activity_type VARCHAR(50) NOT NULL,
    old_value VARCHAR(255),
    new_value VARCHAR(255),
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS actor_name VARCHAR(150);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS activity_type VARCHAR(50);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS old_value VARCHAR(255);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS new_value VARCHAR(255);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS description TEXT;

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) NOT NULL DEFAULT 'info',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title VARCHAR(255);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS type VARCHAR(50) DEFAULT 'info';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100),
    ip_address VARCHAR(45),
    user_agent TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS action VARCHAR(100);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_id VARCHAR(100);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS ip_address VARCHAR(45);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS details JSONB;

CREATE TABLE IF NOT EXISTS public.system_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    setting_group VARCHAR(50) NOT NULL DEFAULT 'general',
    description TEXT,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS setting_value TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS setting_group VARCHAR(50) DEFAULT 'general';
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 5. Data Normalization & Backfill
DO $$
DECLARE
    r RECORD;
    v_new_num VARCHAR(30);
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'name'
    ) THEN
        UPDATE public.profiles
        SET first_name = TRIM(name)
        WHERE (first_name IS NULL OR first_name = '')
          AND name IS NOT NULL
          AND TRIM(name) <> '';
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'surname'
    ) THEN
        UPDATE public.profiles
        SET last_name = TRIM(surname)
        WHERE (last_name IS NULL OR last_name = '')
          AND surname IS NOT NULL
          AND TRIM(surname) <> '';
    END IF;

    UPDATE public.profiles SET first_name = '' WHERE first_name IS NULL;
    UPDATE public.profiles SET last_name = '' WHERE last_name IS NULL;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'title'
    ) THEN
        UPDATE public.tickets
        SET subject = TRIM(title)
        WHERE (subject IS NULL OR subject = '')
          AND title IS NOT NULL
          AND TRIM(title) <> '';
    END IF;

    UPDATE public.tickets SET subject = '(No Subject)' WHERE subject IS NULL OR TRIM(subject) = '';
    UPDATE public.tickets SET description = '(No Description)' WHERE description IS NULL OR TRIM(description) = '';
    UPDATE public.tickets SET requester_name = 'Unknown Requester' WHERE requester_name IS NULL OR TRIM(requester_name) = '';
    UPDATE public.tickets SET requester_email = 'unknown@example.invalid' WHERE requester_email IS NULL OR TRIM(requester_email) = '';

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'ticket_number'
    ) THEN
        UPDATE public.tickets
        SET ticket_number = 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0')
        WHERE ticket_number IS NULL OR TRIM(ticket_number) = '';

        FOR r IN
            SELECT id
            FROM (
                SELECT id,
                       ROW_NUMBER() OVER (PARTITION BY ticket_number ORDER BY created_at ASC, id ASC) AS rn
                FROM public.tickets
            ) sub
            WHERE sub.rn > 1
        LOOP
            v_new_num := 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
            UPDATE public.tickets SET ticket_number = v_new_num WHERE id = r.id;
        END LOOP;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ticket_messages' AND column_name = 'content'
    ) THEN
        UPDATE public.ticket_messages
        SET body = TRIM(content)
        WHERE (body IS NULL OR body = '')
          AND content IS NOT NULL
          AND TRIM(content) <> '';
    END IF;

    UPDATE public.ticket_messages SET body = '(No message body)' WHERE body IS NULL OR TRIM(body) = '';
    UPDATE public.ticket_messages SET author_name = 'User' WHERE author_name IS NULL OR TRIM(author_name) = '';
    UPDATE public.ticket_messages SET author_role = 'End User' WHERE author_role IS NULL OR TRIM(author_role) = '';

    UPDATE public.ticket_attachments SET file_name = 'attachment' WHERE file_name IS NULL OR TRIM(file_name) = '';
    UPDATE public.ticket_attachments SET file_size_bytes = 0 WHERE file_size_bytes IS NULL;
    UPDATE public.ticket_attachments SET mime_type = 'application/octet-stream' WHERE mime_type IS NULL OR TRIM(mime_type) = '';
    UPDATE public.ticket_attachments SET storage_path = '' WHERE storage_path IS NULL;

    UPDATE public.ticket_activity SET actor_name = 'System' WHERE actor_name IS NULL OR TRIM(actor_name) = '';
    UPDATE public.ticket_activity SET activity_type = 'general' WHERE activity_type IS NULL OR TRIM(activity_type) = '';
    UPDATE public.ticket_activity SET description = '' WHERE description IS NULL;

    UPDATE public.notifications SET title = 'Notification' WHERE title IS NULL OR TRIM(title) = '';
    UPDATE public.notifications SET message = '' WHERE message IS NULL;

    UPDATE public.audit_logs SET action = 'unknown' WHERE action IS NULL OR TRIM(action) = '';
    UPDATE public.audit_logs SET entity_type = 'unknown' WHERE entity_type IS NULL OR TRIM(entity_type) = '';

    UPDATE public.system_settings SET setting_value = '' WHERE setting_value IS NULL;
END $$;

-- 6. Constraints & Nullability
ALTER TABLE public.profiles ALTER COLUMN first_name SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN last_name SET NOT NULL;

ALTER TABLE public.tickets ALTER COLUMN ticket_number SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN subject SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN description SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN requester_name SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN requester_email SET NOT NULL;

ALTER TABLE public.ticket_messages ALTER COLUMN body SET NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_name SET NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_role SET NOT NULL;

ALTER TABLE public.ticket_attachments ALTER COLUMN file_name SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN file_size_bytes SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN mime_type SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN storage_path SET NOT NULL;

ALTER TABLE public.ticket_activity ALTER COLUMN actor_name SET NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN activity_type SET NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN description SET NOT NULL;

ALTER TABLE public.notifications ALTER COLUMN title SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN message SET NOT NULL;

ALTER TABLE public.audit_logs ALTER COLUMN action SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN entity_type SET NOT NULL;

ALTER TABLE public.system_settings ALTER COLUMN setting_value SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_tickets_ticket_number ON public.tickets(ticket_number);

-- 7. Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role_id);
CREATE INDEX IF NOT EXISTS idx_profiles_department ON public.profiles(department_id);
CREATE INDEX IF NOT EXISTS idx_profiles_company ON public.profiles(company_id);
CREATE INDEX IF NOT EXISTS idx_tickets_number ON public.tickets(ticket_number);
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON public.tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned ON public.tickets(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tickets_department ON public.tickets(department_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON public.tickets(created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_category ON public.tickets(category_id, subcategory_id);
CREATE INDEX IF NOT EXISTS idx_tickets_subcategory ON public.tickets(subcategory_id);
CREATE INDEX IF NOT EXISTS idx_messages_ticket ON public.ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS idx_messages_author ON public.ticket_messages(author_id);
CREATE INDEX IF NOT EXISTS idx_messages_internal ON public.ticket_messages(is_internal);
CREATE INDEX IF NOT EXISTS idx_attachments_ticket ON public.ticket_attachments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_attachments_message ON public.ticket_attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_attachments_uploaded_by ON public.ticket_attachments(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_activity_ticket ON public.ticket_activity(ticket_id);
CREATE INDEX IF NOT EXISTS idx_activity_actor ON public.ticket_activity(actor_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_ticket ON public.notifications(ticket_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by ON public.system_settings(updated_by);

COMMIT;
```

---

### Order 2 — `02_functions_and_triggers.sql` (4-Role RBAC Helpers, Workflow Triggers & Password-Reset RPC)

Source file: [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql)

```sql
-- =============================================================================
-- File: 02_functions_and_triggers.sql (Order 2 of 7)
-- =============================================================================

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.tickets') IS NULL
       OR to_regclass('public.ticket_messages') IS NULL
       OR to_regclass('public.ticket_activity') IS NULL
       OR to_regclass('public.audit_logs') IS NULL
       OR to_regclass('public.ticket_number_seq') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Core schema objects missing. Apply 01_init_schema.sql first.';
    END IF;
END $$;

-- 1. Role Lookup Helpers
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT r.slug
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.role_slug_by_id(p_role_id INT)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT slug
    FROM public.roles
    WHERE id = p_role_id
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, anon, service_role;

REVOKE ALL ON FUNCTION public.role_slug_by_id(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_slug_by_id(INT) TO authenticated, service_role;

-- 2. Profile Triggers
CREATE OR REPLACE FUNCTION public.fn_profiles_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_old_target_role public.app_role;
    v_new_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Profile ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF v_is_trusted_service OR current_setting('app.provisioning_user_id', true) = NEW.id::TEXT THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
            USING ERRCODE = '42501';
    END IF;

    v_old_target_role := public.role_slug_by_id(OLD.role_id);
    v_new_target_role := public.role_slug_by_id(NEW.role_id);

    IF LOWER(NEW.email) <> LOWER(OLD.email) AND v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'Unauthorized: Corporate email address can only be changed by a Super Admin.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Unauthorized: Users cannot change or elevate their own role'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can change user roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_new_target_role = 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Cannot promote accounts to Super Admin via standard profile management'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND (
            v_old_target_role NOT IN ('it_support', 'end_user')
            OR v_new_target_role NOT IN ('it_support', 'end_user')
        ) THEN
            RAISE EXCEPTION 'Forbidden: Admins can only manage IT Support and End-User roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_old_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
            SELECT COUNT(*) INTO v_remaining_super_admins
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'super_admin'
              AND p.is_active = TRUE
              AND p.id <> OLD.id;

            IF v_remaining_super_admins < 1 THEN
                RAISE EXCEPTION 'Forbidden: Cannot demote the last active Super Admin account.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF (NEW.is_active IS DISTINCT FROM OLD.is_active)
       OR (NEW.department_id IS DISTINCT FROM OLD.department_id)
       OR (NEW.company_id IS DISTINCT FROM OLD.company_id) THEN

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can modify account status or directory assignment'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND v_old_target_role NOT IN ('it_support', 'end_user') THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin directory settings or status'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.is_active = FALSE AND OLD.is_active = TRUE THEN
            IF OLD.id = v_caller_id THEN
                RAISE EXCEPTION 'Forbidden: You cannot deactivate your own active account.'
                    USING ERRCODE = '42501';
            END IF;

            IF v_old_target_role = 'super_admin' THEN
                SELECT COUNT(*) INTO v_remaining_super_admins
                FROM public.profiles p
                JOIN public.roles r ON r.id = p.role_id
                WHERE r.slug = 'super_admin'
                  AND p.is_active = TRUE
                  AND p.id <> OLD.id;

                IF v_remaining_super_admins < 1 THEN
                    RAISE EXCEPTION 'Forbidden: Cannot deactivate the last active Super Admin account.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_update ON public.profiles;
CREATE TRIGGER trg_profiles_before_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_update();

CREATE OR REPLACE FUNCTION public.fn_profiles_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID;
BEGIN
    IF current_setting('app.skip_profile_update_audit', true) = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT id INTO v_actor_id FROM public.profiles WHERE id = auth.uid();

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            'role_changed',
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'old_role', public.role_slug_by_id(OLD.role_id)::TEXT,
                'new_role', public.role_slug_by_id(NEW.role_id)::TEXT
            )
        );
    END IF;

    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            CASE WHEN NEW.is_active THEN 'account_reactivated' ELSE 'account_deactivated' END,
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'role', public.role_slug_by_id(NEW.role_id)::TEXT,
                'is_active', NEW.is_active,
                'reason', NULLIF(current_setting('app.audit_reason', true), '')
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_after_update ON public.profiles;
CREATE TRIGGER trg_profiles_after_update
AFTER UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_after_update();

CREATE OR REPLACE FUNCTION public.fn_profiles_before_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
    v_actor_profile_id UUID := NULL;
BEGIN
    v_target_role := public.role_slug_by_id(OLD.role_id);

    IF v_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> OLD.id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service THEN
        IF v_caller_id IS NULL THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
                USING ERRCODE = 'P0001';
        END IF;

        v_caller_role := public.current_user_role();

        IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF current_setting('app.authorized_auth_delete', true) IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'Direct profile deletion is prohibited to prevent orphaned Auth accounts. Use the Supabase Auth Admin API deletion workflow.'
                USING ERRCODE = 'P0001';
        END IF;

        SELECT id INTO v_actor_profile_id
        FROM public.profiles
        WHERE id = v_caller_id
          AND id <> OLD.id;
    ELSE
        BEGIN
            IF NULLIF(current_setting('app.audit_actor_id', true), '') IS NOT NULL THEN
                SELECT id INTO v_actor_profile_id
                FROM public.profiles
                WHERE id = NULLIF(current_setting('app.audit_actor_id', true), '')::UUID
                  AND id <> OLD.id;
            END IF;
        EXCEPTION
            WHEN invalid_text_representation THEN
                v_actor_profile_id := NULL;
        END;
    END IF;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_actor_profile_id,
        'account_deleted',
        'profiles',
        OLD.id::TEXT,
        jsonb_build_object(
            'email', OLD.email,
            'first_name', OLD.first_name,
            'last_name', OLD.last_name,
            'deleted_role', v_target_role::TEXT,
            'was_active', OLD.is_active,
            'deleted_by_role', COALESCE(v_caller_role::TEXT, session_user),
            'reason', NULLIF(current_setting('app.audit_reason', true), '')
        )
    );

    RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_before_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

-- 3. Ticket Triggers
CREATE OR REPLACE FUNCTION public.fn_tickets_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_valid_count
    FROM public.ticket_subcategories
    WHERE id = NEW.subcategory_id
      AND category_id = NEW.category_id;

    IF v_valid_count = 0 THEN
        RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
            USING ERRCODE = '22023';
    END IF;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service
       AND current_setting('app.system_ticket_insert', true) IS DISTINCT FROM 'true' THEN
        v_role := public.current_user_role();
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to create tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role NOT IN ('super_admin', 'admin') THEN
            NEW.requester_id := auth.uid();
            NEW.status := 'New';
            NEW.assigned_to := NULL;
            NEW.resolved_at := NULL;
            NEW.closed_at := NULL;
            NEW.request_source := 'portal';
        END IF;
    END IF;

    NEW.ticket_number := 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
    NEW.created_at := NOW();
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_insert ON public.tickets;
CREATE TRIGGER trg_tickets_before_insert
BEFORE INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Ticket ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.ticket_number <> OLD.ticket_number THEN
        RAISE EXCEPTION 'Ticket numbers are immutable and cannot be changed'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    v_role := public.current_user_role();

    IF NOT v_is_trusted_service THEN
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.priority <> OLD.priority
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can adjust ticket priority after creation'
                USING ERRCODE = '42501';
        END IF;

        IF v_role = 'end_user' THEN
            IF OLD.requester_id IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: End-Users can only update their own tickets.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.category_id <> OLD.category_id
               OR NEW.subcategory_id <> OLD.subcategory_id
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: End-Users cannot modify submitted ticket metadata directly; add a public reply instead.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.status <> OLD.status THEN
                IF NOT (OLD.status = 'Resolved' AND NEW.status IN ('Closed', 'Reopened')) THEN
                    RAISE EXCEPTION 'End-Users may only confirm closure or reopen a ticket that is currently Resolved.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;

        IF v_role = 'it_support' THEN
            IF OLD.assigned_to IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: IT Support can only update tickets assigned to them.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot modify original requester submission fields.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF NEW.category_id <> OLD.category_id OR NEW.subcategory_id <> OLD.subcategory_id THEN
        SELECT COUNT(*) INTO v_valid_count
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id
          AND category_id = NEW.category_id;

        IF v_valid_count = 0 THEN
            RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        NEW.resolved_at := NOW();
    END IF;

    IF (OLD.status = 'Resolved' OR OLD.status = 'Closed')
       AND (NEW.status = 'In Progress' OR NEW.status = 'Reopened') THEN
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
    END IF;

    IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly close tickets. End-User confirmation of resolution is required.'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be Resolved before it can be Closed.'
                USING ERRCODE = '42501';
        END IF;

        NEW.closed_at := NOW();
        IF NEW.resolved_at IS NULL THEN
            NEW.resolved_at := NOW();
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_update ON public.tickets;
CREATE TRIGGER trg_tickets_before_update
BEFORE UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_update();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        old_value,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.id,
        NEW.requester_id,
        NEW.requester_name,
        'created',
        NULL,
        NEW.status::TEXT,
        'Ticket submitted via ' || NEW.request_source::TEXT || '. Initial Priority: ' || NEW.priority::TEXT,
        NEW.created_at
    );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_insert ON public.tickets;
CREATE TRIGGER trg_tickets_after_insert
AFTER INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := NULL;
    v_actor_name VARCHAR(150) := 'System';
BEGIN
    IF auth.uid() IS NOT NULL THEN
        SELECT p.id, LEFT(TRIM(p.first_name || ' ' || p.last_name), 150)
        INTO v_actor_id, v_actor_name
        FROM public.profiles p
        WHERE p.id = auth.uid();

        v_actor_name := COALESCE(NULLIF(v_actor_name, ''), 'Authenticated User');
    END IF;

    IF NEW.status <> OLD.status THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'status_changed',
            OLD.status::TEXT,
            NEW.status::TEXT,
            'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"',
            NOW()
        );
    END IF;

    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'assigned',
            OLD.assigned_to::TEXT,
            NEW.assigned_to::TEXT,
            CASE WHEN NEW.assigned_to IS NOT NULL THEN 'Ticket assigned to technician.' ELSE 'Ticket unassigned.' END,
            NOW()
        );
    END IF;

    IF NEW.priority <> OLD.priority THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'priority_changed',
            OLD.priority::TEXT,
            NEW.priority::TEXT,
            'Priority changed from "' || OLD.priority::TEXT || '" to "' || NEW.priority::TEXT || '"',
            NOW()
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_update ON public.tickets;
CREATE TRIGGER trg_tickets_after_update
AFTER UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_update();

-- 4. Ticket Message Triggers
CREATE OR REPLACE FUNCTION public.fn_ticket_messages_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_profile_name TEXT;
    v_role_name VARCHAR(50);
    v_role_slug public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.body IS NULL OR TRIM(NEW.body) = '' THEN
        RAISE EXCEPTION 'Message body cannot be empty.'
            USING ERRCODE = '22023';
    END IF;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service THEN
        SELECT
            TRIM(p.first_name || ' ' || p.last_name),
            r.name,
            r.slug
        INTO v_profile_name, v_role_name, v_role_slug
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE p.id = v_caller_id
          AND p.is_active = TRUE
        LIMIT 1;

        IF v_role_slug IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to post messages.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role_slug = 'end_user' AND NEW.is_internal = TRUE THEN
            RAISE EXCEPTION 'Unauthorized: End-Users cannot create private internal work notes.'
                USING ERRCODE = '42501';
        END IF;

        NEW.author_id := v_caller_id;
        NEW.author_name := LEFT(COALESCE(NULLIF(v_profile_name, ''), 'User'), 150);
        NEW.author_role := COALESCE(v_role_name, 'End User');
    END IF;

    NEW.created_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_before_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_before_insert
BEFORE INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_before_insert();

CREATE OR REPLACE FUNCTION public.fn_ticket_messages_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.tickets
    SET updated_at = NOW()
    WHERE id = NEW.ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.ticket_id,
        NEW.author_id,
        NEW.author_name,
        'comment_added',
        CASE WHEN NEW.is_internal THEN 'internal_note' ELSE 'public_reply' END,
        CASE WHEN NEW.is_internal THEN 'Private internal work note added by technician.' ELSE 'Public reply added to conversation.' END,
        NOW()
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_after_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_after_insert
AFTER INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_after_insert();

-- 5. Forgot Password Request RPC
CREATE OR REPLACE FUNCTION public.submit_forgot_password_request(
    p_full_name TEXT,
    p_email TEXT,
    p_department_name TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
    ticket_id UUID,
    ticket_number VARCHAR(30)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_category_id INT;
    v_subcategory_id INT;
    v_input_dept_id INT := NULL;
    v_profile_dept_id INT := NULL;
    v_user_id UUID := NULL;
    v_ticket_id UUID;
    v_ticket_number VARCHAR(30);
    v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 1000);
BEGIN
    IF v_clean_name = '' OR LENGTH(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'Full Name is required (max 150 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Valid company email address is required'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_category_id
    FROM public.ticket_categories
    WHERE name = 'Account/Access'
    LIMIT 1;

    SELECT id INTO v_subcategory_id
    FROM public.ticket_subcategories
    WHERE category_id = v_category_id
      AND name = 'Password or Login Issue'
    LIMIT 1;

    IF v_category_id IS NULL OR v_subcategory_id IS NULL THEN
        SELECT s.category_id, s.id INTO v_category_id, v_subcategory_id
        FROM public.ticket_subcategories s
        ORDER BY s.id
        LIMIT 1;
    END IF;

    IF p_department_name IS NOT NULL AND TRIM(p_department_name) <> '' THEN
        SELECT id INTO v_input_dept_id
        FROM public.departments
        WHERE LOWER(name) = LOWER(TRIM(p_department_name))
          AND is_active = TRUE
        LIMIT 1;
    END IF;

    SELECT id, department_id
    INTO v_user_id, v_profile_dept_id
    FROM public.profiles
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

    PERFORM set_config('app.system_ticket_insert', 'true', true);

    INSERT INTO public.tickets (
        requester_id,
        requester_name,
        requester_email,
        department_id,
        category_id,
        subcategory_id,
        subject,
        description,
        priority,
        status,
        request_source
    ) VALUES (
        v_user_id,
        v_clean_name,
        v_clean_email,
        COALESCE(v_profile_dept_id, v_input_dept_id),
        v_category_id,
        v_subcategory_id,
        'Password Change Request',
        CASE
            WHEN v_clean_reason <> ''
            THEN 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Reason: ' || v_clean_reason
            ELSE 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Identity verification required.'
        END,
        'Medium',
        'New',
        'forgot_password'
    )
    RETURNING id, public.tickets.ticket_number INTO v_ticket_id, v_ticket_number;

    PERFORM set_config('app.system_ticket_insert', '', true);

    RETURN QUERY SELECT v_ticket_id, v_ticket_number;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

COMMIT;
```

---

### Order 3 — `03_rls_security_policies.sql` (Active-Profile Enforced Row-Level Security Policies)

Source file: [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql)

```sql
-- =============================================================================
-- File: 03_rls_security_policies.sql (Order 3 of 7)
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regprocedure('public.current_user_role()') IS NULL
       OR to_regprocedure('public.role_slug_by_id(integer)') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Role helper functions missing. Apply 02_functions_and_triggers.sql first.';
    END IF;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- 1. Profiles
DROP POLICY IF EXISTS "profiles_select_own_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_own_or_staff"
ON public.profiles FOR SELECT
TO authenticated
USING (
    id = auth.uid()
    OR public.current_user_role() IN ('super_admin', 'admin')
    OR (
        public.current_user_role() = 'it_support'
        AND EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.assigned_to = auth.uid()
              AND t.requester_id = profiles.id
        )
    )
);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
ON public.profiles FOR UPDATE
TO authenticated
USING (id = auth.uid() AND is_active = TRUE)
WITH CHECK (id = auth.uid() AND is_active = TRUE);

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_insert" ON public.profiles;
CREATE POLICY "profiles_admin_insert"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (
    (
        public.current_user_role() = 'super_admin'
        AND public.role_slug_by_id(role_id) IN ('admin', 'it_support', 'end_user')
    )
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

-- 2. Companies & Departments
DROP POLICY IF EXISTS "companies_read" ON public.companies;
CREATE POLICY "companies_read"
ON public.companies FOR SELECT
TO authenticated, anon
USING (TRUE);

DROP POLICY IF EXISTS "companies_admin_write" ON public.companies;
DROP POLICY IF EXISTS "companies_super_admin_write" ON public.companies;
CREATE POLICY "companies_super_admin_write"
ON public.companies FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

DROP POLICY IF EXISTS "departments_read_all" ON public.departments;
CREATE POLICY "departments_read_all"
ON public.departments FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "departments_admin_write" ON public.departments;
CREATE POLICY "departments_admin_write"
ON public.departments FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 3. Roles
DROP POLICY IF EXISTS "roles_read" ON public.roles;
CREATE POLICY "roles_read"
ON public.roles FOR SELECT
TO authenticated
USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "roles_super_admin_write" ON public.roles;
CREATE POLICY "roles_super_admin_write"
ON public.roles FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

-- 4. Categories & Subcategories
DROP POLICY IF EXISTS "categories_read_all" ON public.ticket_categories;
CREATE POLICY "categories_read_all"
ON public.ticket_categories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "categories_admin_write" ON public.ticket_categories;
CREATE POLICY "categories_admin_write"
ON public.ticket_categories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_read_all" ON public.ticket_subcategories;
CREATE POLICY "subcategories_read_all"
ON public.ticket_subcategories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_admin_write" ON public.ticket_subcategories;
CREATE POLICY "subcategories_admin_write"
ON public.ticket_subcategories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 5. Tickets
DROP POLICY IF EXISTS "tickets_select" ON public.tickets;
CREATE POLICY "tickets_select"
ON public.tickets FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_insert" ON public.tickets;
CREATE POLICY "tickets_insert"
ON public.tickets FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_update" ON public.tickets;
CREATE POLICY "tickets_update"
ON public.tickets FOR UPDATE
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
)
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 6. Ticket Messages
DROP POLICY IF EXISTS "messages_select" ON public.ticket_messages;
CREATE POLICY "messages_select"
ON public.ticket_messages FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "messages_insert" ON public.ticket_messages;
CREATE POLICY "messages_insert"
ON public.ticket_messages FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND author_id = auth.uid()
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 7. Ticket Attachments
DROP POLICY IF EXISTS "attachments_select" ON public.ticket_attachments;
CREATE POLICY "attachments_select"
ON public.ticket_attachments FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "attachments_insert" ON public.ticket_attachments;
CREATE POLICY "attachments_insert"
ON public.ticket_attachments FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND uploaded_by = auth.uid()
    AND (
        message_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.ticket_messages m
            WHERE m.id = ticket_attachments.message_id
              AND m.ticket_id = ticket_attachments.ticket_id
        )
    )
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 8. Ticket Activity
DROP POLICY IF EXISTS "activity_select" ON public.ticket_activity;
CREATE POLICY "activity_select"
ON public.ticket_activity FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_activity.ticket_id
              AND t.requester_id = auth.uid()
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_activity.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 9. Notifications
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own"
ON public.notifications FOR ALL
TO authenticated
USING (public.current_user_role() IS NOT NULL AND user_id = auth.uid())
WITH CHECK (public.current_user_role() IS NOT NULL AND user_id = auth.uid());

-- 10. Audit Logs
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'));

-- 11. System Settings
DROP POLICY IF EXISTS "settings_read" ON public.system_settings;
CREATE POLICY "settings_read"
ON public.system_settings FOR SELECT
TO authenticated, anon
USING (is_public = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "settings_admin_modify" ON public.system_settings;
DROP POLICY IF EXISTS "settings_super_admin_all" ON public.system_settings;
DROP POLICY IF EXISTS "settings_admin_update_authorized" ON public.system_settings;

CREATE POLICY "settings_super_admin_all"
ON public.system_settings FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

CREATE POLICY "settings_admin_update_authorized"
ON public.system_settings FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
)
WITH CHECK (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
);

COMMIT;
```

---

### Order 4 — `04_seed_data.sql` (Canonical Roles, Companies, Departments, Categories & Least-Privilege Backfill)

Source file: [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql)

```sql
-- =============================================================================
-- File: 04_seed_data.sql (Order 4 of 7)
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.roles') IS NULL
       OR to_regclass('public.companies') IS NULL
       OR to_regclass('public.departments') IS NULL
       OR to_regclass('public.ticket_categories') IS NULL
       OR to_regclass('public.ticket_subcategories') IS NULL
       OR to_regclass('public.system_settings') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Reference tables missing. Apply 01_init_schema.sql first.';
    END IF;
END $$;

-- 1. Roles
INSERT INTO public.roles (name, slug, description) VALUES
('Super Admin', 'super_admin', 'Full system access, global configuration, and security management.'),
('Admin', 'admin', 'Account workflows, category administration, and analytics.'),
('IT Support', 'it_support', 'Ticket resolution, progress updates, and internal work notes.'),
('End User', 'end_user', 'Creates tickets, tracks status, and responds via public replies.')
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description;

-- 2. Companies & Departments
INSERT INTO public.companies (name, code)
SELECT 'Linaheim Corporate', 'LINA'
WHERE NOT EXISTS (
    SELECT 1 FROM public.companies
    WHERE name = 'Linaheim Corporate' OR code = 'LINA'
);

UPDATE public.departments
SET name = 'Learning & Development'
WHERE name = 'Learning in Development';

UPDATE public.departments d
SET company_id = c.id
FROM public.companies c
WHERE c.code = 'LINA'
  AND d.company_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.departments d2
      WHERE d2.company_id = c.id AND LOWER(d2.name) = LOWER(d.name)
  );

INSERT INTO public.departments (company_id, name, is_active)
SELECT c.id, dept.name, TRUE
FROM (
  SELECT 'HR' AS name
  UNION ALL SELECT 'IT'
  UNION ALL SELECT 'Payroll'
  UNION ALL SELECT 'Learning & Development'
  UNION ALL SELECT 'Legal'
  UNION ALL SELECT 'Procurement'
  UNION ALL SELECT 'Property'
  UNION ALL SELECT 'Finance'
) AS dept
CROSS JOIN public.companies c
WHERE c.code = 'LINA'
ON CONFLICT (company_id, name) DO NOTHING;

-- 3. Categories & Subcategories
INSERT INTO public.ticket_categories (name, description, display_order, is_active) VALUES
('Hardware', 'Issues involving desktop PCs, laptops, peripherals, and physical devices.', 1, TRUE),
('Software', 'Application errors, crashes, installs, and software configuration.', 2, TRUE),
('Network/Internet', 'Connectivity, Wi-Fi, VPN, and corporate network access.', 3, TRUE),
('Email/Outlook', 'Mailbox access, sending/receiving faults, and Outlook client issues.', 4, TRUE),
('Account/Access', 'User accounts, permissions, password requests, and credentials.', 5, TRUE),
('Printer', 'Network and local printing devices, paper jams, and print quality.', 6, TRUE),
('System/Application', 'Core enterprise portals, ERP, and internal line-of-business systems.', 7, TRUE),
('Other', 'General IT inquiries, consultations, and miscellaneous assistance.', 8, TRUE)
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, display_order = EXCLUDED.display_order;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Computer Won''t Turn On', 1 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Slow Computer', 2 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Keyboard or Mouse Issue', 3 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Monitor Issue', 4 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Other Hardware Issue', 5 FROM public.ticket_categories WHERE name = 'Hardware'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Application Error', 1 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Software Installation', 2 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Application Not Responding', 3 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Software Update', 4 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Other Software Issue', 5 FROM public.ticket_categories WHERE name = 'Software'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'No Internet Connection', 1 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Slow Internet', 2 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Wi-Fi Connection', 3 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Network Access', 4 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Other Network Issue', 5 FROM public.ticket_categories WHERE name = 'Network/Internet'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Cannot Send Email', 1 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Cannot Receive Email', 2 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Outlook Won''t Open', 3 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Email Account Access', 4 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Other Email Issue', 5 FROM public.ticket_categories WHERE name = 'Email/Outlook'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Password or Login Issue', 1 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Account Locked', 2 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Access Permission', 3 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'New System Access', 4 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Other Account Issue', 5 FROM public.ticket_categories WHERE name = 'Account/Access'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Printer Offline', 1 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Paper Jam', 2 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Nothing Prints', 3 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Poor Print Quality', 4 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Other Printer Issue', 5 FROM public.ticket_categories WHERE name = 'Printer'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'System Error', 1 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Application Access', 2 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'System Performance', 3 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Unexpected Behavior', 4 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Other System Issue', 5 FROM public.ticket_categories WHERE name = 'System/Application'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'General IT Issue', 1 FROM public.ticket_categories WHERE name = 'Other'
ON CONFLICT (category_id, name) DO NOTHING;

-- 4. System Settings
INSERT INTO public.system_settings (setting_key, setting_value, setting_group, description, is_public) VALUES
('organization_name', 'Linaheim Corporate', 'general', 'Company display title in headers and emails.', TRUE),
('helpdesk_contact_email', 'it-support@linaheim.com', 'general', 'Public IT contact email address.', TRUE),
('ticket_auto_assignment', 'false', 'tickets', 'Automatically route tickets to available technicians.', FALSE),
('max_file_upload_mb', '10', 'storage', 'Maximum file attachment size limit in Megabytes.', TRUE),
('allowed_mime_types', 'image/png,image/jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'storage', 'Allowed file upload formats.', TRUE),
('session_timeout_minutes', '60', 'security', 'Inactivity duration before automatic sign out.', FALSE)
ON CONFLICT (setting_key) DO UPDATE SET description = EXCLUDED.description;

-- 5. Profiles Role Backfill
DO $$
DECLARE
    v_active_sa_count INT;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role'
    ) THEN
        UPDATE public.profiles p
        SET role_id = r.id
        FROM public.roles r
        WHERE p.role_id IS NULL
          AND (
              LOWER(p.role) = LOWER(r.slug::TEXT)
              OR LOWER(p.role) = LOWER(r.name)
          );
    END IF;

    UPDATE public.profiles
    SET role_id = (SELECT id FROM public.roles WHERE slug = 'end_user' LIMIT 1)
    WHERE role_id IS NULL;

    SELECT COUNT(*) INTO v_active_sa_count
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE r.slug = 'super_admin' AND p.is_active = TRUE;

    IF v_active_sa_count = 0 THEN
        RAISE NOTICE 'No active super_admin profile exists yet. Promote your single designated owner account explicitly in SQL Editor via UPDATE public.profiles SET role_id = (SELECT id FROM public.roles WHERE slug = ''super_admin'') WHERE email = ''<owner@company.com>'';';
    END IF;
END $$;

COMMIT;
```

---

### Order 5 — `06_admin_provision_user.sql` (Provisioning RBAC Authorization & Service-Role Profile Sync RPCs)

Source file: [06_admin_provision_user.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql)

```sql
-- =============================================================================
-- File: 06_admin_provision_user.sql (Order 5 of 7)
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.companies') IS NULL
       OR to_regclass('public.departments') IS NULL
       OR to_regclass('public.audit_logs') IS NULL
       OR to_regprocedure('public.current_user_role()') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql through 04_seed_data.sql before 06_admin_provision_user.sql.';
    END IF;
END $$;

-- 1. Authorize Provision RPC
DROP FUNCTION IF EXISTS public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_authorize_provision(
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_resolved_department_id INT := p_department_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();

    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can provision accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target role is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%" — ensure seed data (Migration 04) is applied', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF v_resolved_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = v_resolved_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', v_resolved_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(email) = v_clean_email) THEN
        RAISE EXCEPTION 'Conflict: An account profile with email "%" already exists', v_clean_email
            USING ERRCODE = '23505';
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'actor_role', v_caller_role::TEXT,
        'email', v_clean_email,
        'first_name', v_clean_first_name,
        'last_name', v_clean_last_name,
        'phone_number', v_clean_phone,
        'role_id', v_target_role_id,
        'role_slug', p_role_slug::TEXT,
        'company_id', v_resolved_company_id,
        'department_id', v_resolved_department_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- 2. Complete Provisioning RPC
DROP FUNCTION IF EXISTS public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_complete_user_provisioning(
    p_actor_id UUID,
    p_new_user_id UUID,
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: admin_complete_user_provisioning requires trusted service_role execution'
            USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL OR p_new_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_actor_id and p_new_user_id are required'
            USING ERRCODE = '22023';
    END IF;

    IF p_actor_id = p_new_user_id THEN
        RAISE EXCEPTION 'Forbidden: Self-provisioning / self-promotion is not permitted'
            USING ERRCODE = '42501';
    END IF;

    SELECT r.slug INTO v_actor_role
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_actor_id
      AND p.is_active = TRUE
    LIMIT 1;

    IF v_actor_role IS NULL OR v_actor_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Provisioning actor is not an active Admin or Super Admin'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL OR p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_actor_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_new_user_id) THEN
        RAISE EXCEPTION 'Foreign Key Error: auth.users record (%) does not exist', p_new_user_id
            USING ERRCODE = '23503';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%"', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF p_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = p_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', p_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    PERFORM set_config('app.provisioning_user_id', p_new_user_id::TEXT, true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    INSERT INTO public.profiles (
        id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        p_new_user_id,
        v_clean_email,
        v_clean_first_name,
        v_clean_last_name,
        v_clean_phone,
        v_target_role_id,
        p_department_id,
        v_resolved_company_id,
        TRUE,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        phone_number = EXCLUDED.phone_number,
        role_id = EXCLUDED.role_id,
        department_id = EXCLUDED.department_id,
        company_id = EXCLUDED.company_id,
        is_active = TRUE,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        p_actor_id,
        'account_provisioned',
        'profiles',
        p_new_user_id::TEXT,
        jsonb_build_object(
            'email', v_clean_email,
            'first_name', v_clean_first_name,
            'last_name', v_clean_last_name,
            'role', p_role_slug::TEXT,
            'department_id', p_department_id,
            'company_id', v_resolved_company_id,
            'provisioned_by_role', v_actor_role::TEXT,
            'mechanism', 'supabase_auth_admin_api'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_new_user_id,
        'email', v_clean_email,
        'role', p_role_slug::TEXT
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO service_role;

-- 3. Legacy Direct-RPC Guard
DROP FUNCTION IF EXISTS public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_provision_user(
    p_email TEXT,
    p_password TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF p_password IS NULL OR LENGTH(p_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: Password must be at least 8 characters long'
            USING ERRCODE = '22023';
    END IF;

    PERFORM public.admin_authorize_provision(
        p_email => p_email,
        p_first_name => p_first_name,
        p_last_name => p_last_name,
        p_role_slug => p_role_slug,
        p_department_id => p_department_id,
        p_company_id => p_company_id,
        p_phone_number => p_phone_number
    );

    RAISE EXCEPTION 'Direct SQL inserts into auth.users are disabled for GoTrue safety. Deploy and invoke the admin-provision-user Supabase Edge Function (Auth Admin API).'
        USING ERRCODE = '0A000';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
```

---

### Order 6 — `07_fix_user_deletion_and_rbac.sql` (FK `SET NULL` Reconciliation, Targeted Legacy Trigger Cleanup & Deactivation/Deletion Guard RPCs)

Source file: [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql)

```sql
-- =============================================================================
-- File: 07_fix_user_deletion_and_rbac.sql (Order 6 of 7)
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regprocedure('public.current_user_role()') IS NULL
       OR to_regprocedure('public.fn_profiles_before_delete()') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql, 02_functions_and_triggers.sql, and 03_rls_security_policies.sql before 07_fix_user_deletion_and_rbac.sql.';
    END IF;
END $$;

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;

-- 1. Reconcile Foreign Keys
ALTER TABLE public.tickets ALTER COLUMN requester_id DROP NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN assigned_to DROP NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_id DROP NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN uploaded_by DROP NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.system_settings ALTER COLUMN updated_by DROP NOT NULL;

DO $$
DECLARE
    fk_spec RECORD;
    existing_fk RECORD;
BEGIN
    FOR fk_spec IN
        SELECT * FROM (VALUES
            ('tickets',            'requester_id', 'fk_tickets_requester_profile'),
            ('tickets',            'assigned_to',  'fk_tickets_assigned_profile'),
            ('ticket_messages',    'author_id',    'fk_ticket_messages_author_profile'),
            ('ticket_attachments', 'uploaded_by',  'fk_ticket_attachments_uploader_profile'),
            ('ticket_activity',    'actor_id',     'fk_ticket_activity_actor_profile'),
            ('audit_logs',         'actor_id',     'fk_audit_logs_actor_profile'),
            ('system_settings',    'updated_by',   'fk_system_settings_updated_by_profile')
        ) AS t(tbl_name, col_name, target_conname)
    LOOP
        FOR existing_fk IN
            SELECT con.conname, con.confdeltype
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND nsp.nspname = 'public'
              AND rel.relname = fk_spec.tbl_name
              AND att.attname = fk_spec.col_name
              AND array_length(con.conkey, 1) = 1
        LOOP
            IF existing_fk.confdeltype <> 'n' THEN
                EXECUTE format(
                    'ALTER TABLE public.%I DROP CONSTRAINT %I;',
                    fk_spec.tbl_name,
                    existing_fk.conname
                );
            END IF;
        END LOOP;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND nsp.nspname = 'public'
              AND rel.relname = fk_spec.tbl_name
              AND att.attname = fk_spec.col_name
              AND con.confdeltype = 'n'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.profiles(id) ON DELETE SET NULL;',
                fk_spec.tbl_name,
                fk_spec.target_conname,
                fk_spec.col_name
            );
        END IF;
    END LOOP;

    FOR existing_fk IN
        SELECT con.conname, con.confdeltype
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'notifications'
          AND att.attname = 'user_id'
    LOOP
        IF existing_fk.confdeltype <> 'c' THEN
            EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I;', existing_fk.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'notifications'
          AND att.attname = 'user_id'
          AND con.confdeltype = 'c'
    ) THEN
        ALTER TABLE public.notifications
        ADD CONSTRAINT fk_notifications_user_profile
        FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    END IF;

    FOR existing_fk IN
        SELECT con.conname, con.confdeltype
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'profiles'
          AND att.attname = 'id'
    LOOP
        IF existing_fk.confdeltype <> 'c' THEN
            EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I;', existing_fk.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'profiles'
          AND att.attname = 'id'
          AND con.confdeltype = 'c'
    ) THEN
        ALTER TABLE public.profiles
        ADD CONSTRAINT fk_profiles_auth_users
        FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- 2. Targeted Removal of Legacy Trigger
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT
            t.tgname AS trigger_name,
            p.proname AS function_name,
            p.prosrc AS function_source
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE NOT t.tgisinternal
          AND n.nspname = 'public'
          AND c.relname = 'profiles'
          AND (t.tgtype & 8) = 8
          AND t.tgname <> 'trg_profiles_before_delete'
    LOOP
        IF r.function_source ILIKE '%You are not authorized to delete this profile%' THEN
            EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.profiles;', r.trigger_name);
            RAISE NOTICE 'Removed identified legacy profile-delete blocker trigger "%" (function "%").', r.trigger_name, r.function_name;
        ELSE
            RAISE WARNING 'Preserved unrecognized DELETE trigger "%" (function "%") on public.profiles — inspect manually with run_all.sql.', r.trigger_name, r.function_name;
        END IF;
    END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

-- 3. Deactivation RPC
DROP FUNCTION IF EXISTS public.admin_set_user_active_status(UUID, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public.admin_set_user_active_status(
    p_target_user_id UUID,
    p_is_active BOOLEAN,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_old_active BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id IS NULL OR p_is_active IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_target_user_id and p_is_active are required'
            USING ERRCODE = '22023';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can manage account status'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id = v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: You cannot modify your own active status'
            USING ERRCODE = '42501';
    END IF;

    SELECT r.slug, p.email, p.is_active
    INTO v_target_role, v_target_email, v_old_active
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'super_admin' THEN
        IF v_caller_role <> 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Super Admin account status'
                USING ERRCODE = '42501';
        END IF;

        IF p_is_active = FALSE AND v_old_active = TRUE THEN
            SELECT COUNT(*) INTO v_remaining_super_admins
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'super_admin'
              AND p.is_active = TRUE
              AND p.id <> p_target_user_id;

            IF v_remaining_super_admins < 1 THEN
                RAISE EXCEPTION 'Forbidden: Cannot deactivate the last active Super Admin account.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF v_caller_role = 'admin' AND v_target_role NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only activate or deactivate IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.provisioning_user_id', p_target_user_id::TEXT, true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET is_active = p_is_active,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        CASE WHEN p_is_active THEN 'account_reactivated' ELSE 'account_deactivated' END,
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'email', v_target_email,
            'role', v_target_role::TEXT,
            'previous_is_active', v_old_active,
            'is_active', p_is_active,
            'changed_by_role', v_caller_role::TEXT,
            'reason', NULLIF(TRIM(COALESCE(p_reason, '')), '')
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'email', v_target_email,
        'role', v_target_role::TEXT,
        'is_active', p_is_active
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_active_status(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_active_status(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- 4. Super-Admin Permanent Deletion Guard RPCs
DROP FUNCTION IF EXISTS public.admin_authorize_user_deletion(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_authorize_user_deletion(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_target_active BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_target_user_id is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_user_id = v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT r.slug, p.email, p.is_active
    INTO v_target_role, v_target_email, v_target_active
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'super_admin' AND v_target_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> p_target_user_id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'target_user_id', p_target_user_id,
        'email', v_target_email,
        'role', v_target_role::TEXT,
        'reason', NULLIF(TRIM(COALESCE(p_reason, '')), '')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_delete_user(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_delete_user(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    PERFORM public.admin_authorize_user_deletion(
        p_target_user_id => p_target_user_id,
        p_reason => p_reason
    );

    RAISE EXCEPTION 'Direct SQL deletion from auth.users is disabled for GoTrue safety. Invoke the admin-provision-user Edge Function (action: delete_user) or delete via Supabase Dashboard -> Authentication -> Users.'
        USING ERRCODE = '0A000';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_stamp_deletion_audit(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_stamp_deletion_audit(
    p_actor_id UUID,
    p_deleted_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: service_role required'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.audit_logs
    SET actor_id = COALESCE(actor_id, p_actor_id),
        details = COALESCE(details, '{}'::JSONB) || jsonb_build_object(
            'authorized_by_super_admin', p_actor_id,
            'reason', COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), details->>'reason')
        )
    WHERE id = (
        SELECT id
        FROM public.audit_logs
        WHERE action = 'account_deleted'
          AND entity_type = 'profiles'
          AND entity_id = p_deleted_user_id::TEXT
        ORDER BY created_at DESC, id DESC
        LIMIT 1
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_stamp_deletion_audit(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_stamp_deletion_audit(UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
```

---

### Order 7 — `05_verification.sql` (Strictly Read-Only Post-Migration Verification)

Source file: [05_verification.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/05_verification.sql)

```sql
-- =============================================================================
-- File: 05_verification.sql (Order 7 of 7)
-- =============================================================================

-- 1. Tables Existence
SELECT
    table_name,
    'PRESENT' AS table_status
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
      'companies',
      'departments',
      'roles',
      'profiles',
      'ticket_categories',
      'ticket_subcategories',
      'tickets',
      'ticket_messages',
      'ticket_attachments',
      'ticket_activity',
      'notifications',
      'audit_logs',
      'system_settings'
  )
ORDER BY table_name;

SELECT
    COUNT(*) AS total_tables_found,
    CASE WHEN COUNT(*) = 13 THEN 'PASS: All 13 tables present' ELSE 'FAIL: Missing tables' END AS overall_tables_status
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
      'companies', 'departments', 'roles', 'profiles',
      'ticket_categories', 'ticket_subcategories', 'tickets',
      'ticket_messages', 'ticket_attachments', 'ticket_activity',
      'notifications', 'audit_logs', 'system_settings'
  );

-- 2. Sequence and Enums
SELECT
    sequence_schema,
    sequence_name,
    data_type,
    'PASS' AS sequence_status
FROM information_schema.sequences
WHERE sequence_schema = 'public'
  AND sequence_name = 'ticket_number_seq';

SELECT
    n.nspname AS schema_name,
    t.typname AS enum_name,
    string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) AS enum_values,
    'PASS' AS enum_status
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
JOIN pg_enum e ON e.enumtypid = t.oid
WHERE n.nspname = 'public'
  AND t.typname IN ('app_role', 'ticket_priority', 'ticket_status', 'ticket_source')
GROUP BY n.nspname, t.typname
ORDER BY t.typname;

-- 3. Foreign Keys and Cascades
SELECT
    c.relname AS table_name,
    att.attname AS column_name,
    NOT att.attnotnull AS is_nullable,
    fn.nspname || '.' || fc.relname AS referenced_table,
    CASE con.confdeltype
        WHEN 'n' THEN 'SET NULL'
        WHEN 'c' THEN 'CASCADE'
        WHEN 'r' THEN 'RESTRICT'
        WHEN 'a' THEN 'NO ACTION'
        WHEN 'd' THEN 'SET DEFAULT'
    END AS on_delete_action,
    con.conname AS constraint_name
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_class fc ON fc.oid = con.confrelid
JOIN pg_namespace fn ON fn.oid = fc.relnamespace
JOIN pg_attribute att ON att.attrelid = c.oid AND att.attnum = con.conkey[1]
WHERE con.contype = 'f'
  AND n.nspname = 'public'
  AND (
      (fn.nspname = 'public' AND fc.relname = 'profiles')
      OR (fn.nspname = 'auth' AND fc.relname = 'users')
  )
ORDER BY c.relname, att.attname;

-- 4. Ticket Number Sequence Generation
SELECT
    column_name,
    data_type,
    is_nullable,
    column_default,
    CASE
        WHEN column_default IS NULL THEN 'PASS: Trigger is sole sequence generator'
        ELSE 'FAIL: Unexpected column default present'
    END AS sequence_safety_check
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'tickets'
  AND column_name = 'ticket_number';

-- 5. Canonical Seed Counts
SELECT
    roles_count,
    CASE WHEN roles_count >= 4 THEN 'PASS' ELSE 'FAIL' END AS roles_status,
    companies_count,
    CASE WHEN companies_count >= 1 THEN 'PASS' ELSE 'FAIL' END AS companies_status,
    active_departments_count,
    CASE WHEN active_departments_count >= 8 THEN 'PASS' ELSE 'FAIL' END AS departments_status,
    active_categories_count,
    CASE WHEN active_categories_count >= 8 THEN 'PASS' ELSE 'FAIL' END AS categories_status,
    active_subcategories_count,
    CASE WHEN active_subcategories_count >= 30 THEN 'PASS' ELSE 'FAIL' END AS subcategories_status,
    system_settings_count,
    CASE WHEN system_settings_count >= 6 THEN 'PASS' ELSE 'FAIL' END AS settings_status
FROM (
    SELECT
        (SELECT COUNT(*) FROM public.roles) AS roles_count,
        (SELECT COUNT(*) FROM public.companies) AS companies_count,
        (SELECT COUNT(*) FROM public.departments WHERE is_active = TRUE) AS active_departments_count,
        (SELECT COUNT(*) FROM public.ticket_categories WHERE is_active = TRUE) AS active_categories_count,
        (SELECT COUNT(*) FROM public.ticket_subcategories WHERE is_active = TRUE) AS active_subcategories_count,
        (SELECT COUNT(*) FROM public.system_settings) AS system_settings_count
) counts;

-- 6. Row Level Security Status
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    CASE WHEN c.relrowsecurity THEN 'PASS' ELSE 'FAIL: RLS DISABLED' END AS status
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
      'companies', 'departments', 'roles', 'profiles',
      'ticket_categories', 'ticket_subcategories', 'tickets',
      'ticket_messages', 'ticket_attachments', 'ticket_activity',
      'notifications', 'audit_logs', 'system_settings'
  )
ORDER BY c.relname;

-- 7. Active Triggers
SELECT
    c.relname AS table_name,
    t.tgname AS trigger_name,
    p.proname AS function_name,
    CASE WHEN (t.tgtype & 2) = 2 THEN 'BEFORE' ELSE 'AFTER' END AS timing,
    CONCAT_WS(',',
        CASE WHEN (t.tgtype & 4) = 4 THEN 'INSERT' END,
        CASE WHEN (t.tgtype & 8) = 8 THEN 'DELETE' END,
        CASE WHEN (t.tgtype & 16) = 16 THEN 'UPDATE' END
    ) AS events
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE NOT t.tgisinternal
  AND n.nspname = 'public'
ORDER BY c.relname, t.tgname;

-- 8. Security Definer Functions & Grants
SELECT
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    p.prosecdef AS is_security_definer,
    p.proconfig AS function_settings,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
    has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

-- 9. Active RLS Policies
SELECT
    tablename,
    policyname,
    cmd,
    roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 10. Indexes
SELECT
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
```

---

### Order 8 — `08_account_security_tests.sql` (Dev / Staging Only Transactional Security Test Suite)

Source file: [08_account_security_tests.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/08_account_security_tests.sql)

```sql
-- =============================================================================
-- File: 08_account_security_tests.sql (DEV / STAGING ONLY)
-- =============================================================================

BEGIN;

DO $$
DECLARE
    v_instance_id UUID := '00000000-0000-0000-0000-000000000000';
    v_sa1_id UUID := gen_random_uuid();
    v_sa2_id UUID := gen_random_uuid();
    v_admin_id UUID := gen_random_uuid();
    v_tech1_id UUID := gen_random_uuid();
    v_tech2_id UUID := gen_random_uuid();
    v_user1_id UUID := gen_random_uuid();
    v_user2_id UUID := gen_random_uuid();
    v_prov_admin_id UUID := gen_random_uuid();
    v_prov_tech_id UUID := gen_random_uuid();

    v_role_sa INT;
    v_role_admin INT;
    v_role_tech INT;
    v_role_user INT;
    v_comp_id INT;
    v_dept_id INT;
    v_cat_id INT;
    v_subcat_id INT;

    v_ticket1_id UUID;
    v_ticket1_num VARCHAR(30);
    v_ticket2_id UUID;
    v_ticket2_num VARCHAR(30);
    v_res JSONB;
    v_count INT;
    v_caught BOOLEAN;
BEGIN
    SELECT id INTO v_role_sa FROM public.roles WHERE slug = 'super_admin';
    SELECT id INTO v_role_admin FROM public.roles WHERE slug = 'admin';
    SELECT id INTO v_role_tech FROM public.roles WHERE slug = 'it_support';
    SELECT id INTO v_role_user FROM public.roles WHERE slug = 'end_user';

    IF v_role_sa IS NULL OR v_role_admin IS NULL OR v_role_tech IS NULL OR v_role_user IS NULL THEN
        RAISE EXCEPTION 'Seed roles missing. Apply 01 through 07 before running 08_account_security_tests.sql.';
    END IF;

    SELECT id INTO v_comp_id FROM public.companies ORDER BY id LIMIT 1;
    SELECT id INTO v_dept_id FROM public.departments WHERE is_active = TRUE ORDER BY id LIMIT 1;
    SELECT s.category_id, s.id INTO v_cat_id, v_subcat_id
    FROM public.ticket_subcategories s
    WHERE s.is_active = TRUE
    ORDER BY s.id
    LIMIT 1;

    SELECT COALESCE(
        (SELECT instance_id FROM auth.users LIMIT 1),
        '00000000-0000-0000-0000-000000000000'::UUID
    ) INTO v_instance_id;

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
    )
    SELECT
        v_instance_id, u.uid, 'authenticated', 'authenticated', u.email,
        extensions.crypt('TempTestPass#2026!', extensions.gen_salt('bf')),
        NOW(), NOW(), NOW(), '', '', '', ''
    FROM (VALUES
        (v_sa1_id,        'test.sa1.'   || substr(v_sa1_id::text, 1, 8)   || '@example.invalid'),
        (v_sa2_id,        'test.sa2.'   || substr(v_sa2_id::text, 1, 8)   || '@example.invalid'),
        (v_admin_id,      'test.adm.'   || substr(v_admin_id::text, 1, 8) || '@example.invalid'),
        (v_tech1_id,      'test.tech1.' || substr(v_tech1_id::text, 1, 8) || '@example.invalid'),
        (v_tech2_id,      'test.tech2.' || substr(v_tech2_id::text, 1, 8) || '@example.invalid'),
        (v_user1_id,      'test.usr1.'  || substr(v_user1_id::text, 1, 8) || '@example.invalid'),
        (v_user2_id,      'test.usr2.'  || substr(v_user2_id::text, 1, 8) || '@example.invalid'),
        (v_prov_admin_id, 'test.padm.'  || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid'),
        (v_prov_tech_id,  'test.ptch.'  || substr(v_prov_tech_id::text, 1, 8)  || '@example.invalid')
    ) AS u(uid, email);

    INSERT INTO public.profiles (id, email, first_name, last_name, role_id, company_id, department_id, is_active)
    VALUES
        (v_sa1_id,   'test.sa1.'   || substr(v_sa1_id::text, 1, 8)   || '@example.invalid', 'Test', 'SuperAdmin1', v_role_sa,    v_comp_id, v_dept_id, TRUE),
        (v_sa2_id,   'test.sa2.'   || substr(v_sa2_id::text, 1, 8)   || '@example.invalid', 'Test', 'SuperAdmin2', v_role_sa,    v_comp_id, v_dept_id, TRUE),
        (v_admin_id, 'test.adm.'   || substr(v_admin_id::text, 1, 8) || '@example.invalid', 'Test', 'Admin',       v_role_admin, v_comp_id, v_dept_id, TRUE),
        (v_tech1_id, 'test.tech1.' || substr(v_tech1_id::text, 1, 8) || '@example.invalid', 'Tech', 'Assigned',    v_role_tech,  v_comp_id, v_dept_id, TRUE),
        (v_tech2_id, 'test.tech2.' || substr(v_tech2_id::text, 1, 8) || '@example.invalid', 'Tech', 'Other',       v_role_tech,  v_comp_id, v_dept_id, TRUE),
        (v_user1_id, 'test.usr1.'  || substr(v_user1_id::text, 1, 8) || '@example.invalid', 'End',  'UserOne',     v_role_user,  v_comp_id, v_dept_id, TRUE),
        (v_user2_id, 'test.usr2.'  || substr(v_user2_id::text, 1, 8) || '@example.invalid', 'End',  'UserTwo',     v_role_user,  v_comp_id, v_dept_id, TRUE)
    ON CONFLICT (id) DO UPDATE SET
        role_id = EXCLUDED.role_id,
        company_id = EXCLUDED.company_id,
        department_id = EXCLUDED.department_id,
        is_active = TRUE;

    -- TEST 1: Provisioning RBAC Authorization & Service-Role Completion
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_sa1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_res := public.admin_authorize_provision(
        'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'authorized')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'TEST 1a FAILED: Super Admin was not authorized to create Admin';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_provision_user(
            'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
            'ValidPass#123', 'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN SQLSTATE '0A000' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1b FAILED: Expected 0A000 guard on direct SQL admin_provision_user';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_complete_user_provisioning(
            v_sa1_id, v_prov_admin_id,
            'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
            'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1c FAILED: authenticated role must not have EXECUTE on admin_complete_user_provisioning';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'service_role', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    EXECUTE 'SET LOCAL ROLE service_role';

    v_res := public.admin_complete_user_provisioning(
        v_sa1_id, v_prov_admin_id,
        'test.padm.' || substr(v_prov_admin_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'success')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'TEST 1d FAILED: service_role failed to complete provisioning';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_res := public.admin_authorize_provision(
        'test.ptch.' || substr(v_prov_tech_id::text, 1, 8) || '@example.invalid',
        'Prov', 'Tech', 'it_support'::public.app_role, v_dept_id, v_comp_id, NULL
    );
    IF (v_res->>'role_slug') <> 'it_support' THEN
        RAISE EXCEPTION 'TEST 1e FAILED: Admin should be authorized to provision it_support';
    END IF;

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_authorize_provision(
            'peer.admin@example.invalid', 'Peer', 'Admin', 'admin'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 1f FAILED: Admin must be blocked from provisioning another Admin';
    END IF;

    -- TEST 2: Role Escalation & Self-Promotion Rejection
    v_caught := FALSE;
    BEGIN
        UPDATE public.profiles SET role_id = v_role_sa WHERE id = v_admin_id;
    EXCEPTION WHEN OTHERS THEN
        v_caught := TRUE;
    END;

    IF NOT v_caught THEN
        IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_admin_id AND role_id = v_role_sa) THEN
            RAISE EXCEPTION 'TEST 2a FAILED: Admin self-promotion to super_admin was not blocked';
        END IF;
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_authorize_provision(
            'unauth@example.invalid', 'No', 'Access', 'end_user'::public.app_role, v_dept_id, v_comp_id, NULL
        );
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 2b FAILED: IT Support must be blocked from provisioning accounts';
    END IF;

    -- TEST 3: Ticket Number Anti-Spoofing, Role Isolation & Resolution-Closure
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.tickets (
        ticket_number, requester_id, requester_name, requester_email,
        department_id, category_id, subcategory_id, subject, description, priority, status
    ) VALUES (
        'SPOOF-999999', v_user1_id, 'End UserOne', 'user1@example.invalid',
        v_dept_id, v_cat_id, v_subcat_id, 'VPN Issue', 'Cannot connect to corporate VPN', 'High', 'Closed'
    ) RETURNING id, ticket_number INTO v_ticket1_id, v_ticket1_num;

    IF v_ticket1_num !~ '^TKT-[0-9]{6}$' THEN
        RAISE EXCEPTION 'TEST 3a FAILED: Spoofed ticket_number was not overwritten (got %)', v_ticket1_num;
    END IF;

    IF (SELECT status FROM public.tickets WHERE id = v_ticket1_id) <> 'New' THEN
        RAISE EXCEPTION 'TEST 3b FAILED: End-User pre-closed ticket was not forced to New';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user2_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.tickets (
        requester_id, requester_name, requester_email,
        department_id, category_id, subcategory_id, subject, description, priority
    ) VALUES (
        v_user2_id, 'End UserTwo', 'user2@example.invalid',
        v_dept_id, v_cat_id, v_subcat_id, 'Printer Jam', '3rd floor printer jammed', 'Low'
    ) RETURNING id, ticket_number INTO v_ticket2_id, v_ticket2_num;

    IF v_ticket2_num <= v_ticket1_num THEN
        RAISE EXCEPTION 'TEST 3c FAILED: Expected sequential ticket_number > %, got %', v_ticket1_num, v_ticket2_num;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.tickets WHERE id = v_ticket1_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3d FAILED: End-User 2 was able to view End-User 1 ticket';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    UPDATE public.tickets SET assigned_to = v_tech1_id, status = 'In Progress' WHERE id = v_ticket1_id;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech2_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.tickets WHERE id = v_ticket1_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3e FAILED: Unassigned technician saw unassigned ticket';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_tech1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    INSERT INTO public.ticket_messages (ticket_id, author_id, author_name, body, is_internal)
    VALUES
        (v_ticket1_id, v_tech1_id, 'Tech Assigned', 'Reset VPN gateway profile; please test.', FALSE),
        (v_ticket1_id, v_tech1_id, 'Tech Assigned', 'Internal note: rotated RADIUS secret.', TRUE);

    UPDATE public.tickets SET status = 'Resolved' WHERE id = v_ticket1_id;

    v_caught := FALSE;
    BEGIN
        UPDATE public.tickets SET status = 'Closed' WHERE id = v_ticket1_id;
    EXCEPTION WHEN insufficient_privilege THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 3f FAILED: IT Support must not be able to transition ticket to Closed';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.ticket_messages WHERE ticket_id = v_ticket1_id AND is_internal = TRUE;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 3g FAILED: End-User was able to read private internal work note!';
    END IF;

    UPDATE public.tickets SET status = 'Closed' WHERE id = v_ticket1_id;

    -- TEST 4: Deactivation Locks Out Unexpired JWT & Preserves History
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    PERFORM public.admin_set_user_active_status(v_user1_id, FALSE, 'Offboarding test');

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_user1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    SELECT COUNT(*) INTO v_count FROM public.tickets;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'TEST 4a FAILED: Deactivated user with unexpired JWT could still SELECT tickets!';
    END IF;

    -- TEST 5: Permanent Deletion Guards & Cascade History Preservation
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_delete_user(v_user1_id, 'Unauthorized delete attempt');
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 5a FAILED: Admin permanent deletion was not blocked with P0001';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_sa1_id::TEXT, true);
    EXECUTE 'SET LOCAL ROLE authenticated';

    v_caught := FALSE;
    BEGIN
        PERFORM public.admin_delete_user(v_sa1_id, 'Self delete attempt');
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
        v_caught := TRUE;
    END;
    IF NOT v_caught THEN
        RAISE EXCEPTION 'TEST 5b FAILED: Super Admin self-delete was not blocked with P0001';
    END IF;

    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('app.audit_actor_id', v_sa1_id::TEXT, true);
    PERFORM set_config('app.audit_reason', 'Verified GDPR deletion test', true);

    DELETE FROM auth.users WHERE id = v_user1_id;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user1_id) THEN
        RAISE EXCEPTION 'TEST 5c FAILED: Profile was not removed on auth.users cascade';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.tickets
        WHERE id = v_ticket1_id AND requester_id IS NULL AND requester_name = 'End UserOne'
    ) THEN
        RAISE EXCEPTION 'TEST 5d FAILED: Ticket history was lost or requester_id not SET NULL';
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.ticket_messages WHERE ticket_id = v_ticket1_id;
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'TEST 5e FAILED: Expected 2 ticket messages preserved after user deletion, found %', v_count;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.audit_logs
        WHERE action = 'account_deleted' AND entity_id = v_user1_id::TEXT AND actor_id = v_sa1_id
    ) THEN
        RAISE EXCEPTION 'TEST 5f FAILED: account_deleted audit log entry missing';
    END IF;

    RAISE NOTICE 'ALL 5 SECURITY & WORKFLOW TEST GROUPS PASSED CLEANLY. Rolling back transaction.';
END $$;

ROLLBACK;
```

---

### Consolidated Reference — `supabase_schema.sql` (Single-File Union of Orders 1–6 — Do NOT Run If Applying Orders 1–6 Individually)

Source file: [supabase_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/supabase_schema.sql)

```sql
-- =============================================================================
-- File: supabase_schema.sql (Consolidated Schema)
-- =============================================================================

BEGIN;

-- =============================================================================
-- SECTION 1: 01_init_schema.sql
-- =============================================================================

-- 1. Extensions & Types
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$ BEGIN
    CREATE TYPE public.ticket_priority AS ENUM ('Low', 'Medium', 'High', 'Critical');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('Low'), ('Medium'), ('High'), ('Critical')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_priority' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_priority ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.ticket_status AS ENUM ('New', 'In Progress', 'Pending', 'Resolved', 'Closed', 'Reopened');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('New'), ('In Progress'), ('Pending'), ('Resolved'), ('Closed'), ('Reopened')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_status' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_status ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.ticket_source AS ENUM ('portal', 'email', 'forgot_password', 'phone', 'walk_in', 'system');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('portal'), ('email'), ('forgot_password'), ('phone'), ('walk_in'), ('system')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'ticket_source' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.ticket_source ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

DO $$ BEGIN
    CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'it_support', 'end_user');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
DECLARE
    v_val TEXT;
BEGIN
    FOR v_val IN SELECT * FROM (VALUES ('super_admin'), ('admin'), ('it_support'), ('end_user')) AS t(val)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_enum e
            JOIN pg_type t ON t.oid = e.enumtypid
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname = 'public' AND t.typname = 'app_role' AND e.enumlabel = v_val
        ) THEN
            EXECUTE format('ALTER TYPE public.app_role ADD VALUE %L;', v_val);
        END IF;
    END LOOP;
END $$;

-- 2. Preflight Guard
DO $$
DECLARE
    v_tickets_id_type TEXT;
    v_profiles_id_type TEXT;
BEGIN
    SELECT c.data_type
    INTO v_tickets_id_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'tickets'
      AND c.column_name = 'id';

    IF v_tickets_id_type IS NOT NULL AND v_tickets_id_type <> 'uuid' THEN
        RAISE EXCEPTION 'Migration halted safely: public.tickets.id has type "%" instead of "uuid". Back up and migrate legacy rows manually instead of dropping tables.', v_tickets_id_type;
    END IF;

    SELECT c.data_type
    INTO v_profiles_id_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'profiles'
      AND c.column_name = 'id';

    IF v_profiles_id_type IS NOT NULL AND v_profiles_id_type <> 'uuid' THEN
        RAISE EXCEPTION 'Migration halted safely: public.profiles.id has type "%" instead of "uuid".', v_profiles_id_type;
    END IF;
END $$;

-- 3. Sequence & Ticket Number Preparation
CREATE SEQUENCE IF NOT EXISTS public.ticket_number_seq START WITH 1 INCREMENT BY 1;

DO $$
DECLARE
    v_max_existing BIGINT := 0;
    v_current_seq BIGINT := 0;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'ticket_number'
    ) THEN
        SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM '^TKT-([0-9]+)$')::BIGINT), 0)
        INTO v_max_existing
        FROM public.tickets
        WHERE ticket_number ~ '^TKT-[0-9]+$';

        SELECT last_value INTO v_current_seq FROM public.ticket_number_seq;

        IF v_max_existing >= v_current_seq THEN
            PERFORM setval('public.ticket_number_seq', v_max_existing + 1, false);
        END IF;
    END IF;
END $$;

-- 4. Tables & Additive Columns
CREATE TABLE IF NOT EXISTS public.companies (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    code VARCHAR(50) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.departments (
    id SERIAL PRIMARY KEY,
    company_id INT REFERENCES public.companies(id) ON DELETE SET NULL,
    name VARCHAR(150) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_dept_company_name UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS public.roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    slug public.app_role NOT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    first_name VARCHAR(100) NOT NULL DEFAULT '',
    last_name VARCHAR(100) NOT NULL DEFAULT '',
    phone_number VARCHAR(50),
    role_id INT REFERENCES public.roles(id),
    company_id INT REFERENCES public.companies(id) ON DELETE SET NULL,
    department_id INT REFERENCES public.departments(id) ON DELETE SET NULL,
    avatar_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS first_name VARCHAR(100) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_name VARCHAR(100) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_id INT REFERENCES public.roles(id);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_id INT REFERENCES public.companies(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department_id INT REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.ticket_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ticket_subcategories (
    id SERIAL PRIMARY KEY,
    category_id INT NOT NULL REFERENCES public.ticket_categories(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_cat_subcat UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS public.tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number VARCHAR(30) NOT NULL UNIQUE,
    requester_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    requester_name VARCHAR(150) NOT NULL,
    requester_email VARCHAR(255) NOT NULL,
    department_id INT REFERENCES public.departments(id) ON DELETE SET NULL,
    category_id INT NOT NULL REFERENCES public.ticket_categories(id),
    subcategory_id INT NOT NULL REFERENCES public.ticket_subcategories(id),
    subject VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    priority public.ticket_priority NOT NULL DEFAULT 'Medium',
    status public.ticket_status NOT NULL DEFAULT 'New',
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    request_source public.ticket_source NOT NULL DEFAULT 'portal',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ
);

ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS ticket_number VARCHAR(30);
ALTER TABLE public.tickets ALTER COLUMN ticket_number DROP DEFAULT;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS requester_name VARCHAR(150);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS requester_email VARCHAR(255);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS department_id INT REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS category_id INT REFERENCES public.ticket_categories(id);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS subcategory_id INT REFERENCES public.ticket_subcategories(id);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS subject VARCHAR(255);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS priority public.ticket_priority DEFAULT 'Medium';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS status public.ticket_status DEFAULT 'New';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS request_source public.ticket_source NOT NULL DEFAULT 'portal';
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.ticket_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    author_name VARCHAR(150) NOT NULL,
    author_role VARCHAR(50) NOT NULL DEFAULT 'End User',
    body TEXT NOT NULL,
    is_internal BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS author_role VARCHAR(50) DEFAULT 'End User';
ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS body TEXT;
ALTER TABLE public.ticket_messages ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.ticket_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    message_id UUID REFERENCES public.ticket_messages(id) ON DELETE SET NULL,
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    storage_path TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS message_id UUID REFERENCES public.ticket_messages(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS file_name VARCHAR(255);
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS mime_type VARCHAR(100);
ALTER TABLE public.ticket_attachments ADD COLUMN IF NOT EXISTS storage_path TEXT;

CREATE TABLE IF NOT EXISTS public.ticket_activity (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name VARCHAR(150) NOT NULL,
    activity_type VARCHAR(50) NOT NULL,
    old_value VARCHAR(255),
    new_value VARCHAR(255),
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS actor_name VARCHAR(150);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS activity_type VARCHAR(50);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS old_value VARCHAR(255);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS new_value VARCHAR(255);
ALTER TABLE public.ticket_activity ADD COLUMN IF NOT EXISTS description TEXT;

CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) NOT NULL DEFAULT 'info',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title VARCHAR(255);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS type VARCHAR(50) DEFAULT 'info';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100),
    ip_address VARCHAR(45),
    user_agent TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS action VARCHAR(100);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_id VARCHAR(100);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS ip_address VARCHAR(45);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS details JSONB;

CREATE TABLE IF NOT EXISTS public.system_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    setting_group VARCHAR(50) NOT NULL DEFAULT 'general',
    description TEXT,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS setting_value TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS setting_group VARCHAR(50) DEFAULT 'general';
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 5. Data Normalization & Backfill
DO $$
DECLARE
    r RECORD;
    v_new_num VARCHAR(30);
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'name'
    ) THEN
        UPDATE public.profiles
        SET first_name = TRIM(name)
        WHERE (first_name IS NULL OR first_name = '')
          AND name IS NOT NULL
          AND TRIM(name) <> '';
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'surname'
    ) THEN
        UPDATE public.profiles
        SET last_name = TRIM(surname)
        WHERE (last_name IS NULL OR last_name = '')
          AND surname IS NOT NULL
          AND TRIM(surname) <> '';
    END IF;

    UPDATE public.profiles SET first_name = '' WHERE first_name IS NULL;
    UPDATE public.profiles SET last_name = '' WHERE last_name IS NULL;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'title'
    ) THEN
        UPDATE public.tickets
        SET subject = TRIM(title)
        WHERE (subject IS NULL OR subject = '')
          AND title IS NOT NULL
          AND TRIM(title) <> '';
    END IF;

    UPDATE public.tickets SET subject = '(No Subject)' WHERE subject IS NULL OR TRIM(subject) = '';
    UPDATE public.tickets SET description = '(No Description)' WHERE description IS NULL OR TRIM(description) = '';
    UPDATE public.tickets SET requester_name = 'Unknown Requester' WHERE requester_name IS NULL OR TRIM(requester_name) = '';
    UPDATE public.tickets SET requester_email = 'unknown@example.invalid' WHERE requester_email IS NULL OR TRIM(requester_email) = '';

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'ticket_number'
    ) THEN
        UPDATE public.tickets
        SET ticket_number = 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0')
        WHERE ticket_number IS NULL OR TRIM(ticket_number) = '';

        FOR r IN
            SELECT id
            FROM (
                SELECT id,
                       ROW_NUMBER() OVER (PARTITION BY ticket_number ORDER BY created_at ASC, id ASC) AS rn
                FROM public.tickets
            ) sub
            WHERE sub.rn > 1
        LOOP
            v_new_num := 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
            UPDATE public.tickets SET ticket_number = v_new_num WHERE id = r.id;
        END LOOP;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ticket_messages' AND column_name = 'content'
    ) THEN
        UPDATE public.ticket_messages
        SET body = TRIM(content)
        WHERE (body IS NULL OR body = '')
          AND content IS NOT NULL
          AND TRIM(content) <> '';
    END IF;

    UPDATE public.ticket_messages SET body = '(No message body)' WHERE body IS NULL OR TRIM(body) = '';
    UPDATE public.ticket_messages SET author_name = 'User' WHERE author_name IS NULL OR TRIM(author_name) = '';
    UPDATE public.ticket_messages SET author_role = 'End User' WHERE author_role IS NULL OR TRIM(author_role) = '';

    UPDATE public.ticket_attachments SET file_name = 'attachment' WHERE file_name IS NULL OR TRIM(file_name) = '';
    UPDATE public.ticket_attachments SET file_size_bytes = 0 WHERE file_size_bytes IS NULL;
    UPDATE public.ticket_attachments SET mime_type = 'application/octet-stream' WHERE mime_type IS NULL OR TRIM(mime_type) = '';
    UPDATE public.ticket_attachments SET storage_path = '' WHERE storage_path IS NULL;

    UPDATE public.ticket_activity SET actor_name = 'System' WHERE actor_name IS NULL OR TRIM(actor_name) = '';
    UPDATE public.ticket_activity SET activity_type = 'general' WHERE activity_type IS NULL OR TRIM(activity_type) = '';
    UPDATE public.ticket_activity SET description = '' WHERE description IS NULL;

    UPDATE public.notifications SET title = 'Notification' WHERE title IS NULL OR TRIM(title) = '';
    UPDATE public.notifications SET message = '' WHERE message IS NULL;

    UPDATE public.audit_logs SET action = 'unknown' WHERE action IS NULL OR TRIM(action) = '';
    UPDATE public.audit_logs SET entity_type = 'unknown' WHERE entity_type IS NULL OR TRIM(entity_type) = '';

    UPDATE public.system_settings SET setting_value = '' WHERE setting_value IS NULL;
END $$;

-- 6. Constraints & Nullability
ALTER TABLE public.profiles ALTER COLUMN first_name SET NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN last_name SET NOT NULL;

ALTER TABLE public.tickets ALTER COLUMN ticket_number SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN subject SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN description SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN requester_name SET NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN requester_email SET NOT NULL;

ALTER TABLE public.ticket_messages ALTER COLUMN body SET NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_name SET NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_role SET NOT NULL;

ALTER TABLE public.ticket_attachments ALTER COLUMN file_name SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN file_size_bytes SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN mime_type SET NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN storage_path SET NOT NULL;

ALTER TABLE public.ticket_activity ALTER COLUMN actor_name SET NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN activity_type SET NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN description SET NOT NULL;

ALTER TABLE public.notifications ALTER COLUMN title SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN message SET NOT NULL;

ALTER TABLE public.audit_logs ALTER COLUMN action SET NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN entity_type SET NOT NULL;

ALTER TABLE public.system_settings ALTER COLUMN setting_value SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_tickets_ticket_number ON public.tickets(ticket_number);

-- 7. Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role_id);
CREATE INDEX IF NOT EXISTS idx_profiles_department ON public.profiles(department_id);
CREATE INDEX IF NOT EXISTS idx_profiles_company ON public.profiles(company_id);
CREATE INDEX IF NOT EXISTS idx_tickets_number ON public.tickets(ticket_number);
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON public.tickets(requester_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned ON public.tickets(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tickets_department ON public.tickets(department_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON public.tickets(created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_category ON public.tickets(category_id, subcategory_id);
CREATE INDEX IF NOT EXISTS idx_tickets_subcategory ON public.tickets(subcategory_id);
CREATE INDEX IF NOT EXISTS idx_messages_ticket ON public.ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS idx_messages_author ON public.ticket_messages(author_id);
CREATE INDEX IF NOT EXISTS idx_messages_internal ON public.ticket_messages(is_internal);
CREATE INDEX IF NOT EXISTS idx_attachments_ticket ON public.ticket_attachments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_attachments_message ON public.ticket_attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_attachments_uploaded_by ON public.ticket_attachments(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_activity_ticket ON public.ticket_activity(ticket_id);
CREATE INDEX IF NOT EXISTS idx_activity_actor ON public.ticket_activity(actor_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_ticket ON public.notifications(ticket_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by ON public.system_settings(updated_by);

-- =============================================================================
-- SECTION 2: 02_functions_and_triggers.sql
-- =============================================================================

DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.tickets') IS NULL
       OR to_regclass('public.ticket_messages') IS NULL
       OR to_regclass('public.ticket_activity') IS NULL
       OR to_regclass('public.audit_logs') IS NULL
       OR to_regclass('public.ticket_number_seq') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Core schema objects missing. Apply 01_init_schema.sql first.';
    END IF;
END $$;

-- 1. Role Lookup Helpers
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT r.slug
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.role_slug_by_id(p_role_id INT)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT slug
    FROM public.roles
    WHERE id = p_role_id
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, anon, service_role;

REVOKE ALL ON FUNCTION public.role_slug_by_id(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_slug_by_id(INT) TO authenticated, service_role;

-- 2. Profile Triggers
CREATE OR REPLACE FUNCTION public.fn_profiles_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_old_target_role public.app_role;
    v_new_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Profile ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF v_is_trusted_service OR current_setting('app.provisioning_user_id', true) = NEW.id::TEXT THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
            USING ERRCODE = '42501';
    END IF;

    v_old_target_role := public.role_slug_by_id(OLD.role_id);
    v_new_target_role := public.role_slug_by_id(NEW.role_id);

    IF LOWER(NEW.email) <> LOWER(OLD.email) AND v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'Unauthorized: Corporate email address can only be changed by a Super Admin.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Unauthorized: Users cannot change or elevate their own role'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can change user roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_new_target_role = 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Cannot promote accounts to Super Admin via standard profile management'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND (
            v_old_target_role NOT IN ('it_support', 'end_user')
            OR v_new_target_role NOT IN ('it_support', 'end_user')
        ) THEN
            RAISE EXCEPTION 'Forbidden: Admins can only manage IT Support and End-User roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_old_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
            SELECT COUNT(*) INTO v_remaining_super_admins
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'super_admin'
              AND p.is_active = TRUE
              AND p.id <> OLD.id;

            IF v_remaining_super_admins < 1 THEN
                RAISE EXCEPTION 'Forbidden: Cannot demote the last active Super Admin account.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF (NEW.is_active IS DISTINCT FROM OLD.is_active)
       OR (NEW.department_id IS DISTINCT FROM OLD.department_id)
       OR (NEW.company_id IS DISTINCT FROM OLD.company_id) THEN

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can modify account status or directory assignment'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND v_old_target_role NOT IN ('it_support', 'end_user') THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin directory settings or status'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.is_active = FALSE AND OLD.is_active = TRUE THEN
            IF OLD.id = v_caller_id THEN
                RAISE EXCEPTION 'Forbidden: You cannot deactivate your own active account.'
                    USING ERRCODE = '42501';
            END IF;

            IF v_old_target_role = 'super_admin' THEN
                SELECT COUNT(*) INTO v_remaining_super_admins
                FROM public.profiles p
                JOIN public.roles r ON r.id = p.role_id
                WHERE r.slug = 'super_admin'
                  AND p.is_active = TRUE
                  AND p.id <> OLD.id;

                IF v_remaining_super_admins < 1 THEN
                    RAISE EXCEPTION 'Forbidden: Cannot deactivate the last active Super Admin account.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_update ON public.profiles;
CREATE TRIGGER trg_profiles_before_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_update();

CREATE OR REPLACE FUNCTION public.fn_profiles_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID;
BEGIN
    IF current_setting('app.skip_profile_update_audit', true) = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT id INTO v_actor_id FROM public.profiles WHERE id = auth.uid();

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            'role_changed',
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'old_role', public.role_slug_by_id(OLD.role_id)::TEXT,
                'new_role', public.role_slug_by_id(NEW.role_id)::TEXT
            )
        );
    END IF;

    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            CASE WHEN NEW.is_active THEN 'account_reactivated' ELSE 'account_deactivated' END,
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'role', public.role_slug_by_id(NEW.role_id)::TEXT,
                'is_active', NEW.is_active,
                'reason', NULLIF(current_setting('app.audit_reason', true), '')
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_after_update ON public.profiles;
CREATE TRIGGER trg_profiles_after_update
AFTER UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_after_update();

CREATE OR REPLACE FUNCTION public.fn_profiles_before_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
    v_actor_profile_id UUID := NULL;
BEGIN
    v_target_role := public.role_slug_by_id(OLD.role_id);

    IF v_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> OLD.id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service THEN
        IF v_caller_id IS NULL THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
                USING ERRCODE = 'P0001';
        END IF;

        v_caller_role := public.current_user_role();

        IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF current_setting('app.authorized_auth_delete', true) IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'Direct profile deletion is prohibited to prevent orphaned Auth accounts. Use the Supabase Auth Admin API deletion workflow.'
                USING ERRCODE = 'P0001';
        END IF;

        SELECT id INTO v_actor_profile_id
        FROM public.profiles
        WHERE id = v_caller_id
          AND id <> OLD.id;
    ELSE
        BEGIN
            IF NULLIF(current_setting('app.audit_actor_id', true), '') IS NOT NULL THEN
                SELECT id INTO v_actor_profile_id
                FROM public.profiles
                WHERE id = NULLIF(current_setting('app.audit_actor_id', true), '')::UUID
                  AND id <> OLD.id;
            END IF;
        EXCEPTION
            WHEN invalid_text_representation THEN
                v_actor_profile_id := NULL;
        END;
    END IF;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_actor_profile_id,
        'account_deleted',
        'profiles',
        OLD.id::TEXT,
        jsonb_build_object(
            'email', OLD.email,
            'first_name', OLD.first_name,
            'last_name', OLD.last_name,
            'deleted_role', v_target_role::TEXT,
            'was_active', OLD.is_active,
            'deleted_by_role', COALESCE(v_caller_role::TEXT, session_user),
            'reason', NULLIF(current_setting('app.audit_reason', true), '')
        )
    );

    RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_before_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

-- 3. Ticket Triggers
CREATE OR REPLACE FUNCTION public.fn_tickets_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_valid_count
    FROM public.ticket_subcategories
    WHERE id = NEW.subcategory_id
      AND category_id = NEW.category_id;

    IF v_valid_count = 0 THEN
        RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
            USING ERRCODE = '22023';
    END IF;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service
       AND current_setting('app.system_ticket_insert', true) IS DISTINCT FROM 'true' THEN
        v_role := public.current_user_role();
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to create tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role NOT IN ('super_admin', 'admin') THEN
            NEW.requester_id := auth.uid();
            NEW.status := 'New';
            NEW.assigned_to := NULL;
            NEW.resolved_at := NULL;
            NEW.closed_at := NULL;
            NEW.request_source := 'portal';
        END IF;
    END IF;

    NEW.ticket_number := 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
    NEW.created_at := NOW();
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_insert ON public.tickets;
CREATE TRIGGER trg_tickets_before_insert
BEFORE INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Ticket ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.ticket_number <> OLD.ticket_number THEN
        RAISE EXCEPTION 'Ticket numbers are immutable and cannot be changed'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    v_role := public.current_user_role();

    IF NOT v_is_trusted_service THEN
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.priority <> OLD.priority
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can adjust ticket priority after creation'
                USING ERRCODE = '42501';
        END IF;

        IF v_role = 'end_user' THEN
            IF OLD.requester_id IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: End-Users can only update their own tickets.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.category_id <> OLD.category_id
               OR NEW.subcategory_id <> OLD.subcategory_id
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: End-Users cannot modify submitted ticket metadata directly; add a public reply instead.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.status <> OLD.status THEN
                IF NOT (OLD.status = 'Resolved' AND NEW.status IN ('Closed', 'Reopened')) THEN
                    RAISE EXCEPTION 'End-Users may only confirm closure or reopen a ticket that is currently Resolved.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;

        IF v_role = 'it_support' THEN
            IF OLD.assigned_to IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: IT Support can only update tickets assigned to them.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot modify original requester submission fields.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF NEW.category_id <> OLD.category_id OR NEW.subcategory_id <> OLD.subcategory_id THEN
        SELECT COUNT(*) INTO v_valid_count
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id
          AND category_id = NEW.category_id;

        IF v_valid_count = 0 THEN
            RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        NEW.resolved_at := NOW();
    END IF;

    IF (OLD.status = 'Resolved' OR OLD.status = 'Closed')
       AND (NEW.status = 'In Progress' OR NEW.status = 'Reopened') THEN
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
    END IF;

    IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly close tickets. End-User confirmation of resolution is required.'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be Resolved before it can be Closed.'
                USING ERRCODE = '42501';
        END IF;

        NEW.closed_at := NOW();
        IF NEW.resolved_at IS NULL THEN
            NEW.resolved_at := NOW();
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_update ON public.tickets;
CREATE TRIGGER trg_tickets_before_update
BEFORE UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_update();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        old_value,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.id,
        NEW.requester_id,
        NEW.requester_name,
        'created',
        NULL,
        NEW.status::TEXT,
        'Ticket submitted via ' || NEW.request_source::TEXT || '. Initial Priority: ' || NEW.priority::TEXT,
        NEW.created_at
    );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_insert ON public.tickets;
CREATE TRIGGER trg_tickets_after_insert
AFTER INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := NULL;
    v_actor_name VARCHAR(150) := 'System';
BEGIN
    IF auth.uid() IS NOT NULL THEN
        SELECT p.id, LEFT(TRIM(p.first_name || ' ' || p.last_name), 150)
        INTO v_actor_id, v_actor_name
        FROM public.profiles p
        WHERE p.id = auth.uid();

        v_actor_name := COALESCE(NULLIF(v_actor_name, ''), 'Authenticated User');
    END IF;

    IF NEW.status <> OLD.status THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'status_changed',
            OLD.status::TEXT,
            NEW.status::TEXT,
            'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"',
            NOW()
        );
    END IF;

    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'assigned',
            OLD.assigned_to::TEXT,
            NEW.assigned_to::TEXT,
            CASE WHEN NEW.assigned_to IS NOT NULL THEN 'Ticket assigned to technician.' ELSE 'Ticket unassigned.' END,
            NOW()
        );
    END IF;

    IF NEW.priority <> OLD.priority THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'priority_changed',
            OLD.priority::TEXT,
            NEW.priority::TEXT,
            'Priority changed from "' || OLD.priority::TEXT || '" to "' || NEW.priority::TEXT || '"',
            NOW()
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_update ON public.tickets;
CREATE TRIGGER trg_tickets_after_update
AFTER UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_update();

-- 4. Ticket Message Triggers
CREATE OR REPLACE FUNCTION public.fn_ticket_messages_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_profile_name TEXT;
    v_role_name VARCHAR(50);
    v_role_slug public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.body IS NULL OR TRIM(NEW.body) = '' THEN
        RAISE EXCEPTION 'Message body cannot be empty.'
            USING ERRCODE = '22023';
    END IF;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service THEN
        SELECT
            TRIM(p.first_name || ' ' || p.last_name),
            r.name,
            r.slug
        INTO v_profile_name, v_role_name, v_role_slug
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE p.id = v_caller_id
          AND p.is_active = TRUE
        LIMIT 1;

        IF v_role_slug IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to post messages.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role_slug = 'end_user' AND NEW.is_internal = TRUE THEN
            RAISE EXCEPTION 'Unauthorized: End-Users cannot create private internal work notes.'
                USING ERRCODE = '42501';
        END IF;

        NEW.author_id := v_caller_id;
        NEW.author_name := LEFT(COALESCE(NULLIF(v_profile_name, ''), 'User'), 150);
        NEW.author_role := COALESCE(v_role_name, 'End User');
    END IF;

    NEW.created_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_before_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_before_insert
BEFORE INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_before_insert();

CREATE OR REPLACE FUNCTION public.fn_ticket_messages_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.tickets
    SET updated_at = NOW()
    WHERE id = NEW.ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.ticket_id,
        NEW.author_id,
        NEW.author_name,
        'comment_added',
        CASE WHEN NEW.is_internal THEN 'internal_note' ELSE 'public_reply' END,
        CASE WHEN NEW.is_internal THEN 'Private internal work note added by technician.' ELSE 'Public reply added to conversation.' END,
        NOW()
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_after_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_after_insert
AFTER INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_after_insert();

-- 5. Forgot Password Request RPC
CREATE OR REPLACE FUNCTION public.submit_forgot_password_request(
    p_full_name TEXT,
    p_email TEXT,
    p_department_name TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
    ticket_id UUID,
    ticket_number VARCHAR(30)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_category_id INT;
    v_subcategory_id INT;
    v_input_dept_id INT := NULL;
    v_profile_dept_id INT := NULL;
    v_user_id UUID := NULL;
    v_ticket_id UUID;
    v_ticket_number VARCHAR(30);
    v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 1000);
BEGIN
    IF v_clean_name = '' OR LENGTH(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'Full Name is required (max 150 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Valid company email address is required'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_category_id
    FROM public.ticket_categories
    WHERE name = 'Account/Access'
    LIMIT 1;

    SELECT id INTO v_subcategory_id
    FROM public.ticket_subcategories
    WHERE category_id = v_category_id
      AND name = 'Password or Login Issue'
    LIMIT 1;

    IF v_category_id IS NULL OR v_subcategory_id IS NULL THEN
        SELECT s.category_id, s.id INTO v_category_id, v_subcategory_id
        FROM public.ticket_subcategories s
        ORDER BY s.id
        LIMIT 1;
    END IF;

    IF p_department_name IS NOT NULL AND TRIM(p_department_name) <> '' THEN
        SELECT id INTO v_input_dept_id
        FROM public.departments
        WHERE LOWER(name) = LOWER(TRIM(p_department_name))
          AND is_active = TRUE
        LIMIT 1;
    END IF;

    SELECT id, department_id
    INTO v_user_id, v_profile_dept_id
    FROM public.profiles
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

    PERFORM set_config('app.system_ticket_insert', 'true', true);

    INSERT INTO public.tickets (
        requester_id,
        requester_name,
        requester_email,
        department_id,
        category_id,
        subcategory_id,
        subject,
        description,
        priority,
        status,
        request_source
    ) VALUES (
        v_user_id,
        v_clean_name,
        v_clean_email,
        COALESCE(v_profile_dept_id, v_input_dept_id),
        v_category_id,
        v_subcategory_id,
        'Password Change Request',
        CASE
            WHEN v_clean_reason <> ''
            THEN 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Reason: ' || v_clean_reason
            ELSE 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Identity verification required.'
        END,
        'Medium',
        'New',
        'forgot_password'
    )
    RETURNING id, public.tickets.ticket_number INTO v_ticket_id, v_ticket_number;

    PERFORM set_config('app.system_ticket_insert', '', true);

    RETURN QUERY SELECT v_ticket_id, v_ticket_number;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- =============================================================================
-- SECTION 3: 03_rls_security_policies.sql
-- =============================================================================

-- Preflight Guard
DO $$
BEGIN
    IF to_regprocedure('public.current_user_role()') IS NULL
       OR to_regprocedure('public.role_slug_by_id(integer)') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Role helper functions missing. Apply 02_functions_and_triggers.sql first.';
    END IF;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- 1. Profiles
DROP POLICY IF EXISTS "profiles_select_own_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_own_or_staff"
ON public.profiles FOR SELECT
TO authenticated
USING (
    id = auth.uid()
    OR public.current_user_role() IN ('super_admin', 'admin')
    OR (
        public.current_user_role() = 'it_support'
        AND EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.assigned_to = auth.uid()
              AND t.requester_id = profiles.id
        )
    )
);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
ON public.profiles FOR UPDATE
TO authenticated
USING (id = auth.uid() AND is_active = TRUE)
WITH CHECK (id = auth.uid() AND is_active = TRUE);

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_insert" ON public.profiles;
CREATE POLICY "profiles_admin_insert"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (
    (
        public.current_user_role() = 'super_admin'
        AND public.role_slug_by_id(role_id) IN ('admin', 'it_support', 'end_user')
    )
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

-- 2. Companies & Departments
DROP POLICY IF EXISTS "companies_read" ON public.companies;
CREATE POLICY "companies_read"
ON public.companies FOR SELECT
TO authenticated, anon
USING (TRUE);

DROP POLICY IF EXISTS "companies_admin_write" ON public.companies;
DROP POLICY IF EXISTS "companies_super_admin_write" ON public.companies;
CREATE POLICY "companies_super_admin_write"
ON public.companies FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

DROP POLICY IF EXISTS "departments_read_all" ON public.departments;
CREATE POLICY "departments_read_all"
ON public.departments FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "departments_admin_write" ON public.departments;
CREATE POLICY "departments_admin_write"
ON public.departments FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 3. Roles
DROP POLICY IF EXISTS "roles_read" ON public.roles;
CREATE POLICY "roles_read"
ON public.roles FOR SELECT
TO authenticated
USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "roles_super_admin_write" ON public.roles;
CREATE POLICY "roles_super_admin_write"
ON public.roles FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

-- 4. Categories & Subcategories
DROP POLICY IF EXISTS "categories_read_all" ON public.ticket_categories;
CREATE POLICY "categories_read_all"
ON public.ticket_categories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "categories_admin_write" ON public.ticket_categories;
CREATE POLICY "categories_admin_write"
ON public.ticket_categories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_read_all" ON public.ticket_subcategories;
CREATE POLICY "subcategories_read_all"
ON public.ticket_subcategories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_admin_write" ON public.ticket_subcategories;
CREATE POLICY "subcategories_admin_write"
ON public.ticket_subcategories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 5. Tickets
DROP POLICY IF EXISTS "tickets_select" ON public.tickets;
CREATE POLICY "tickets_select"
ON public.tickets FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_insert" ON public.tickets;
CREATE POLICY "tickets_insert"
ON public.tickets FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_update" ON public.tickets;
CREATE POLICY "tickets_update"
ON public.tickets FOR UPDATE
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
)
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 6. Ticket Messages
DROP POLICY IF EXISTS "messages_select" ON public.ticket_messages;
CREATE POLICY "messages_select"
ON public.ticket_messages FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "messages_insert" ON public.ticket_messages;
CREATE POLICY "messages_insert"
ON public.ticket_messages FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND author_id = auth.uid()
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 7. Ticket Attachments
DROP POLICY IF EXISTS "attachments_select" ON public.ticket_attachments;
CREATE POLICY "attachments_select"
ON public.ticket_attachments FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "attachments_insert" ON public.ticket_attachments;
CREATE POLICY "attachments_insert"
ON public.ticket_attachments FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND uploaded_by = auth.uid()
    AND (
        message_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.ticket_messages m
            WHERE m.id = ticket_attachments.message_id
              AND m.ticket_id = ticket_attachments.ticket_id
        )
    )
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 8. Ticket Activity
DROP POLICY IF EXISTS "activity_select" ON public.ticket_activity;
CREATE POLICY "activity_select"
ON public.ticket_activity FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_activity.ticket_id
              AND t.requester_id = auth.uid()
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_activity.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 9. Notifications
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own"
ON public.notifications FOR ALL
TO authenticated
USING (public.current_user_role() IS NOT NULL AND user_id = auth.uid())
WITH CHECK (public.current_user_role() IS NOT NULL AND user_id = auth.uid());

-- 10. Audit Logs
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'));

-- 11. System Settings
DROP POLICY IF EXISTS "settings_read" ON public.system_settings;
CREATE POLICY "settings_read"
ON public.system_settings FOR SELECT
TO authenticated, anon
USING (is_public = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "settings_admin_modify" ON public.system_settings;
DROP POLICY IF EXISTS "settings_super_admin_all" ON public.system_settings;
DROP POLICY IF EXISTS "settings_admin_update_authorized" ON public.system_settings;

CREATE POLICY "settings_super_admin_all"
ON public.system_settings FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

CREATE POLICY "settings_admin_update_authorized"
ON public.system_settings FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
)
WITH CHECK (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
);

-- =============================================================================
-- SECTION 4: 04_seed_data.sql
-- =============================================================================

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.roles') IS NULL
       OR to_regclass('public.companies') IS NULL
       OR to_regclass('public.departments') IS NULL
       OR to_regclass('public.ticket_categories') IS NULL
       OR to_regclass('public.ticket_subcategories') IS NULL
       OR to_regclass('public.system_settings') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Reference tables missing. Apply 01_init_schema.sql first.';
    END IF;
END $$;

-- 1. Roles
INSERT INTO public.roles (name, slug, description) VALUES
('Super Admin', 'super_admin', 'Full system access, global configuration, and security management.'),
('Admin', 'admin', 'Account workflows, category administration, and analytics.'),
('IT Support', 'it_support', 'Ticket resolution, progress updates, and internal work notes.'),
('End User', 'end_user', 'Creates tickets, tracks status, and responds via public replies.')
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description;

-- 2. Companies & Departments
INSERT INTO public.companies (name, code)
SELECT 'Linaheim Corporate', 'LINA'
WHERE NOT EXISTS (
    SELECT 1 FROM public.companies
    WHERE name = 'Linaheim Corporate' OR code = 'LINA'
);

UPDATE public.departments
SET name = 'Learning & Development'
WHERE name = 'Learning in Development';

UPDATE public.departments d
SET company_id = c.id
FROM public.companies c
WHERE c.code = 'LINA'
  AND d.company_id IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.departments d2
      WHERE d2.company_id = c.id AND LOWER(d2.name) = LOWER(d.name)
  );

INSERT INTO public.departments (company_id, name, is_active)
SELECT c.id, dept.name, TRUE
FROM (
  SELECT 'HR' AS name
  UNION ALL SELECT 'IT'
  UNION ALL SELECT 'Payroll'
  UNION ALL SELECT 'Learning & Development'
  UNION ALL SELECT 'Legal'
  UNION ALL SELECT 'Procurement'
  UNION ALL SELECT 'Property'
  UNION ALL SELECT 'Finance'
) AS dept
CROSS JOIN public.companies c
WHERE c.code = 'LINA'
ON CONFLICT (company_id, name) DO NOTHING;

-- 3. Categories & Subcategories
INSERT INTO public.ticket_categories (name, description, display_order, is_active) VALUES
('Hardware', 'Issues involving desktop PCs, laptops, peripherals, and physical devices.', 1, TRUE),
('Software', 'Application errors, crashes, installs, and software configuration.', 2, TRUE),
('Network/Internet', 'Connectivity, Wi-Fi, VPN, and corporate network access.', 3, TRUE),
('Email/Outlook', 'Mailbox access, sending/receiving faults, and Outlook client issues.', 4, TRUE),
('Account/Access', 'User accounts, permissions, password requests, and credentials.', 5, TRUE),
('Printer', 'Network and local printing devices, paper jams, and print quality.', 6, TRUE),
('System/Application', 'Core enterprise portals, ERP, and internal line-of-business systems.', 7, TRUE),
('Other', 'General IT inquiries, consultations, and miscellaneous assistance.', 8, TRUE)
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, display_order = EXCLUDED.display_order;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Computer Won''t Turn On', 1 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Slow Computer', 2 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Keyboard or Mouse Issue', 3 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Monitor Issue', 4 FROM public.ticket_categories WHERE name = 'Hardware'
UNION ALL SELECT id, 'Other Hardware Issue', 5 FROM public.ticket_categories WHERE name = 'Hardware'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Application Error', 1 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Software Installation', 2 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Application Not Responding', 3 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Software Update', 4 FROM public.ticket_categories WHERE name = 'Software'
UNION ALL SELECT id, 'Other Software Issue', 5 FROM public.ticket_categories WHERE name = 'Software'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'No Internet Connection', 1 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Slow Internet', 2 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Wi-Fi Connection', 3 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Network Access', 4 FROM public.ticket_categories WHERE name = 'Network/Internet'
UNION ALL SELECT id, 'Other Network Issue', 5 FROM public.ticket_categories WHERE name = 'Network/Internet'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Cannot Send Email', 1 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Cannot Receive Email', 2 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Outlook Won''t Open', 3 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Email Account Access', 4 FROM public.ticket_categories WHERE name = 'Email/Outlook'
UNION ALL SELECT id, 'Other Email Issue', 5 FROM public.ticket_categories WHERE name = 'Email/Outlook'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Password or Login Issue', 1 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Account Locked', 2 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Access Permission', 3 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'New System Access', 4 FROM public.ticket_categories WHERE name = 'Account/Access'
UNION ALL SELECT id, 'Other Account Issue', 5 FROM public.ticket_categories WHERE name = 'Account/Access'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'Printer Offline', 1 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Paper Jam', 2 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Nothing Prints', 3 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Poor Print Quality', 4 FROM public.ticket_categories WHERE name = 'Printer'
UNION ALL SELECT id, 'Other Printer Issue', 5 FROM public.ticket_categories WHERE name = 'Printer'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'System Error', 1 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Application Access', 2 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'System Performance', 3 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Unexpected Behavior', 4 FROM public.ticket_categories WHERE name = 'System/Application'
UNION ALL SELECT id, 'Other System Issue', 5 FROM public.ticket_categories WHERE name = 'System/Application'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order)
SELECT id, 'General IT Issue', 1 FROM public.ticket_categories WHERE name = 'Other'
ON CONFLICT (category_id, name) DO NOTHING;

-- 4. System Settings
INSERT INTO public.system_settings (setting_key, setting_value, setting_group, description, is_public) VALUES
('organization_name', 'Linaheim Corporate', 'general', 'Company display title in headers and emails.', TRUE),
('helpdesk_contact_email', 'it-support@linaheim.com', 'general', 'Public IT contact email address.', TRUE),
('ticket_auto_assignment', 'false', 'tickets', 'Automatically route tickets to available technicians.', FALSE),
('max_file_upload_mb', '10', 'storage', 'Maximum file attachment size limit in Megabytes.', TRUE),
('allowed_mime_types', 'image/png,image/jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'storage', 'Allowed file upload formats.', TRUE),
('session_timeout_minutes', '60', 'security', 'Inactivity duration before automatic sign out.', FALSE)
ON CONFLICT (setting_key) DO UPDATE SET description = EXCLUDED.description;

-- 5. Profiles Role Backfill
DO $$
DECLARE
    v_active_sa_count INT;
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role'
    ) THEN
        UPDATE public.profiles p
        SET role_id = r.id
        FROM public.roles r
        WHERE p.role_id IS NULL
          AND (
              LOWER(p.role) = LOWER(r.slug::TEXT)
              OR LOWER(p.role) = LOWER(r.name)
          );
    END IF;

    UPDATE public.profiles
    SET role_id = (SELECT id FROM public.roles WHERE slug = 'end_user' LIMIT 1)
    WHERE role_id IS NULL;

    SELECT COUNT(*) INTO v_active_sa_count
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE r.slug = 'super_admin' AND p.is_active = TRUE;

    IF v_active_sa_count = 0 THEN
        RAISE NOTICE 'No active super_admin profile exists yet. Promote your single designated owner account explicitly in SQL Editor via UPDATE public.profiles SET role_id = (SELECT id FROM public.roles WHERE slug = ''super_admin'') WHERE email = ''<owner@company.com>'';';
    END IF;
END $$;

-- =============================================================================
-- SECTION 5: 06_admin_provision_user.sql
-- =============================================================================

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.companies') IS NULL
       OR to_regclass('public.departments') IS NULL
       OR to_regclass('public.audit_logs') IS NULL
       OR to_regprocedure('public.current_user_role()') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql through 04_seed_data.sql before 06_admin_provision_user.sql.';
    END IF;
END $$;

-- 1. Authorize Provision RPC
DROP FUNCTION IF EXISTS public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_authorize_provision(
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_resolved_department_id INT := p_department_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();

    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can provision accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target role is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%" — ensure seed data (Migration 04) is applied', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF v_resolved_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = v_resolved_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', v_resolved_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(email) = v_clean_email) THEN
        RAISE EXCEPTION 'Conflict: An account profile with email "%" already exists', v_clean_email
            USING ERRCODE = '23505';
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'actor_role', v_caller_role::TEXT,
        'email', v_clean_email,
        'first_name', v_clean_first_name,
        'last_name', v_clean_last_name,
        'phone_number', v_clean_phone,
        'role_id', v_target_role_id,
        'role_slug', p_role_slug::TEXT,
        'company_id', v_resolved_company_id,
        'department_id', v_resolved_department_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- 2. Complete Provisioning RPC
DROP FUNCTION IF EXISTS public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_complete_user_provisioning(
    p_actor_id UUID,
    p_new_user_id UUID,
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: admin_complete_user_provisioning requires trusted service_role execution'
            USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL OR p_new_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_actor_id and p_new_user_id are required'
            USING ERRCODE = '22023';
    END IF;

    IF p_actor_id = p_new_user_id THEN
        RAISE EXCEPTION 'Forbidden: Self-provisioning / self-promotion is not permitted'
            USING ERRCODE = '42501';
    END IF;

    SELECT r.slug INTO v_actor_role
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_actor_id
      AND p.is_active = TRUE
    LIMIT 1;

    IF v_actor_role IS NULL OR v_actor_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Provisioning actor is not an active Admin or Super Admin'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL OR p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_actor_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_new_user_id) THEN
        RAISE EXCEPTION 'Foreign Key Error: auth.users record (%) does not exist', p_new_user_id
            USING ERRCODE = '23503';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%"', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF p_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = p_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', p_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    PERFORM set_config('app.provisioning_user_id', p_new_user_id::TEXT, true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    INSERT INTO public.profiles (
        id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        p_new_user_id,
        v_clean_email,
        v_clean_first_name,
        v_clean_last_name,
        v_clean_phone,
        v_target_role_id,
        p_department_id,
        v_resolved_company_id,
        TRUE,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        phone_number = EXCLUDED.phone_number,
        role_id = EXCLUDED.role_id,
        department_id = EXCLUDED.department_id,
        company_id = EXCLUDED.company_id,
        is_active = TRUE,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        p_actor_id,
        'account_provisioned',
        'profiles',
        p_new_user_id::TEXT,
        jsonb_build_object(
            'email', v_clean_email,
            'first_name', v_clean_first_name,
            'last_name', v_clean_last_name,
            'role', p_role_slug::TEXT,
            'department_id', p_department_id,
            'company_id', v_resolved_company_id,
            'provisioned_by_role', v_actor_role::TEXT,
            'mechanism', 'supabase_auth_admin_api'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_new_user_id,
        'email', v_clean_email,
        'role', p_role_slug::TEXT
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO service_role;

-- 3. Legacy Direct-RPC Guard
DROP FUNCTION IF EXISTS public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_provision_user(
    p_email TEXT,
    p_password TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF p_password IS NULL OR LENGTH(p_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: Password must be at least 8 characters long'
            USING ERRCODE = '22023';
    END IF;

    PERFORM public.admin_authorize_provision(
        p_email => p_email,
        p_first_name => p_first_name,
        p_last_name => p_last_name,
        p_role_slug => p_role_slug,
        p_department_id => p_department_id,
        p_company_id => p_company_id,
        p_phone_number => p_phone_number
    );

    RAISE EXCEPTION 'Direct SQL inserts into auth.users are disabled for GoTrue safety. Deploy and invoke the admin-provision-user Supabase Edge Function (Auth Admin API).'
        USING ERRCODE = '0A000';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated;

-- =============================================================================
-- SECTION 6: 07_fix_user_deletion_and_rbac.sql
-- =============================================================================

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regprocedure('public.current_user_role()') IS NULL
       OR to_regprocedure('public.fn_profiles_before_delete()') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql, 02_functions_and_triggers.sql, and 03_rls_security_policies.sql before 07_fix_user_deletion_and_rbac.sql.';
    END IF;
END $$;

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;

-- 1. Reconcile Foreign Keys
ALTER TABLE public.tickets ALTER COLUMN requester_id DROP NOT NULL;
ALTER TABLE public.tickets ALTER COLUMN assigned_to DROP NOT NULL;
ALTER TABLE public.ticket_messages ALTER COLUMN author_id DROP NOT NULL;
ALTER TABLE public.ticket_attachments ALTER COLUMN uploaded_by DROP NOT NULL;
ALTER TABLE public.ticket_activity ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.audit_logs ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE public.system_settings ALTER COLUMN updated_by DROP NOT NULL;

DO $$
DECLARE
    fk_spec RECORD;
    existing_fk RECORD;
BEGIN
    FOR fk_spec IN
        SELECT * FROM (VALUES
            ('tickets',            'requester_id', 'fk_tickets_requester_profile'),
            ('tickets',            'assigned_to',  'fk_tickets_assigned_profile'),
            ('ticket_messages',    'author_id',    'fk_ticket_messages_author_profile'),
            ('ticket_attachments', 'uploaded_by',  'fk_ticket_attachments_uploader_profile'),
            ('ticket_activity',    'actor_id',     'fk_ticket_activity_actor_profile'),
            ('audit_logs',         'actor_id',     'fk_audit_logs_actor_profile'),
            ('system_settings',    'updated_by',   'fk_system_settings_updated_by_profile')
        ) AS t(tbl_name, col_name, target_conname)
    LOOP
        FOR existing_fk IN
            SELECT con.conname, con.confdeltype
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND nsp.nspname = 'public'
              AND rel.relname = fk_spec.tbl_name
              AND att.attname = fk_spec.col_name
              AND array_length(con.conkey, 1) = 1
        LOOP
            IF existing_fk.confdeltype <> 'n' THEN
                EXECUTE format(
                    'ALTER TABLE public.%I DROP CONSTRAINT %I;',
                    fk_spec.tbl_name,
                    existing_fk.conname
                );
            END IF;
        END LOOP;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint con
            JOIN pg_class rel ON rel.oid = con.conrelid
            JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
            JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND nsp.nspname = 'public'
              AND rel.relname = fk_spec.tbl_name
              AND att.attname = fk_spec.col_name
              AND con.confdeltype = 'n'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.profiles(id) ON DELETE SET NULL;',
                fk_spec.tbl_name,
                fk_spec.target_conname,
                fk_spec.col_name
            );
        END IF;
    END LOOP;

    FOR existing_fk IN
        SELECT con.conname, con.confdeltype
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'notifications'
          AND att.attname = 'user_id'
    LOOP
        IF existing_fk.confdeltype <> 'c' THEN
            EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I;', existing_fk.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'notifications'
          AND att.attname = 'user_id'
          AND con.confdeltype = 'c'
    ) THEN
        ALTER TABLE public.notifications
        ADD CONSTRAINT fk_notifications_user_profile
        FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    END IF;

    FOR existing_fk IN
        SELECT con.conname, con.confdeltype
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'profiles'
          AND att.attname = 'id'
    LOOP
        IF existing_fk.confdeltype <> 'c' THEN
            EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I;', existing_fk.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = con.conkey[1]
        WHERE con.contype = 'f'
          AND nsp.nspname = 'public'
          AND rel.relname = 'profiles'
          AND att.attname = 'id'
          AND con.confdeltype = 'c'
    ) THEN
        ALTER TABLE public.profiles
        ADD CONSTRAINT fk_profiles_auth_users
        FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- 2. Targeted Removal of Legacy Trigger
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT
            t.tgname AS trigger_name,
            p.proname AS function_name,
            p.prosrc AS function_source
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE NOT t.tgisinternal
          AND n.nspname = 'public'
          AND c.relname = 'profiles'
          AND (t.tgtype & 8) = 8
          AND t.tgname <> 'trg_profiles_before_delete'
    LOOP
        IF r.function_source ILIKE '%You are not authorized to delete this profile%' THEN
            EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.profiles;', r.trigger_name);
            RAISE NOTICE 'Removed identified legacy profile-delete blocker trigger "%" (function "%").', r.trigger_name, r.function_name;
        ELSE
            RAISE WARNING 'Preserved unrecognized DELETE trigger "%" (function "%") on public.profiles — inspect manually with run_all.sql.', r.trigger_name, r.function_name;
        END IF;
    END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

-- 3. Deactivation RPC
DROP FUNCTION IF EXISTS public.admin_set_user_active_status(UUID, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public.admin_set_user_active_status(
    p_target_user_id UUID,
    p_is_active BOOLEAN,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_old_active BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id IS NULL OR p_is_active IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_target_user_id and p_is_active are required'
            USING ERRCODE = '22023';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can manage account status'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id = v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: You cannot modify your own active status'
            USING ERRCODE = '42501';
    END IF;

    SELECT r.slug, p.email, p.is_active
    INTO v_target_role, v_target_email, v_old_active
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'super_admin' THEN
        IF v_caller_role <> 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Super Admin account status'
                USING ERRCODE = '42501';
        END IF;

        IF p_is_active = FALSE AND v_old_active = TRUE THEN
            SELECT COUNT(*) INTO v_remaining_super_admins
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'super_admin'
              AND p.is_active = TRUE
              AND p.id <> p_target_user_id;

            IF v_remaining_super_admins < 1 THEN
                RAISE EXCEPTION 'Forbidden: Cannot deactivate the last active Super Admin account.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF v_caller_role = 'admin' AND v_target_role NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only activate or deactivate IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.provisioning_user_id', p_target_user_id::TEXT, true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET is_active = p_is_active,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        CASE WHEN p_is_active THEN 'account_reactivated' ELSE 'account_deactivated' END,
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'email', v_target_email,
            'role', v_target_role::TEXT,
            'previous_is_active', v_old_active,
            'is_active', p_is_active,
            'changed_by_role', v_caller_role::TEXT,
            'reason', NULLIF(TRIM(COALESCE(p_reason, '')), '')
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'email', v_target_email,
        'role', v_target_role::TEXT,
        'is_active', p_is_active
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_active_status(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_active_status(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- 4. Super-Admin Permanent Deletion Guard RPCs
DROP FUNCTION IF EXISTS public.admin_authorize_user_deletion(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_authorize_user_deletion(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_target_active BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_target_user_id is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_user_id = v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT r.slug, p.email, p.is_active
    INTO v_target_role, v_target_email, v_target_active
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role = 'super_admin' AND v_target_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> p_target_user_id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'target_user_id', p_target_user_id,
        'email', v_target_email,
        'role', v_target_role::TEXT,
        'reason', NULLIF(TRIM(COALESCE(p_reason, '')), '')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_delete_user(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_delete_user(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    PERFORM public.admin_authorize_user_deletion(
        p_target_user_id => p_target_user_id,
        p_reason => p_reason
    );

    RAISE EXCEPTION 'Direct SQL deletion from auth.users is disabled for GoTrue safety. Invoke the admin-provision-user Edge Function (action: delete_user) or delete via Supabase Dashboard -> Authentication -> Users.'
        USING ERRCODE = '0A000';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_stamp_deletion_audit(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.admin_stamp_deletion_audit(
    p_actor_id UUID,
    p_deleted_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: service_role required'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.audit_logs
    SET actor_id = COALESCE(actor_id, p_actor_id),
        details = COALESCE(details, '{}'::JSONB) || jsonb_build_object(
            'authorized_by_super_admin', p_actor_id,
            'reason', COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), details->>'reason')
        )
    WHERE id = (
        SELECT id
        FROM public.audit_logs
        WHERE action = 'account_deleted'
          AND entity_type = 'profiles'
          AND entity_id = p_deleted_user_id::TEXT
        ORDER BY created_at DESC, id DESC
        LIMIT 1
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_stamp_deletion_audit(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_stamp_deletion_audit(UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
```

---

## C. Non-SQL Requirements (Supabase Auth Admin API Edge Function)

### Why SQL Alone Cannot Complete Supabase Auth Admin Operations

PostgreSQL SQL migrations in the `public` schema **cannot safely replace the Supabase Auth Admin API** (`GoTrue`) for three operations:

1. **Creating accounts (`auth.admin.createUser`)**: Direct SQL `INSERT`s into `auth.users` and `auth.identities` bypass GoTrue's internal schema validations, password hash parameters, identity provider linking, and future GoTrue migrations.
2. **Banning / unbanning Auth refresh tokens (`auth.admin.updateUserById`)**: While `public.admin_set_user_active_status` immediately locks out deactivated users from every `public.*` table via RLS (`public.current_user_role() IS NOT NULL`), calling `auth.admin.updateUserById(id, { ban_duration })` ensures GoTrue also revokes token refreshes at the Auth layer.
3. **Permanently deleting Auth accounts (`auth.admin.deleteUser`)**: Deleting through GoTrue's Admin API cleanly purges `auth.users`, `auth.identities`, `auth.sessions`, `auth.refresh_tokens`, and `auth.mfa_factors`, and cascades into `public.profiles` (`ON DELETE CASCADE`) where `trg_profiles_before_delete` records `account_deleted` in `public.audit_logs` and `ON DELETE SET NULL` preserves all tickets, replies, work notes, attachments, and activity rows.

### Two-Layer Security Architecture (Zero Client Secret Exposure)

1. **Frontend ([authCore.js](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js))**: Uses **only** the public anon/publishable key (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY`) and calls `supabase.functions.invoke('admin-provision-user', { body })`, which automatically attaches the signed-in caller's `Authorization: Bearer <access_token>` header. **Never add `SUPABASE_SERVICE_ROLE_KEY` to `.env` or any `VITE_` variable.**
2. **Edge Function ([index.ts](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts))**:
   - Verifies the caller's JWT with GoTrue (`callerClient.auth.getUser()`).
   - Executes [`public.admin_authorize_provision`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql#L29-L148) or [`public.admin_authorize_user_deletion`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql#L363-L433) **as the authenticated caller** so PostgreSQL enforces the 4-role RBAC rules (`Super Admin` -> `Admin`/`IT Support`/`End-User`; `Admin` -> `IT Support`/`End-User`; no self-delete; no last-`Super Admin` removal).
   - Calls `supabaseAdmin.auth.admin.createUser` / `updateUserById` / `deleteUser` using the server-only `SUPABASE_SERVICE_ROLE_KEY` auto-injected by the Supabase Edge runtime.
   - Calls `service_role`-only [`public.admin_complete_user_provisioning`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql#L163-L315) to upsert `public.profiles` + write `public.audit_logs`, and **automatically rolls back (`auth.admin.deleteUser(newUserId)`) if profile synchronization fails**, preventing orphaned Auth users.

### Complete Edge Function: `supabase/functions/admin-provision-user/index.ts`

Source file: [index.ts](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts)

```ts
// =============================================================================
// Linaheim IT Helpdesk - Supabase Edge Function: admin-provision-user
// File: supabase/functions/admin-provision-user/index.ts
//
// Trusted server-side account management using the official Supabase Auth Admin API:
//   - action: "provision"         -> admin_authorize_provision + auth.admin.createUser
//                                    + admin_complete_user_provisioning (with rollback)
//   - action: "set_active_status" -> admin_set_user_active_status + auth.admin.updateUserById (ban/unban)
//   - action: "delete_user"       -> admin_authorize_user_deletion + auth.admin.deleteUser
//                                    + admin_stamp_deletion_audit
//
// SECURITY INVARIANTS:
//   - SUPABASE_SERVICE_ROLE_KEY exists ONLY in the Edge Function runtime (auto-injected
//     by Supabase) and is NEVER exposed to frontend code or VITE_* env variables.
//   - Every request MUST carry the caller's Supabase session JWT in Authorization: Bearer <jwt>,
//     and caller identity + 4-role RBAC are verified both via callerClient.auth.getUser()
//     and inside PostgreSQL SECURITY DEFINER authorization RPCs.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type AppRole = 'super_admin' | 'admin' | 'it_support' | 'end_user';

interface ProvisionRequest {
  action?: 'provision' | 'set_active_status' | 'delete_user';
  // For action = 'provision' (default if omitted)
  email?: string;
  password?: string;
  first_name?: string;
  last_name?: string;
  role_slug?: AppRole;
  department_id?: number | null;
  company_id?: number | null;
  phone_number?: string | null;
  // For action = 'set_active_status' | 'delete_user'
  target_user_id?: string;
  is_active?: boolean;
  reason?: string | null;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Edge Function environment variables are missing.', code: 'server_misconfigured' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse(
      { error: 'Unauthorized: Missing caller Bearer token.', code: '42501' },
      401
    );
  }

  // Client scoped strictly to the caller's JWT (enforces RLS & auth.uid() inside RPCs)
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verify caller token with GoTrue before any privileged operation
  const {
    data: { user: callerUser },
    error: callerAuthError,
  } = await callerClient.auth.getUser();

  if (callerAuthError || !callerUser) {
    return jsonResponse(
      { error: 'Unauthorized: Invalid or expired caller session.', code: '42501' },
      401
    );
  }

  let payload: ProvisionRequest;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.', code: '22023' }, 400);
  }

  const action = payload.action || 'provision';

  // Trusted service_role client ONLY for GoTrue Auth Admin API + service_role completion RPCs
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ---------------------------------------------------------------------------
  // ACTION 1: Account Provisioning (Super Admin -> Admin/Tech/User; Admin -> Tech/User)
  // ---------------------------------------------------------------------------
  if (action === 'provision') {
    const password = payload.password || '';
    if (password.length < 8) {
      return jsonResponse(
        { error: 'Temporary password must be at least 8 characters long.', code: '22023' },
        400
      );
    }

    // Step 1: Validate caller RBAC, role escalation rules, company/dept FKs, and email uniqueness
    const { data: authz, error: authzErr } = await callerClient.rpc('admin_authorize_provision', {
      p_email: payload.email ?? '',
      p_first_name: payload.first_name ?? '',
      p_last_name: payload.last_name ?? '',
      p_role_slug: payload.role_slug ?? null,
      p_department_id: payload.department_id ?? null,
      p_company_id: payload.company_id ?? null,
      p_phone_number: payload.phone_number ?? null,
    });

    if (authzErr || !authz?.authorized) {
      const status = authzErr?.code === '42501' ? 403 : authzErr?.code === '23505' ? 409 : 400;
      return jsonResponse(
        {
          error: authzErr?.message || 'Account provisioning authorization failed.',
          code: authzErr?.code || '42501',
        },
        status
      );
    }

    // Step 2: Create Auth user + email identity via official Supabase Auth Admin API
    const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email: authz.email,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: authz.first_name,
        last_name: authz.last_name,
        full_name: `${authz.first_name} ${authz.last_name}`.trim(),
      },
      app_metadata: {
        provider: 'email',
        providers: ['email'],
      },
    });

    if (createAuthErr || !createdAuth?.user?.id) {
      const lower = (createAuthErr?.message || '').toLowerCase();
      const isConflict = lower.includes('already') || lower.includes('registered');
      return jsonResponse(
        {
          error: createAuthErr?.message || 'Supabase Auth Admin createUser failed.',
          code: isConflict ? '23505' : 'auth_admin_error',
        },
        isConflict ? 409 : 400
      );
    }

    const newUserId = createdAuth.user.id;

    // Step 3: Atomically upsert public.profiles + record audit_logs via service_role RPC.
    //         If profile sync fails, roll back the newly created Auth user immediately
    //         so orphaned Auth accounts cannot remain behind.
    const { data: syncData, error: syncErr } = await supabaseAdmin.rpc(
      'admin_complete_user_provisioning',
      {
        p_actor_id: callerUser.id,
        p_new_user_id: newUserId,
        p_email: authz.email,
        p_first_name: authz.first_name,
        p_last_name: authz.last_name,
        p_role_slug: authz.role_slug,
        p_department_id: authz.department_id,
        p_company_id: authz.company_id,
        p_phone_number: authz.phone_number,
      }
    );

    if (syncErr) {
      await supabaseAdmin.auth.admin.deleteUser(newUserId);
      return jsonResponse(
        {
          error: `Profile synchronization failed and Auth user was rolled back safely: ${syncErr.message}`,
          code: syncErr.code || 'profile_sync_failed',
        },
        500
      );
    }

    return jsonResponse(syncData, 201);
  }

  // ---------------------------------------------------------------------------
  // ACTION 2: Account Deactivation / Reactivation (Preserves 100% of Ticket History)
  // ---------------------------------------------------------------------------
  if (action === 'set_active_status') {
    if (!payload.target_user_id || typeof payload.is_active !== 'boolean') {
      return jsonResponse(
        { error: 'target_user_id and boolean is_active are required.', code: '22023' },
        400
      );
    }

    // Step 1: Update public.profiles.is_active + write audit_logs under caller's JWT
    //         (Immediately revokes RLS access via public.current_user_role())
    const { data: statusData, error: statusErr } = await callerClient.rpc(
      'admin_set_user_active_status',
      {
        p_target_user_id: payload.target_user_id,
        p_is_active: payload.is_active,
        p_reason: payload.reason ?? null,
      }
    );

    if (statusErr) {
      const httpStatus =
        statusErr.code === '42501' ? 403 : statusErr.code === 'P0002' ? 404 : 400;
      return jsonResponse(
        { error: statusErr.message, code: statusErr.code || 'status_update_failed' },
        httpStatus
      );
    }

    // Step 2: Synchronize GoTrue ban_duration via official Auth Admin API so refresh tokens cannot mint new JWTs
    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(
      payload.target_user_id,
      { ban_duration: payload.is_active ? 'none' : '876000h' }
    );

    if (banErr) {
      return jsonResponse(
        {
          ...statusData,
          warning: `Database access updated, but Auth ban sync returned: ${banErr.message}`,
        },
        200
      );
    }

    return jsonResponse(statusData, 200);
  }

  // ---------------------------------------------------------------------------
  // ACTION 3: Permanent Account Deletion (Super Admin Only; Preserves Ticket History via SET NULL)
  // ---------------------------------------------------------------------------
  if (action === 'delete_user') {
    if (!payload.target_user_id) {
      return jsonResponse({ error: 'target_user_id is required.', code: '22023' }, 400);
    }

    // Step 1: Verify caller is an active Super Admin, not deleting self, and not deleting last Super Admin
    const { data: delAuthz, error: delAuthzErr } = await callerClient.rpc(
      'admin_authorize_user_deletion',
      {
        p_target_user_id: payload.target_user_id,
        p_reason: payload.reason ?? null,
      }
    );

    if (delAuthzErr || !delAuthz?.authorized) {
      const httpStatus =
        delAuthzErr?.code === 'P0001' || delAuthzErr?.code === '42501'
          ? 403
          : delAuthzErr?.code === 'P0002'
          ? 404
          : 400;
      return jsonResponse(
        {
          error: delAuthzErr?.message || 'You are not authorized to delete this profile.',
          code: delAuthzErr?.code || 'P0001',
        },
        httpStatus
      );
    }

    // Step 2: Delete Auth user via official GoTrue Admin API (cascades to public.profiles -> trg_profiles_before_delete -> SET NULL on tickets/messages)
    const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(payload.target_user_id);

    if (authDelErr) {
      return jsonResponse(
        {
          error: authDelErr.message || 'Supabase Auth Admin deleteUser failed.',
          code: 'auth_delete_failed',
        },
        500
      );
    }

    // Step 3: Stamp authorizing Super Admin actor_id and reason onto the account_deleted audit log entry
    await supabaseAdmin.rpc('admin_stamp_deletion_audit', {
      p_actor_id: callerUser.id,
      p_deleted_user_id: payload.target_user_id,
      p_reason: payload.reason ?? null,
    });

    return jsonResponse(
      {
        success: true,
        deleted_user_id: payload.target_user_id,
        email: delAuthz.email,
        role: delAuthz.role,
      },
      200
    );
  }

  return jsonResponse({ error: `Unsupported action: ${action}`, code: '22023' }, 400);
});
```

### Secure Edge Function Deployment (No Local Secrets Required)

You can deploy [`supabase/functions/admin-provision-user/index.ts`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts) using **either** the Supabase Dashboard (100% browser-based) or the Supabase CLI:

- **Option 1 — Supabase Dashboard (Browser Only)**:
  1. Open **Supabase Dashboard -> Edge Functions -> Deploy a new function -> Via Editor**.
  2. Set the function slug/name to `admin-provision-user`.
  3. Keep **Enforce JWT Verification** enabled (`verify_jwt = true`).
  4. Paste the complete contents of [`supabase/functions/admin-provision-user/index.ts`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts) above and click **Deploy function**.
  5. Do **not** manually create secrets for `SUPABASE_URL`, `SUPABASE_ANON_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` — Supabase injects all three automatically into every Edge Function runtime.
- **Option 2 — Supabase CLI (Optional)**:
  - `npx supabase functions deploy admin-provision-user`

Frontend wiring in [`adminProvisionUserWithClient`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js#L314-L433), [`adminSetUserActiveStatusWithClient`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js#L440-L485), and [`adminDeleteUserWithClient`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js#L490-L539) has already been updated to invoke `client.functions.invoke('admin-provision-user', ...)` automatically using the caller's session token, while falling back cleanly to `admin_set_user_active_status` in SQL if the Edge Function has not been deployed yet.

---

## D. Execution Checklist (Read-Only vs. Mutating Steps)

> [!WARNING]
> **Operations That Cannot Be Rolled Back by a PostgreSQL Transaction:**
> 1. **PostgreSQL Sequences (`nextval`)**: Advancing `public.ticket_number_seq` (or `BIGSERIAL` sequences on `ticket_activity` / `audit_logs`) is non-transactional in PostgreSQL by design — even inside `BEGIN; ... ROLLBACK;`, consumed sequence numbers stay incremented. Therefore, run **Order 8 (`08_account_security_tests.sql`)** only on a development/staging Supabase project if you want production ticket numbers to remain contiguous.
> 2. **External Supabase Auth Admin HTTP Calls**: Calls to `auth.admin.createUser`, `auth.admin.updateUserById`, and `auth.admin.deleteUser` execute over HTTP outside a single SQL Editor transaction. The Edge Function mitigates partial failures by running `admin_authorize_provision` *before* `createUser` and executing a compensating `auth.admin.deleteUser(newUserId)` rollback if `admin_complete_user_provisioning` fails.

1. **Back Up Existing Database & Preserve Current Migration Files** — **[READ-ONLY]**
   - In **Supabase Dashboard -> Database -> Backups**, download or trigger a logical backup/snapshot before running any DDL.
   - Commit or archive a copy of your pre-existing `database/supabase/` folder in Git (`git status` / branch snapshot) so you have an exact restore point.
2. **Test on a Separate Development / Staging Supabase Project First** — **[MUTATES DEV DATABASE ONLY]**
   - Whenever possible, paste Orders `0` through `8` and deploy `admin-provision-user` on a non-production Supabase project first, including running **Order 8 (`08_account_security_tests.sql`)** (`BEGIN; ... ROLLBACK;`) to confirm `ALL 5 SECURITY & WORKFLOW TEST GROUPS PASSED CLEANLY` in the SQL Editor `Messages` tab.
3. **Review Each Corrected Script & Run Preflight Inspection (`Order 0`)** — **[READ-ONLY]**
   - Review Orders `1`–`6` in Section B above.
   - Paste **Order 0 (`run_all.sql`)** into **Supabase Dashboard -> SQL Editor** and click **Run** (**[READ-ONLY]**).
   - Inspect the 4 result sets: (a) confirm `tickets.id` is `uuid` (or `tickets` does not yet exist), (b) note the exact legacy trigger name on `public.profiles` raising `You are not authorized to delete this profile.`, (c) inspect current foreign keys, and (d) inspect currently deployed RPCs.
4. **Apply Approved Migration Scripts One at a Time in Dependency Order** — **[MUTATES DATABASE]**
   - Paste and run each script **individually** in **Supabase Dashboard -> SQL Editor**, waiting for `Success. No rows returned` (or `NOTICE` messages) before proceeding to the next:
     1. **Order 1**: [01_init_schema.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/01_init_schema.sql) (**[MUTATES DATABASE]** — creates/reconciles tables, enums, `ticket_number_seq`, and 24 indexes inside `BEGIN...COMMIT`).
     2. **Order 2**: [02_functions_and_triggers.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/02_functions_and_triggers.sql) (**[MUTATES DATABASE]** — creates/updates RBAC helpers, profile/ticket/message triggers, and `submit_forgot_password_request` inside `BEGIN...COMMIT`).
     3. **Order 3**: [03_rls_security_policies.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/03_rls_security_policies.sql) (**[MUTATES DATABASE]** — enables RLS on all 13 tables and recreates hardened 4-role policies inside `BEGIN...COMMIT`).
     4. **Order 4**: [04_seed_data.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/04_seed_data.sql) (**[MUTATES DATABASE]** — upserts roles, company, 8 departments, 8 categories, 36 subcategories, 6 settings, and defaults any `NULL` `role_id` profiles to `'end_user'` inside `BEGIN...COMMIT`). *Note: If `Messages` reports `No active super_admin profile exists yet`, promote your single owner account explicitly using the `UPDATE` shown in the notice.*
     5. **Order 5**: [06_admin_provision_user.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/06_admin_provision_user.sql) (**[MUTATES DATABASE]** — creates `admin_authorize_provision`, `admin_complete_user_provisioning`, and `admin_provision_user` + reloads PostgREST schema cache inside `BEGIN...COMMIT`).
     6. **Order 6**: [07_fix_user_deletion_and_rbac.sql](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/07_fix_user_deletion_and_rbac.sql) (**[MUTATES DATABASE]** — reconciles `ON DELETE SET NULL` FKs, removes only the identified legacy `P0001` delete trigger on `profiles`, creates `admin_set_user_active_status`, `admin_authorize_user_deletion`, `admin_delete_user`, and `admin_stamp_deletion_audit` inside `BEGIN...COMMIT`).
   - Deploy the [`admin-provision-user`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/supabase/functions/admin-provision-user/index.ts) Edge Function per Section C (**[MUTATES EDGE FUNCTION RUNTIME]**).
5. **Verify Resulting Schema, Triggers, Functions, Grants & RLS Policies (`Order 7`)** — **[READ-ONLY]**
   - Paste and run **Order 7 (`05_verification.sql`)** in the SQL Editor (**[READ-ONLY]** — zero writes, zero sequence increments).
   - Confirm: `13` tables present; `4` enums; historical FKs show `SET NULL` + `is_nullable = true`; `tickets.ticket_number` has `column_default IS NULL`; `rls_enabled = true` on all `13` tables; `admin_complete_user_provisioning` and `admin_stamp_deletion_audit` have `anon_can_execute = false` and `authenticated_can_execute = false` (`service_role_can_execute = true`).
6. **Test Provisioning & Deactivation With Non-Production Test Accounts** — **[MUTATES DATABASE & AUTH]**
   - On your dev/staging project (or using clearly labeled disposable test emails if explicitly approved), sign in as `Super Admin` and create one test `Admin`, one `IT Support`, and one `End-User` via the Account Provisioning modal (**[MUTATES AUTH + `profiles` + `audit_logs`]**).
   - Deactivate the disposable `End-User` (`admin_set_user_active_status`) and verify: (a) an existing session is immediately denied by RLS and signed out, and (b) attempting to sign in returns the deactivated/banned error (**[MUTATES `profiles` + `auth.users` + `audit_logs`]**).
7. **Verify Unauthorized Role Changes & Access Are Rejected** — **[READ-ONLY ON DATA WHEN REJECTED / DEV SUITE ROLLS BACK]**
   - Confirm an `Admin` attempting to provision another `Admin` or `Super Admin` is rejected with `42501` (`Forbidden`).
   - Confirm an `IT Support` technician cannot view unassigned tickets (`SELECT` returns only tickets where `assigned_to = auth.uid()`) and cannot transition a ticket to `Closed`.
   - Confirm an `End-User` cannot read rows where `ticket_messages.is_internal = TRUE`, cannot view another user's tickets, and can only close a ticket whose status is currently `'Resolved'`.
8. **Check Ticket History & Audit Records** — **[READ-ONLY]**
   - Run a `SELECT` in SQL Editor against `public.audit_logs` (`ORDER BY created_at DESC LIMIT 20`) to verify `account_provisioned`, `account_deactivated`, `role_changed`, and (when testing permanent Super-Admin deletion on a disposable test user) `account_deleted` entries are recorded with `actor_id` and `details` (**[READ-ONLY]**).
   - Verify that deactivating a user keeps `tickets.requester_id` and `ticket_messages.author_id` intact, and permanently deleting a disposable test user sets `requester_id`/`author_id` to `NULL` while preserving `requester_name`, `author_name`, replies, internal notes, attachments, and `ticket_activity` (**[READ-ONLY CHECK]**).
9. **Recover Safely If Any Migration Step Fails** — **[RECOVERY PROCEDURE]**
   - Because Orders `1`–`6` are each wrapped in `BEGIN; ... COMMIT;`, **any error inside a script automatically aborts that script's transaction**, leaving the database in the exact state from the previously committed script.
   - If the SQL Editor session shows `current transaction is aborted, commands ignored until end of transaction block`, run `ROLLBACK;` by itself in SQL Editor (**[SAFE STATE RESET]**).
   - **Never** disable RLS (`DISABLE ROW LEVEL SECURITY`), drop tables with `CASCADE`, or remove RBAC checks to work around an error — read the exact `RAISE EXCEPTION` precondition/constraint message, resolve the underlying cause (or restore from Step 1's backup if needed), and re-run only from the failed script forward.

---

## E. Verification Results

The following checks were actually performed in this workspace:

1. **Full Static Inspection of All 10 SQL Files & Frontend Services**: Verified every table, column, enum, sequence, foreign key, index, function, trigger, `SECURITY DEFINER` `search_path`, `GRANT`/`REVOKE`, RLS policy, and seed statement across all 10 files in [`database/supabase/`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/database/supabase/run_all.sql) and [`src/services/`](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/src/services/authCore.js).
2. **Automated Linter (`npm run lint` / `oxlint`)**: **Passed** (`0 warnings, 0 errors` across 47 files).
3. **Automated Unit & SQL Security Invariant Suite (`npm test` / [accountManagement.test.mjs](file:///c:/Users/John%20Vee/OneDrive/Lina-Helpdesk/tests/accountManagement.test.mjs))**: **Passed (`8/8` tests)** — covering Super-Admin deletion guards, deactivation lockout & history preservation, 4-role provisioning permissions, role-escalation blocks, HTTP 404/validation handling, GoTrue HTTP 400 error classification, static SQL security invariants (no `\ir`, no `DROP TABLE ... CASCADE`, no `INSERT INTO auth.users`, `service_role`-only `admin_complete_user_provisioning`, read-only `05_verification.sql`, `'end_user'` seed fallback), and Edge Function `functions.invoke` client integration.
4. **Production Frontend Bundle Check (`vite build`)**: **Passed** (`2,015` modules transformed cleanly with zero build errors).
5. **Credential Exposure Scan**: **Passed** (verified zero `service_role` keys, secret tokens, or `.env` values in any SQL, Edge Function, frontend, or test file, and none in this output).
6. **Live Supabase Database Status — UNVERIFIED**: I did **not** connect to, query, or execute any SQL against your live Supabase database. Your live Supabase database schema, existing triggers, data types, and live Auth configuration remain **unverified** until you run **Order 0 (`run_all.sql`)** and **Order 7 (`05_verification.sql`)** in the Supabase Dashboard SQL Editor.


