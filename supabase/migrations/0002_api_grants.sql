-- Newer Supabase projects don't expose new tables to the Data API by default.
-- Grant table access to signed-in users (row-level security still decides which rows)
-- and full access to the server's service role. Signed-out visitors (anon) get nothing.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on
  public.profiles, public.brand_profile, public.gen_models, public.assets, public.batches,
  public.concepts, public.jobs, public.reels, public.performance, public.activity
to authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

grant execute on function public.is_member(), public.is_admin() to authenticated, service_role;
