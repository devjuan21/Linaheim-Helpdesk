# Database Backup Archive

Created: 2026-10-29

This separate folder contains backups of your Linaheim IT Helpdesk database configurations, migration scripts, and guides for taking live database backups.

---

## 1. Local SQL Files Backup (`database_backup/supabase/`)

A complete snapshot of all 10 verified and corrected Supabase PostgreSQL migration files has been preserved here:

1. `01_init_schema.sql` (Tables, additive columns, data backfills, unique ticket sequence)
2. `02_functions_and_triggers.sql` (Role lookup helpers, profile & ticket triggers, password reset)
3. `03_rls_security_policies.sql` (4-role active user Row-Level Security policies)
4. `04_seed_data.sql` (Canonical roles, departments, categories, least-privilege backfill)
5. `05_verification.sql` (100% read-only post-migration verification suite)
6. `06_admin_provision_user.sql` (Edge Function-backed provisioning RBAC RPCs)
7. `07_fix_user_deletion_and_rbac.sql` (FK SET NULL reconciliation & legacy trigger cleanup)
8. `08_account_security_tests.sql` (Dev/staging transactional security test suite)
9. `run_all.sql` (Order 0 preflight diagnostic)
10. `supabase_schema.sql` (Consolidated single-file schema reference)

---

## 2. Live Supabase Database Backup Options

Before executing any migrations in your live Supabase environment, you can back up your live data using either of these two methods:

### Option A: Supabase Dashboard (Recommended — Point-In-Time & Daily Backups)
1. Go to your **Supabase Dashboard** (`https://supabase.com/dashboard/project/<your-project-id>`).
2. Navigate to **Project Settings** → **Database**.
3. Under the **Backups** section:
   - Check the status of your automated daily backups.
   - If Point in Time Recovery (PITR) is enabled on your plan, you can restore to any minute.

### Option B: Local Command-Line Dump via `pg_dump`
If you have PostgreSQL client tools installed locally, you can dump your live database schema and data into a standalone `.sql` file:

```bash
# Dump both schema and data (requires DB connection string from Project Settings -> Database)
pg_dump "postgresql://postgres.[PROJECT_REF]:[YOUR_DB_PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres" \
  --schema=public \
  -F p \
  -f database_backup/live_supabase_dump_$(date +%Y%m%d).sql
```

