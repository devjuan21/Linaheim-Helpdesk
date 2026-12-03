-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 28:
-- Relational Category Foreign Key for Knowledge Base Articles
-- File: database/supabase/28_knowledge_base_category_fk.sql
--
-- OBJECTIVES:
--   1. Add category_id (FK -> public.ticket_categories.id) to
--      public.knowledge_base_articles without altering or deleting existing rows.
--   2. Backfill category_id for existing articles by matching category names.
--   3. Keep category_id and category name synchronized when categories are
--      renamed in Admin -> Category Management.
--   4. Prevent accidental deletion of categories referenced by KB articles
--      (ON DELETE RESTRICT).
-- =============================================================================

BEGIN;

-- 1. Add relational category_id column (nullable initially for safe backfill)
ALTER TABLE public.knowledge_base_articles
    ADD COLUMN IF NOT EXISTS category_id INT REFERENCES public.ticket_categories(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_kb_articles_category_id
    ON public.knowledge_base_articles(category_id);

-- 2. Backfill category_id for existing Knowledge Base articles without losing data
UPDATE public.knowledge_base_articles AS kba
SET category_id = tc.id
FROM public.ticket_categories AS tc
WHERE kba.category_id IS NULL
  AND LOWER(TRIM(kba.category)) = LOWER(TRIM(tc.name));

-- Fallback: map any legacy unmapped category labels (e.g. 'General') to 'Other' if present
UPDATE public.knowledge_base_articles AS kba
SET category_id = (
    SELECT id FROM public.ticket_categories WHERE LOWER(TRIM(name)) = 'other' LIMIT 1
)
WHERE kba.category_id IS NULL
  AND EXISTS (SELECT 1 FROM public.ticket_categories WHERE LOWER(TRIM(name)) = 'other');

-- 3. Trigger: keep knowledge_base_articles.category in sync with ticket_categories.name
CREATE OR REPLACE FUNCTION public.fn_kb_article_sync_category()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_cat_name VARCHAR(100);
    v_cat_id INT;
BEGIN
    IF NEW.category_id IS NOT NULL THEN
        SELECT name INTO v_cat_name
        FROM public.ticket_categories
        WHERE id = NEW.category_id;

        IF v_cat_name IS NOT NULL THEN
            NEW.category := v_cat_name;
        END IF;
    ELSIF NEW.category IS NOT NULL AND TRIM(NEW.category) <> '' THEN
        SELECT id, name INTO v_cat_id, v_cat_name
        FROM public.ticket_categories
        WHERE LOWER(TRIM(name)) = LOWER(TRIM(NEW.category))
        LIMIT 1;

        IF v_cat_id IS NOT NULL THEN
            NEW.category_id := v_cat_id;
            NEW.category := v_cat_name;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_kb_article_sync_category ON public.knowledge_base_articles;
CREATE TRIGGER trg_kb_article_sync_category
BEFORE INSERT OR UPDATE OF category_id, category ON public.knowledge_base_articles
FOR EACH ROW
EXECUTE FUNCTION public.fn_kb_article_sync_category();

-- 4. Trigger: when a category is renamed in ticket_categories, reflect in KB articles automatically
CREATE OR REPLACE FUNCTION public.fn_ticket_category_rename_sync_kb()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
        UPDATE public.knowledge_base_articles
        SET category = NEW.name,
            updated_at = NOW()
        WHERE category_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ticket_category_rename_sync_kb ON public.ticket_categories;
CREATE TRIGGER trg_ticket_category_rename_sync_kb
AFTER UPDATE OF name ON public.ticket_categories
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_category_rename_sync_kb();

NOTIFY pgrst, 'reload schema';

COMMIT;
