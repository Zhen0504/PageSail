-- Apply to the intended Supabase project after migrations 001–013.
GRANT USAGE ON SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.documents,
  public.mind_sync_archives,
  public.document_podcasts,
  public.device_auth,
  public.pending_object_deletions,
  public.background_jobs
TO service_role;
