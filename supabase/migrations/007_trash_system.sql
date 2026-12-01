-- ==============================================================================
-- Migration: 007_trash_system.sql
-- Project: Mill Management System
-- Purpose:
--   1. Create unified Trash / Recycle Bin table (public.trash_items) with
--      categorized sections (email, payment, meal, member, other).
--   2. Automatically set 10-day retention (expires_at = deleted_at + 10 days).
--   3. Restrict access strictly to administrators via RLS.
--   4. Provide purge_expired_trash_items() function and Realtime publication.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.trash_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category TEXT NOT NULL CHECK (category IN ('email', 'payment', 'meal', 'member', 'other')),
    source_table TEXT NOT NULL,
    source_id TEXT NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '10 days')
);

-- Indexes for fast category filtering, chronological listing, and 10-day expiration purge
CREATE INDEX IF NOT EXISTS idx_trash_items_category_deleted_at
    ON public.trash_items(category, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_trash_items_deleted_at
    ON public.trash_items(deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_trash_items_expires_at
    ON public.trash_items(expires_at);

-- Enable Row Level Security (Strictly Admin Only)
ALTER TABLE public.trash_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin can manage trash_items" ON public.trash_items;
CREATE POLICY "Admin can manage trash_items" ON public.trash_items
    FOR ALL TO authenticated
    USING (public.current_user_role() = 'admin')
    WITH CHECK (public.current_user_role() = 'admin');

-- Helper function to delete expired items (10+ days old)
CREATE OR REPLACE FUNCTION public.purge_expired_trash_items()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM public.trash_items
    WHERE expires_at <= NOW();

    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Enable Supabase Realtime for trash_items
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        BEGIN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.trash_items;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END;
    END IF;
END $$;

ALTER TABLE public.trash_items REPLICA IDENTITY FULL;

COMMENT ON TABLE public.trash_items IS '10-day categorized Trash backup for deleted emails, payments, meals, and members';
