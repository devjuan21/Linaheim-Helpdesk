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