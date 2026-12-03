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
