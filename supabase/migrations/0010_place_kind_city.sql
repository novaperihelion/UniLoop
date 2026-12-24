-- Add 'CITY' place kind in its own migration so Postgres commits the
-- new enum value before 0011 inserts Visakhapatnam city hubs.
alter type public.place_kind add value if not exists 'CITY';
