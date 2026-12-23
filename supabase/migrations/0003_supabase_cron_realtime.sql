-- =====================================================================
-- Supabase-only features (not used by the local PGlite tests)
-- =====================================================================

-- pg_cron: run the confirmation / release / completion job every minute.
create extension if not exists pg_cron;

select cron.schedule('uniloop-ride-jobs', '* * * * *', $$select public.run_ride_jobs()$$);
select cron.schedule('uniloop-demo-refresh', '7 * * * *', $$select public.refresh_demo_if_stale()$$);

-- Realtime: the app listens for new rows in notifications (RLS still applies).
alter publication supabase_realtime add table public.notifications;

-- Let the service role (used only by the seed script) run demo helpers.
grant execute on function public.reseed_demo_data(), public.refresh_demo_if_stale(),
  public.run_ride_jobs() to service_role;
