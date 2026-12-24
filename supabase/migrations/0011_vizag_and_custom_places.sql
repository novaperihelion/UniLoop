-- =====================================================================
-- Visakhapatnam (GITAM Rushikonda) presets + manual custom pickup/drop
-- ---------------------------------------------------------------------
-- * Replaces Hyderabad presets with GITAM Rushikonda & Visakhapatnam hubs.
-- * Drops the strict FK on rides.from_place / rides.to_place so students
--   can either choose a preset hub OR manually type any custom location
--   (e.g. "NAD Junction", "MVP Colony", "RK Beach").
-- =====================================================================

alter table public.rides drop constraint if exists rides_from_place_fkey;
alter table public.rides drop constraint if exists rides_to_place_fkey;
alter table public.rides drop constraint if exists different_places;

alter table public.rides
  add constraint from_place_len check (char_length(btrim(from_place)) between 2 and 120),
  add constraint to_place_len   check (char_length(btrim(to_place)) between 2 and 120),
  add constraint different_places check (lower(btrim(from_place)) <> lower(btrim(to_place)));

-- Update preset places to GITAM Visakhapatnam (Rushikonda) and Vizag travel hubs.
delete from public.places;
insert into public.places (id, name, short_name, kind, sort_order) values
  ('campus',       'GITAM Campus, Rushikonda',                 'GITAM Rushikonda', 'CAMPUS',  1),
  ('vtz-airport',  'Visakhapatnam Intl Airport (VTZ)',         'Airport (VTZ)',    'AIRPORT', 2),
  ('vskp-station', 'Visakhapatnam Railway Station (VSKP)',     'Vizag Station',    'RAILWAY', 3),
  ('duvvada',      'Duvvada Railway Station (DVD)',            'Duvvada Stn',      'RAILWAY', 4),
  ('rtc-complex',  'Dwaraka Bus Station / RTC Complex',        'RTC Complex',      'CITY',    5),
  ('maddilapalem', 'Maddilapalem Junction',                    'Maddilapalem',     'CITY',    6);

-- Return preset short_name if it's a preset ID, otherwise the custom text as-is.
create or replace function public._place_name(p_id text) returns text
language sql stable set search_path = public as $$
  select coalesce((select short_name from places where id = p_id), p_id)
$$;

-- Allow both preset IDs and manually entered pickup/drop locations (2-120 chars).
create or replace function public.create_ride(p_from text, p_to text, p_depart_at timestamptz,
                                              p_seats int, p_fare int, p_note text default null,
                                              p_women_only boolean default false)
returns public.rides language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_her  boolean := coalesce(p_women_only, false);
  v_from text := btrim(coalesce(p_from, ''));
  v_to   text := btrim(coalesce(p_to, ''));
begin
  if v_her and v_me.gender is distinct from 'female' then
    raise exception 'Only female students can create a HER (women-only) ride';
  end if;
  if char_length(v_from) not between 2 and 120 or char_length(v_to) not between 2 and 120 then
    raise exception 'Pickup and drop locations must be 2 to 120 characters';
  end if;
  if lower(v_from) = lower(v_to) then
    raise exception 'Pick two different places';
  end if;
  if p_depart_at < now() + interval '30 minutes' then
    raise exception 'Departure must be at least 30 minutes from now';
  end if;
  if p_depart_at > now() + interval '60 days' then
    raise exception 'You can only plan rides up to 60 days ahead';
  end if;
  if p_seats not between 2 and 6 then
    raise exception 'Seats must be between 2 and 6 (including you)';
  end if;
  if p_fare not between 50 and 10000 then
    raise exception 'Fare must be between ₹50 and ₹10,000';
  end if;
  if (select count(*) from rides where creator_id = v_me.id
        and status in ('OPEN', 'FULL') and depart_at > now()) >= 3 then
    raise exception 'You can have at most 3 upcoming rides that you created';
  end if;
  perform _check_no_clash(v_me.id, p_depart_at, null);

  insert into rides (creator_id, from_place, to_place, depart_at, seats_total, member_count,
                     est_fare, note, is_demo, women_only)
  values (v_me.id, v_from, v_to, p_depart_at, p_seats, 1, p_fare,
          nullif(btrim(coalesce(p_note, '')), ''), v_me.is_demo, v_her)
  returning * into v_ride;

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at)
  values (v_ride.id, v_me.id, 1,
          case when p_depart_at <= now() + interval '3 hours' then now() end);
  return v_ride;
end $$;

-- Update demo seed to Visakhapatnam (GITAM Rushikonda) routes + custom locations.
create or replace function public.reseed_demo_data() returns void
language plpgsql security definer set search_path = public as $$
declare
  b timestamptz := date_trunc('minute', now()) - (extract(minute from now())::int % 5) * interval '1 minute';
  asha uuid := _demo_user('asha@demo.example.com');
  rohan uuid := _demo_user('rohan@demo.example.com');
  priya uuid := _demo_user('priya@demo.example.com');
  kabir uuid := _demo_user('kabir@demo.example.com');
  meera uuid := _demo_user('meera@demo.example.com');
  arjun uuid := _demo_user('arjun@demo.example.com');
  r1 uuid;
  r8 uuid;
begin
  perform pg_advisory_xact_lock(4242);
  if asha is null or rohan is null or priya is null or kabir is null or meera is null or arjun is null then
    raise notice 'Demo users missing. Run: npm run db:seed';
    return;
  end if;

  delete from notifications where user_id in (select id from profiles where is_demo);
  delete from reports where reporter_id in (select id from profiles where is_demo);
  delete from rides where is_demo;

  update profiles p set
    full_name = d.name, role = d.role, gender = d.gender, is_blocked = false, no_show_count = d.no_shows
  from (values
    ('asha@demo.example.com',  'Asha Verma (demo)',  'student', 'female',            0),
    ('rohan@demo.example.com', 'Rohan Iyer (demo)',  'student', 'male',              0),
    ('priya@demo.example.com', 'Priya Nair (demo)',  'student', 'female',            0),
    ('kabir@demo.example.com', 'Kabir Singh (demo)', 'student', 'male',              0),
    ('meera@demo.example.com', 'Meera Rao (demo)',   'student', 'female',            0),
    ('arjun@demo.example.com', 'Arjun Das (demo)',   'student', 'male',              1),
    ('admin@demo.example.com', 'Demo Admin',         'admin',   'prefer_not_to_say', 0)
  ) as d(email, name, role, gender, no_shows)
  join contacts c on c.email = d.email
  where p.id = c.user_id and p.is_demo;

  update contacts c set phone = d.phone
  from (values
    ('asha@demo.example.com',  '9000000001'), ('rohan@demo.example.com', '9000000002'),
    ('priya@demo.example.com', '9000000003'), ('kabir@demo.example.com', '9000000004'),
    ('meera@demo.example.com', '9000000005'), ('arjun@demo.example.com', '9000000006'),
    ('admin@demo.example.com', '9000000000')
  ) as d(email, phone)
  where c.email = d.email;

  -- R1: Asha is in it but has NOT confirmed yet (confirm flow + luggage chat).
  r1 := _demo_ride(rohan, 'campus', 'vtz-airport', b + interval '2 hours 45 minutes', 4, 650,
                   'IndiGo 6E-512. Meeting at GITAM Main Gate.', array[priya, asha]);
  update ride_members set confirmed_at = null where ride_id = r1 and user_id = asha;
  update rides set confirm_requested_at = now() where id = r1;
  perform _notify(asha, r1, 'CONFIRM_REQUEST', 'Are you still coming?',
    'Your ride GITAM Rushikonda → Airport (VTZ) leaves at ' || _ist(b + interval '2 hours 45 minutes')
    || '. Confirm now, or your seat is released 2 hours before departure.');

  insert into ride_messages (ride_id, user_id, body, created_at) values
    (r1, rohan, 'Hey! Checking luggage before I book — I have 1 cabin trolley + backpack. What about you guys?', now() - interval '35 minutes'),
    (r1, priya, 'I have 1 medium suitcase and a laptop bag. A sedan boot should easily fit all of us!', now() - interval '22 minutes');

  -- HER Mode demo rides (female-only)
  perform _demo_ride(priya, 'campus', 'vtz-airport', b + interval '5 hours', 4, 700,
                     'Evening flight — HER women-only cab from Rushikonda girls hostel gate.', array[meera], null, true);
  perform _demo_ride(meera, 'campus', 'vskp-station', b + interval '1 day 4 hours', 3, 450,
                     'HER ride for Godavari Express.', null, null, true);

  perform _demo_ride(kabir, 'campus', 'vtz-airport', b + interval '3 hours 20 minutes', 4, 650,
                     'Two big suitcases, will book an SUV.', array[meera]);
  perform _demo_ride(arjun, 'campus', 'vskp-station', b + interval '3 hours 50 minutes', 3, 400,
                     null, null);
  perform _demo_ride(priya, 'campus', 'duvvada', b + interval '1 day', 4, 750,
                     'Train 12864, boarding at Duvvada.', array[kabir]);
  -- Asha's own HER ride from Vizag Airport back to GITAM Rushikonda.
  perform _demo_ride(asha, 'vtz-airport', 'campus', b + interval '2 days 1 hour', 3, 700,
                     'Landing from Hyderabad, can wait 20 min at arrivals.', null, null, true);
  -- Custom location demo rides (manually entered Visakhapatnam spots!)
  perform _demo_ride(rohan, 'campus', 'NAD Junction', b + interval '1 day 2 hours', 3, 500,
                     'Heading towards NAD / Gopalapatnam side.', array[arjun]);
  perform _demo_ride(meera, 'MVP Colony', 'vtz-airport', b + interval '1 day 30 minutes', 4, 450,
                     'Early flight from MVP Double Road, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'rtc-complex', 'campus', b + interval '3 days', 4, 400,
                     null, array[priya]);

  -- Completed ride with no-show report.
  r8 := _demo_ride(kabir, 'campus', 'vtz-airport', b - interval '5 hours', 3, 650,
                   null, array[asha, arjun], 'COMPLETED');
  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at Rushikonda gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to UniLoop (GITAM Visakhapatnam) 👋',
    'You are Asha. Try HER Mode on Search, post custom Vizag locations, or open your Airport ride to test Group Chat!');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

grant execute on function public.reseed_demo_data() to service_role;
