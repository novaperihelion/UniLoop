-- =====================================================================
-- Enable Supabase Realtime on ride_messages so co-riders receive group
-- chat messages instantly inside Ride Details (RLS still applies).
-- =====================================================================
alter publication supabase_realtime add table public.ride_messages;
