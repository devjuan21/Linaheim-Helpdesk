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
