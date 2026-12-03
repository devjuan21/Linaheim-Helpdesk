-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 19:
-- Read-Only Profile Permissions for End Users and IT Support
-- File: database/supabase/19_read_only_profile_permissions.sql
--
-- OBJECTIVES:
--   1. Restrict Row Level Security (RLS) on public.profiles:
--      - Drop open profiles_update_own policy that allowed any user to update self.
--      - Create strict profiles_update_own policy permitting self-updates ONLY
--        for authenticated Super Admins and Admins.
--      - End Users and IT Support users are completely blocked from directly
--        updating profile records via direct Supabase REST/PostgREST requests.
--   2. Update before-update trigger (fn_profiles_before_update):
--      - Enforce server-side immutability for End Users and IT Support.
--      - Block direct modifications to first_name, last_name, phone_number,
--        email, department_id, company_id, role_id, and employee_id.
--      - Allow internal password RPCs (SECURITY DEFINER) to maintain temp credentials.
--   3. Ensure Helpdesk Ticket Category & Subcategories exist:
--      - 'Account / Profile Information Update' -> 'Profile Information Update'
--      - 'Account/Access' -> 'Profile Information Update'
--      - Profile update requests are recorded as normal Helpdesk tickets,
--        routed to Admins/Super Admins, and manually reviewed/verified before
--        any audited account changes are applied.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. ROW LEVEL SECURITY (RLS) UPDATE ON public.profiles
-- -----------------------------------------------------------------------------

-- Drop open self-update policy
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

-- Create restricted self-update policy: Only Super Admin and Admin can update
CREATE POLICY "profiles_update_own"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    id = auth.uid()
    AND is_active = TRUE
    AND public.current_user_role() IN ('super_admin', 'admin')
)
WITH CHECK (
    id = auth.uid()
    AND is_active = TRUE
    AND public.current_user_role() IN ('super_admin', 'admin')
);

-- Ensure profiles_admin_update policy preserves least-privilege administrative scope:
-- Super Admin can manage all; Admin can manage it_support and end_user accounts
DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND (
            role_id IS NULL
            OR public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
        )
    )
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND (
            role_id IS NULL
            OR public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
        )
    )
);

-- -----------------------------------------------------------------------------
-- 2. SERVER-SIDE TRIGGER ENFORCEMENT: fn_profiles_before_update
-- -----------------------------------------------------------------------------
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
    v_remaining_super_admins INT;
BEGIN
    -- If skipping audit or bypass set (e.g. system provisioning / background tasks)
    IF current_setting('app.skip_profile_update_audit', true) = 'true' THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    v_caller_role := public.current_user_role();
    v_old_target_role := public.role_slug_by_id(OLD.role_id);
    v_new_target_role := public.role_slug_by_id(NEW.role_id);

    -- SECURITY GUARD: End Users and IT Support cannot modify profile personal or employment fields directly
    IF v_caller_role IN ('end_user', 'it_support') THEN
        IF (NEW.first_name IS DISTINCT FROM OLD.first_name)
           OR (NEW.last_name IS DISTINCT FROM OLD.last_name)
           OR (NEW.phone_number IS DISTINCT FROM OLD.phone_number)
           OR (NEW.email IS DISTINCT FROM OLD.email)
           OR (NEW.department_id IS DISTINCT FROM OLD.department_id)
           OR (NEW.company_id IS DISTINCT FROM OLD.company_id)
           OR (NEW.role_id IS DISTINCT FROM OLD.role_id)
           OR (NEW.employee_id IS DISTINCT FROM OLD.employee_id) THEN
            RAISE EXCEPTION 'Unauthorized: End Users and IT Support cannot directly modify profile information. Please submit a Helpdesk ticket to request profile updates.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Role immutability enforcement: Only Admins/Super Admins can modify roles
    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can modify account roles.'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' THEN
            IF v_old_target_role IN ('super_admin', 'admin') THEN
                RAISE EXCEPTION 'Forbidden: Admins cannot change roles of other Admins or Super Admins.'
                    USING ERRCODE = '42501';
            END IF;

            IF v_new_target_role IN ('super_admin', 'admin') THEN
                RAISE EXCEPTION 'Forbidden: Admins cannot promote accounts to Admin or Super Admin.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        IF v_old_target_role = 'super_admin' AND v_new_target_role <> 'super_admin' THEN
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

    -- Department, Company, and Active Status modification guards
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

-- -----------------------------------------------------------------------------
-- 3. TICKET CATEGORY & SUBCATEGORY SEED FOR PROFILE UPDATE REQUESTS
-- -----------------------------------------------------------------------------

-- Ensure Category 'Account / Profile Information Update' exists
INSERT INTO public.ticket_categories (name, description, display_order, is_active)
VALUES (
    'Account / Profile Information Update',
    'Official requests to update employee identity, department, contact, or profile information.',
    9,
    TRUE
)
ON CONFLICT (name) DO NOTHING;

-- Add subcategories under 'Account / Profile Information Update'
INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Profile Information Update', 1, TRUE
FROM public.ticket_categories
WHERE name = 'Account / Profile Information Update'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Name Correction', 2, TRUE
FROM public.ticket_categories
WHERE name = 'Account / Profile Information Update'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Department / Company Change', 3, TRUE
FROM public.ticket_categories
WHERE name = 'Account / Profile Information Update'
ON CONFLICT (category_id, name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Contact Information Update', 4, TRUE
FROM public.ticket_categories
WHERE name = 'Account / Profile Information Update'
ON CONFLICT (category_id, name) DO NOTHING;

-- Also add 'Profile Information Update' subcategory under 'Account/Access' for cross-compatibility
INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Profile Information Update', 6, TRUE
FROM public.ticket_categories
WHERE name = 'Account/Access'
ON CONFLICT (category_id, name) DO NOTHING;

COMMIT;

