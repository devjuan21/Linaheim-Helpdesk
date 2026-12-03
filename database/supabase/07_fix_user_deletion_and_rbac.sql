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
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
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
    LEFT JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'admin' AND v_target_role = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Admins cannot delete Super Admin accounts.'
            USING ERRCODE = 'P0001';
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
