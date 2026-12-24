-- =====================================================================
-- Enable Supabase Realtime on rides so newly posted rides, seat changes,
-- and fare updates reflect live on UniLoop without manual page reloads.
-- (RLS policies on public.rides still apply.)
-- =====================================================================
alter publication supabase_realtime add table public.rides;
