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
