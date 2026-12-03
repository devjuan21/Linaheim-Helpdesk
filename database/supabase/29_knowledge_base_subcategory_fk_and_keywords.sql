-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 29:
-- Relational Subcategory Foreign Key & Dedicated Keywords for Knowledge Base
-- File: database/supabase/29_knowledge_base_subcategory_fk_and_keywords.sql
--
-- OBJECTIVES:
--   1. Add subcategory_id (FK -> public.ticket_subcategories.id ON DELETE RESTRICT)
--      and keywords (TEXT[]) to public.knowledge_base_articles without altering
--      or deleting existing records.
--   2. Backfill subcategory_id where existing article subcategory names match
--      a subcategory under the article's category_id.
--   3. Validate that subcategory_id belongs to the article's category_id.
--   4. Keep knowledge_base_articles.subcategory synchronized when a subcategory
--      is renamed in Admin -> Category Management.
-- =============================================================================

BEGIN;

-- 1. Add relational subcategory_id and dedicated keywords column
ALTER TABLE public.knowledge_base_articles
    ADD COLUMN IF NOT EXISTS subcategory_id INT REFERENCES public.ticket_subcategories(id) ON DELETE RESTRICT;

ALTER TABLE public.knowledge_base_articles
    ADD COLUMN IF NOT EXISTS keywords TEXT[] NOT NULL DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_kb_articles_subcategory_id
    ON public.knowledge_base_articles(subcategory_id);

-- 2. Backfill subcategory_id for existing articles that match a subcategory under their category_id
UPDATE public.knowledge_base_articles AS kba
SET subcategory_id = ts.id
FROM public.ticket_subcategories AS ts
WHERE kba.subcategory_id IS NULL
  AND kba.category_id IS NOT NULL
  AND ts.category_id = kba.category_id
  AND kba.subcategory IS NOT NULL
  AND LOWER(TRIM(kba.subcategory)) = LOWER(TRIM(ts.name));

-- 3. Trigger: validate subcategory belongs to category_id and sync subcategory name
CREATE OR REPLACE FUNCTION public.fn_kb_article_sync_subcategory()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_sub_name VARCHAR(150);
    v_sub_cat_id INT;
BEGIN
    IF NEW.subcategory_id IS NOT NULL THEN
        SELECT name, category_id INTO v_sub_name, v_sub_cat_id
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id;

        IF v_sub_cat_id IS NULL THEN
            RAISE EXCEPTION 'Invalid subcategory_id: %', NEW.subcategory_id;
        END IF;

        IF NEW.category_id IS NOT NULL AND v_sub_cat_id <> NEW.category_id THEN
            RAISE EXCEPTION 'Selected subcategory (%) does not belong to category (%)', NEW.subcategory_id, NEW.category_id;
        END IF;

        NEW.subcategory := v_sub_name;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_kb_article_sync_subcategory ON public.knowledge_base_articles;
CREATE TRIGGER trg_kb_article_sync_subcategory
BEFORE INSERT OR UPDATE OF category_id, subcategory_id ON public.knowledge_base_articles
FOR EACH ROW
EXECUTE FUNCTION public.fn_kb_article_sync_subcategory();

-- 4. Trigger: when a subcategory is renamed in ticket_subcategories, sync KB articles automatically
CREATE OR REPLACE FUNCTION public.fn_ticket_subcategory_rename_sync_kb()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
        UPDATE public.knowledge_base_articles
        SET subcategory = NEW.name,
            updated_at = NOW()
        WHERE subcategory_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ticket_subcategory_rename_sync_kb ON public.ticket_subcategories;
CREATE TRIGGER trg_ticket_subcategory_rename_sync_kb
AFTER UPDATE OF name ON public.ticket_subcategories
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_subcategory_rename_sync_kb();

NOTIFY pgrst, 'reload schema';

COMMIT;