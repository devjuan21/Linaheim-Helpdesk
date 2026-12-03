-- =============================================================================
-- File: 09_seed_admin_accounts.sql
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.companies') IS NULL
       OR to_regclass('public.departments') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql through 04_seed_data.sql first.';
    END IF;
END $$;

-- 1. Ensure Supabase Auth Users Exist
DO $$
DECLARE
    v_instance_id UUID := '00000000-0000-0000-0000-000000000000';
    v_sadmin_id UUID := gen_random_uuid();
    v_admin_id UUID := gen_random_uuid();
BEGIN
    SELECT COALESCE(
        (SELECT instance_id FROM auth.users WHERE instance_id IS NOT NULL LIMIT 1),
        '00000000-0000-0000-0000-000000000000'::UUID
    ) INTO v_instance_id;

    -- Super Admin: sadmin@linaheim.com / sadmin123
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = 'sadmin@linaheim.com') THEN
        INSERT INTO auth.users (
            instance_id,
            id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at,
            confirmation_token,
            recovery_token,
            email_change_token_new,
            email_change
        ) VALUES (
            v_instance_id,
            v_sadmin_id,
            'authenticated',
            'authenticated',
            'sadmin@linaheim.com',
            extensions.crypt('sadmin123', extensions.gen_salt('bf')),
            NOW(),
            '{"provider": "email", "providers": ["email"]}'::jsonb,
            '{"first_name": "Super", "last_name": "Admin"}'::jsonb,
            NOW(),
            NOW(),
            '', '', '', ''
        );

        INSERT INTO auth.identities (
            id,
            user_id,
            identity_data,
            provider,
            provider_id,
            last_sign_in_at,
            created_at,
            updated_at
        ) VALUES (
            v_sadmin_id,
            v_sadmin_id,
            jsonb_build_object('sub', v_sadmin_id::TEXT, 'email', 'sadmin@linaheim.com'),
            'email',
            'sadmin@linaheim.com',
            NOW(),
            NOW(),
            NOW()
        );
    ELSE
        UPDATE auth.users
        SET email_confirmed_at = COALESCE(email_confirmed_at, NOW())
        WHERE LOWER(email) = 'sadmin@linaheim.com';
    END IF;

    -- Admin: admin@linaheim.com / admin123
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = 'admin@linaheim.com') THEN
        INSERT INTO auth.users (
            instance_id,
            id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at,
            confirmation_token,
            recovery_token,
            email_change_token_new,
            email_change
        ) VALUES (
            v_instance_id,
            v_admin_id,
            'authenticated',
            'authenticated',
            'admin@linaheim.com',
            extensions.crypt('admin123', extensions.gen_salt('bf')),
            NOW(),
            '{"provider": "email", "providers": ["email"]}'::jsonb,
            '{"first_name": "IT", "last_name": "Admin"}'::jsonb,
            NOW(),
            NOW(),
            '', '', '', ''
        );

        INSERT INTO auth.identities (
            id,
            user_id,
            identity_data,
            provider,
            provider_id,
            last_sign_in_at,
            created_at,
            updated_at
        ) VALUES (
            v_admin_id,
            v_admin_id,
            jsonb_build_object('sub', v_admin_id::TEXT, 'email', 'admin@linaheim.com'),
            'email',
            'admin@linaheim.com',
            NOW(),
            NOW(),
            NOW()
        );
    ELSE
        UPDATE auth.users
        SET email_confirmed_at = COALESCE(email_confirmed_at, NOW())
        WHERE LOWER(email) = 'admin@linaheim.com';
    END IF;
END $$;

-- 2. Synchronize Profiles and Assign Roles
DO $$
DECLARE
    v_sadmin_uid UUID;
    v_admin_uid UUID;
    v_comp_id INT;
    v_dept_id INT;
BEGIN
    SELECT id INTO v_sadmin_uid FROM auth.users WHERE LOWER(email) = 'sadmin@linaheim.com' LIMIT 1;
    SELECT id INTO v_admin_uid FROM auth.users WHERE LOWER(email) = 'admin@linaheim.com' LIMIT 1;
    SELECT id INTO v_comp_id FROM public.companies ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id LIMIT 1;
    SELECT id INTO v_dept_id FROM public.departments WHERE is_active = TRUE ORDER BY CASE WHEN name = 'IT' THEN 0 ELSE 1 END, id LIMIT 1;

    -- Upsert Super Admin Profile
    IF v_sadmin_uid IS NOT NULL THEN
        INSERT INTO public.profiles (
            id,
            email,
            first_name,
            last_name,
            role_id,
            company_id,
            department_id,
            is_active
        ) VALUES (
            v_sadmin_uid,
            'sadmin@linaheim.com',
            'Super',
            'Admin',
            (SELECT id FROM public.roles WHERE slug = 'super_admin' LIMIT 1),
            v_comp_id,
            v_dept_id,
            TRUE
        )
        ON CONFLICT (id) DO UPDATE SET
            role_id = (SELECT id FROM public.roles WHERE slug = 'super_admin' LIMIT 1),
            first_name = 'Super',
            last_name = 'Admin',
            is_active = TRUE;
    END IF;

    -- Upsert Admin Profile
    IF v_admin_uid IS NOT NULL THEN
        INSERT INTO public.profiles (
            id,
            email,
            first_name,
            last_name,
            role_id,
            company_id,
            department_id,
            is_active
        ) VALUES (
            v_admin_uid,
            'admin@linaheim.com',
            'IT',
            'Admin',
            (SELECT id FROM public.roles WHERE slug = 'admin' LIMIT 1),
            v_comp_id,
            v_dept_id,
            TRUE
        )
        ON CONFLICT (id) DO UPDATE SET
            role_id = (SELECT id FROM public.roles WHERE slug = 'admin' LIMIT 1),
            first_name = 'IT',
            last_name = 'Admin',
            is_active = TRUE;
    END IF;
END $$;

COMMIT;

