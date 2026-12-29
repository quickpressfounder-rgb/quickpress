-- ============================================================================
-- QuickPress Supabase / PostgreSQL Defense-in-Depth Hardening (Priority 2)
-- ============================================================================
-- Apply in Supabase SQL Editor as postgres admin AFTER verifying backend uses
-- a dedicated least-privilege application role (not superuser `postgres`), and
-- after ensuring all clients route through the FastAPI API rather than direct
-- PostgREST `anon` / `authenticated` access to raw JSONB collections.
-- ============================================================================

-- 1. Least-Privilege Application Role (replace strong placeholder password before running)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'quickpress_app_svc') THEN
    CREATE ROLE quickpress_app_svc WITH LOGIN PASSWORD 'REPLACE_WITH_32_CHAR_RANDOM_SECRET' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

-- Restrict default public schema object creation and grant explicit DML only
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO quickpress_app_svc;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO quickpress_app_svc;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO quickpress_app_svc;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quickpress_app_svc;

-- 2. Enable Row Level Security (RLS) on QuickPress JSONB document tables and
--    legacy relational tables so Supabase PostgREST `anon` / `authenticated` JWTs
--    cannot read or mutate tables directly. Service / backend role bypasses or uses explicit policy.
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT LIKE 'pg_%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    -- Remove any permissive wildcard policies if previously created
    EXECUTE format('DROP POLICY IF EXISTS "allow_backend_svc" ON public.%I;', tbl);
    EXECUTE format('CREATE POLICY "allow_backend_svc" ON public.%I FOR ALL TO quickpress_app_svc USING (true) WITH CHECK (true);', tbl);
    -- Explicitly deny direct PostgREST anon/authenticated access
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated;', tbl);
  END LOOP;
END
$$;

-- 3. Protect sensitive Supabase Storage buckets (KYC docs, bank cheques, selfie proofs)
--    Make KYC bucket private so objects require backend-signed URLs instead of public URLs.
UPDATE storage.buckets
SET public = false
WHERE id IN ('kyc-documents', 'partner-kyc', 'rider-kyc', 'agreements');

DROP POLICY IF EXISTS "deny_anon_kyc_objects" ON storage.objects;
CREATE POLICY "deny_anon_kyc_objects"
  ON storage.objects
  FOR ALL
  TO anon
  USING (false)
  WITH CHECK (false);

