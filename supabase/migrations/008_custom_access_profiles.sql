-- ==============================================================================
-- Migration: 008_custom_access_profiles.sql
-- Project: Mill Management System
-- Purpose:
--   1. Allow custom access profile role ('custom') in public.profiles.
--   2. Add display_name and granular permissions JSONB column to public.profiles.
--   3. Add SECURITY DEFINER helper function has_feature_permission(feature, action).
--   4. Add additive RLS policies enforcing view/edit permissions at DB level
--      for custom profiles (without changing existing admin/member/viewer rules).
-- ==============================================================================

-- 1. Extend profiles table columns
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS display_name TEXT;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Replace role CHECK constraint to include 'custom'
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  FOR v_constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'profiles'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'member', 'group_ledger_viewer', 'custom'));

-- 2. Granular feature permission helper function (SECURITY DEFINER, fixed search_path)
CREATE OR REPLACE FUNCTION public.has_feature_permission(
  p_feature TEXT,
  p_action TEXT DEFAULT 'view'
)
RETURNS BOOLEAN AS $$
DECLARE
  v_role TEXT;
  v_perms JSONB;
  v_can_view BOOLEAN;
  v_can_edit BOOLEAN;
BEGIN
  SELECT role, COALESCE(permissions, '{}'::jsonb)
  INTO v_role, v_perms
  FROM public.profiles
  WHERE id = auth.uid();

  IF v_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  IF v_role IS DISTINCT FROM 'custom' THEN
    RETURN FALSE;
  END IF;

  v_can_edit := COALESCE((v_perms -> p_feature ->> 'edit')::BOOLEAN, FALSE);
  v_can_view := COALESCE((v_perms -> p_feature ->> 'view')::BOOLEAN, FALSE) OR v_can_edit;

  IF p_action = 'edit' THEN
    RETURN v_can_edit;
  END IF;

  RETURN v_can_view;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

-- 3. Additive RLS Policies for 'custom' role
-- Note: Existing policies for 'admin', 'member', and 'group_ledger_viewer' remain intact.

-- A. MEMBERS
DROP POLICY IF EXISTS "Custom profile can view members" ON public.members;
CREATE POLICY "Custom profile can view members" ON public.members
  FOR SELECT TO authenticated
  USING (
    public.has_feature_permission('members', 'view')
    OR public.has_feature_permission('meals', 'view')
    OR public.has_feature_permission('deposits', 'view')
    OR public.has_feature_permission('ledger', 'view')
    OR public.has_feature_permission('reports', 'view')
    OR public.has_feature_permission('dashboard', 'view')
  );

DROP POLICY IF EXISTS "Custom profile can edit members" ON public.members;
CREATE POLICY "Custom profile can edit members" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (public.has_feature_permission('members', 'edit'));

DROP POLICY IF EXISTS "Custom profile can update members" ON public.members;
CREATE POLICY "Custom profile can update members" ON public.members
  FOR UPDATE TO authenticated
  USING (public.has_feature_permission('members', 'edit'))
  WITH CHECK (public.has_feature_permission('members', 'edit'));

DROP POLICY IF EXISTS "Custom profile can delete members" ON public.members;
CREATE POLICY "Custom profile can delete members" ON public.members
  FOR DELETE TO authenticated
  USING (public.has_feature_permission('members', 'edit'));

-- B. MEAL ENTRIES
DROP POLICY IF EXISTS "Custom profile can view meal_entries" ON public.meal_entries;
CREATE POLICY "Custom profile can view meal_entries" ON public.meal_entries
  FOR SELECT TO authenticated
  USING (
    public.has_feature_permission('meals', 'view')
    OR public.has_feature_permission('dashboard', 'view')
    OR public.has_feature_permission('ledger', 'view')
    OR public.has_feature_permission('reports', 'view')
    OR public.has_feature_permission('members', 'view')
  );

DROP POLICY IF EXISTS "Custom profile can insert meal_entries" ON public.meal_entries;
CREATE POLICY "Custom profile can insert meal_entries" ON public.meal_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.has_feature_permission('meals', 'edit'));

DROP POLICY IF EXISTS "Custom profile can update meal_entries" ON public.meal_entries;
CREATE POLICY "Custom profile can update meal_entries" ON public.meal_entries
  FOR UPDATE TO authenticated
  USING (public.has_feature_permission('meals', 'edit'))
  WITH CHECK (public.has_feature_permission('meals', 'edit'));

DROP POLICY IF EXISTS "Custom profile can delete meal_entries" ON public.meal_entries;
CREATE POLICY "Custom profile can delete meal_entries" ON public.meal_entries
  FOR DELETE TO authenticated
  USING (public.has_feature_permission('meals', 'edit'));

-- C. DEPOSITS
DROP POLICY IF EXISTS "Custom profile can view deposits" ON public.deposits;
CREATE POLICY "Custom profile can view deposits" ON public.deposits
  FOR SELECT TO authenticated
  USING (
    public.has_feature_permission('deposits', 'view')
    OR public.has_feature_permission('dashboard', 'view')
    OR public.has_feature_permission('ledger', 'view')
    OR public.has_feature_permission('reports', 'view')
    OR public.has_feature_permission('members', 'view')
  );

DROP POLICY IF EXISTS "Custom profile can insert deposits" ON public.deposits;
CREATE POLICY "Custom profile can insert deposits" ON public.deposits
  FOR INSERT TO authenticated
  WITH CHECK (public.has_feature_permission('deposits', 'edit'));

DROP POLICY IF EXISTS "Custom profile can update deposits" ON public.deposits;
CREATE POLICY "Custom profile can update deposits" ON public.deposits
  FOR UPDATE TO authenticated
  USING (public.has_feature_permission('deposits', 'edit'))
  WITH CHECK (public.has_feature_permission('deposits', 'edit'));

DROP POLICY IF EXISTS "Custom profile can delete deposits" ON public.deposits;
CREATE POLICY "Custom profile can delete deposits" ON public.deposits
  FOR DELETE TO authenticated
  USING (public.has_feature_permission('deposits', 'edit'));

-- D. ADJUSTMENTS
DROP POLICY IF EXISTS "Custom profile can view adjustments" ON public.adjustments;
CREATE POLICY "Custom profile can view adjustments" ON public.adjustments
  FOR SELECT TO authenticated
  USING (
    public.has_feature_permission('deposits', 'view')
    OR public.has_feature_permission('members', 'view')
    OR public.has_feature_permission('dashboard', 'view')
    OR public.has_feature_permission('ledger', 'view')
    OR public.has_feature_permission('reports', 'view')
  );

DROP POLICY IF EXISTS "Custom profile can insert adjustments" ON public.adjustments;
CREATE POLICY "Custom profile can insert adjustments" ON public.adjustments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_feature_permission('deposits', 'edit')
    OR public.has_feature_permission('members', 'edit')
  );

DROP POLICY IF EXISTS "Custom profile can update adjustments" ON public.adjustments;
CREATE POLICY "Custom profile can update adjustments" ON public.adjustments
  FOR UPDATE TO authenticated
  USING (
    public.has_feature_permission('deposits', 'edit')
    OR public.has_feature_permission('members', 'edit')
  )
  WITH CHECK (
    public.has_feature_permission('deposits', 'edit')
    OR public.has_feature_permission('members', 'edit')
  );

DROP POLICY IF EXISTS "Custom profile can delete adjustments" ON public.adjustments;
CREATE POLICY "Custom profile can delete adjustments" ON public.adjustments
  FOR DELETE TO authenticated
  USING (
    public.has_feature_permission('deposits', 'edit')
    OR public.has_feature_permission('members', 'edit')
  );

-- E. SETTINGS (SELECT already permitted for authenticated users)
DROP POLICY IF EXISTS "Custom profile can update settings" ON public.settings;
CREATE POLICY "Custom profile can update settings" ON public.settings
  FOR UPDATE TO authenticated
  USING (public.has_feature_permission('settings', 'edit'))
  WITH CHECK (public.has_feature_permission('settings', 'edit'));

-- F. EMAIL LOGS (safe guard if table exists)
DO $$
BEGIN
  IF to_regclass('public.email_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Custom profile can view email_logs" ON public.email_logs;
    CREATE POLICY "Custom profile can view email_logs" ON public.email_logs
      FOR SELECT TO authenticated
      USING (public.has_feature_permission('email_reports', 'view'));

    DROP POLICY IF EXISTS "Custom profile can edit email_logs" ON public.email_logs;
    CREATE POLICY "Custom profile can edit email_logs" ON public.email_logs
      FOR ALL TO authenticated
      USING (public.has_feature_permission('email_reports', 'edit'))
      WITH CHECK (public.has_feature_permission('email_reports', 'edit'));
  END IF;
END $$;

-- G. TRASH ITEMS (safe guard in case 007_trash_system.sql has not been run yet)
DO $$
BEGIN
  IF to_regclass('public.trash_items') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Custom profile can view trash_items" ON public.trash_items;
    CREATE POLICY "Custom profile can view trash_items" ON public.trash_items
      FOR SELECT TO authenticated
      USING (public.has_feature_permission('trash', 'view'));

    DROP POLICY IF EXISTS "Custom profile can edit trash_items" ON public.trash_items;
    CREATE POLICY "Custom profile can edit trash_items" ON public.trash_items
      FOR ALL TO authenticated
      USING (public.has_feature_permission('trash', 'edit'))
      WITH CHECK (public.has_feature_permission('trash', 'edit'));
  END IF;
END $$;

COMMENT ON COLUMN public.profiles.display_name IS 'Optional label/name for custom access profiles';
COMMENT ON COLUMN public.profiles.permissions IS 'Granular feature permissions JSONB: { feature: { view: bool, edit: bool } }';
