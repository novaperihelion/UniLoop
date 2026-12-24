-- =====================================================================
-- Luggage Boot-Space Tracking, Flight/Train Matching, Positive Trust
-- Score (completed trips), and Pickup Gate Check-In
-- =====================================================================

alter table public.rides
  add column if not exists trip_code text
  check (trip_code is null or char_length(trip_code) between 2 and 16);

create index if not exists rides_trip_code_idx
  on public.rides (upper(trip_code))
  where trip_code is not null;

alter table public.ride_members
  add column if not exists bags int not null default 1 check (bags between 0 and 3),
  add column if not exists at_pickup_at timestamptz;

create function public.ride_total_bags(p_ride uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(bags)::int from ride_members where ride_id = p_ride), 0)
$$;

create function public.user_completed_rides(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int
  from ride_members m
  join rides r on r.id = m.ride_id
  where m.user_id = p_user and r.status = 'COMPLETED'
$$;

-- Update get_my_profile to include completed_rides.
drop function if exists public.get_my_profile();
create function public.get_my_profile()
returns table (id uuid, full_name text, email text, phone text, role text,
               gender text, is_demo boolean, is_blocked boolean,
               no_show_count int, completed_rides int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, c.email, c.phone, p.role, p.gender,
         p.is_demo, p.is_blocked, p.no_show_count,
         public.user_completed_rides(p.id)
  from profiles p join contacts c on c.user_id = p.id
  where p.id = auth.uid()
$$;

-- Update create_ride to accept optional trip_code and creator bags count.
drop function if exists public.create_ride(text, text, timestamptz, int, int, text, boolean);
create function public.create_ride(p_from text, p_to text, p_depart_at timestamptz,
                                   p_seats int, p_fare int, p_note text default null,
                                   p_women_only boolean default false,
                                   p_trip_code text default null,
                                   p_bags int default 1)
returns public.rides language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_her  boolean := coalesce(p_women_only, false);
  v_from text := btrim(coalesce(p_from, ''));
  v_to   text := btrim(coalesce(p_to, ''));
  v_code text := nullif(upper(regexp_replace(btrim(coalesce(p_trip_code, '')), '\s+', '', 'g')), '');
  v_bags int := coalesce(p_bags, 1);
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
  if v_code is not null and (char_length(v_code) not between 2 and 16 or v_code !~ '^[A-Z0-9-]+$') then
    raise exception 'Flight/train number should be 2–16 letters/digits (e.g. 6E-512 or 12727)';
  end if;
  if v_bags not between 0 and 3 then
    raise exception 'Luggage bags must be between 0 and 3';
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
                     est_fare, note, is_demo, women_only, trip_code)
  values (v_me.id, v_from, v_to, p_depart_at, p_seats, 1, p_fare,
          nullif(btrim(coalesce(p_note, '')), ''), v_me.is_demo, v_her, v_code)
  returning * into v_ride;

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at, bags)
  values (v_ride.id, v_me.id, 1,
          case when p_depart_at <= now() + interval '3 hours' then now() end,
          v_bags);
  return v_ride;
end $$;

-- Update join_ride to accept optional bags count (default 1).
drop function if exists public.join_ride(uuid);
create function public.join_ride(p_ride uuid, p_bags int default 1) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_bags int := coalesce(p_bags, 1);
begin
  if v_bags not between 0 and 3 then
    raise exception 'Luggage bags must be between 0 and 3';
  end if;
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.is_demo <> v_me.is_demo then
    raise exception 'Ride not found';
  end if;
  if v_ride.women_only and v_me.gender is distinct from 'female' then
    raise exception 'This is a HER (women-only) ride';
  end if;
  if exists (select 1 from ride_members where ride_id = p_ride and user_id = v_me.id) then
    raise exception 'You are already in this ride';
  end if;
  if v_ride.status = 'FULL' or v_ride.member_count >= v_ride.seats_total then
    raise exception 'Sorry, this ride just filled up';
  end if;
  if v_ride.status <> 'OPEN' then
    raise exception 'This ride is no longer active';
  end if;
  if v_ride.depart_at <= now() then
    raise exception 'This ride has already left';
  end if;
  perform _check_no_clash(v_me.id, v_ride.depart_at, p_ride);

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at, bags)
  values (p_ride, v_me.id, v_ride.time_version,
          case when v_ride.depart_at <= now() + interval '3 hours' then now() end,
          v_bags);

  delete from ride_waitlist where ride_id = p_ride and user_id = v_me.id;

  update rides set
    member_count = member_count + 1,
    status       = case when member_count + 1 >= seats_total then 'FULL'::ride_status else 'OPEN'::ride_status end,
    updated_at   = now()
  where id = p_ride
  returning * into v_ride;

  perform _notify_ride(p_ride, v_me.id, 'MEMBER_JOINED', v_me.full_name || ' joined your ride',
    _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place) || ' at ' || _ist(v_ride.depart_at)
    || '. Now ' || v_ride.member_count || ' people, about ₹'
    || ceil(v_ride.est_fare::numeric / v_ride.member_count) || ' each.');
  if v_ride.status = 'FULL' then
    perform _notify_ride(p_ride, null, 'RIDE_FULL', 'Your ride is full 🎉',
      'All seats are taken. Phone numbers are in the ride details.');
  end if;
  return v_ride;
end $$;

-- Update own luggage count in an active ride.
create function public.update_my_bags(p_ride uuid, p_bags int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  if p_bags is null or p_bags not between 0 and 3 then
    raise exception 'Luggage bags must be between 0 and 3';
  end if;
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  update ride_members set bags = p_bags where ride_id = p_ride and user_id = auth.uid();
  if not found then
    raise exception 'You are not in this ride';
  end if;
  -- Touch updated_at so Realtime refreshes boot-space meters on other devices.
  update rides set updated_at = now() where id = p_ride;
end $$;

-- 1-tap "I'm at the pickup gate" check-in (available from 45m before to 60m after departure).
create function public.mark_at_pickup(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_prev timestamptz;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  if now() < v_ride.depart_at - interval '45 minutes' then
    raise exception 'Pickup check-in opens 45 minutes before departure';
  end if;
  if now() > v_ride.depart_at + interval '60 minutes' then
    raise exception 'Check-in window has closed';
  end if;

  select at_pickup_at into v_prev from ride_members where ride_id = p_ride and user_id = v_me.id;
  if not found then
    raise exception 'You are not in this ride';
  end if;

  update ride_members set at_pickup_at = now() where ride_id = p_ride and user_id = v_me.id;
  update rides set updated_at = now() where id = p_ride;

  if v_prev is null then
    perform _notify_ride(
      p_ride,
      v_me.id,
      'AT_PICKUP',
      v_me.full_name || ' is at the pickup gate',
      _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place) || ' · ready for boarding.'
    );
  end if;
end $$;

-- Update get_ride_members to include bags, at_pickup_at, and completed_rides trust score.
drop function if exists public.get_ride_members(uuid);
create function public.get_ride_members(p_ride uuid)
returns table (user_id uuid, full_name text, phone text, is_creator boolean, joined_at timestamptz,
               confirmed boolean, accepted_current_time boolean, no_show_count int,
               completed_rides int, bags int, at_pickup_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.is_demo <> me_is_demo() then
    raise exception 'Ride not found';
  end if;
  if not (is_member(p_ride) or is_admin()) then
    raise exception 'Join the ride to see who is in it';
  end if;
  return query
    select m.user_id, p.full_name, c.phone, (m.user_id = v_ride.creator_id),
           m.joined_at,
           (m.confirmed_at is not null and m.accepted_version = v_ride.time_version),
           (m.accepted_version = v_ride.time_version),
           p.no_show_count,
           public.user_completed_rides(m.user_id),
           m.bags,
           m.at_pickup_at
    from ride_members m
    join profiles p on p.id = m.user_id
    join contacts c on c.user_id = m.user_id
    where m.ride_id = p_ride
    order by m.joined_at;
end $$;

-- Recreate views with trip_code, total_bags, creator_completed_rides, my_bags, and my_at_pickup_at.
drop view if exists public.my_ride_feed;
drop view if exists public.ride_feed;

create view public.ride_feed with (security_invoker = true) as
select r.id, r.from_place, r.to_place, r.depart_at, r.seats_total, r.member_count,
       (r.seats_total - r.member_count) as seats_left,
       r.est_fare,
       ceil(r.est_fare::numeric / greatest(r.member_count, 1))::int as share_now,
       ceil(r.est_fare::numeric / least(r.member_count + 1, r.seats_total))::int as share_if_join,
       r.status, r.note, r.trip_code, r.creator_id, p.full_name as creator_name,
       p.no_show_count as creator_no_shows,
       public.user_completed_rides(r.creator_id) as creator_completed_rides,
       r.time_version, r.created_at,
       r.women_only,
       public.ride_is_all_female(r.id) as all_members_female,
       public.is_member(r.id) as i_am_member,
       public.is_waitlisted(r.id) as i_am_waitlisted,
       public.ride_waitlist_count(r.id) as waitlist_count,
       public.ride_total_bags(r.id) as total_bags
from public.rides r
join public.profiles p on p.id = r.creator_id;

create view public.my_ride_feed with (security_invoker = true) as
select f.*, m.joined_at, m.confirmed_at, m.accepted_version,
       m.bags as my_bags,
       m.at_pickup_at as my_at_pickup_at,
       (m.accepted_version <> f.time_version) as needs_time_accept,
       (f.status in ('OPEN', 'FULL') and f.depart_at > now()
         and f.depart_at <= now() + interval '3 hours'
         and (m.confirmed_at is null or m.accepted_version <> f.time_version)) as needs_confirm
from public.ride_feed f
join public.ride_members m on m.ride_id = f.id and m.user_id = auth.uid();

-- Update demo seed to showcase flight/train codes, luggage meters, and trust streaks.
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
  r_her1 uuid;
  r_her2 uuid;
  r_suv uuid;
  r_duv uuid;
  r_asha uuid;
  r_hist1 uuid;
  r_hist2 uuid;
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

  -- R1: Asha is in it, unconfirmed yet (confirm flow + luggage chat + flight 6E-512).
  r1 := _demo_ride(rohan, 'campus', 'vtz-airport', b + interval '2 hours 45 minutes', 4, 650,
                   'Meeting at GITAM Main Gate.', array[priya, asha]);
  update rides set confirm_requested_at = now(), trip_code = '6E-512' where id = r1;
  update ride_members set confirmed_at = null, bags = 1 where ride_id = r1 and user_id = asha;
  update ride_members set bags = 1 where ride_id = r1 and user_id = rohan;
  update ride_members set bags = 1 where ride_id = r1 and user_id = priya;
  perform _notify(asha, r1, 'CONFIRM_REQUEST', 'Are you still coming?',
    'Your ride GITAM Rushikonda → Airport (VTZ) leaves at ' || _ist(b + interval '2 hours 45 minutes')
    || '. Confirm now, or your seat is released 2 hours before departure.');

  insert into ride_messages (ride_id, user_id, body, created_at) values
    (r1, rohan, 'Hey! Checking luggage before I book — I have 1 cabin trolley + backpack. What about you guys?', now() - interval '35 minutes'),
    (r1, priya, 'I have 1 medium suitcase and a laptop bag. A sedan boot should easily fit all of us!', now() - interval '22 minutes');

  -- HER Mode demo rides (female-only)
  r_her1 := _demo_ride(priya, 'campus', 'vtz-airport', b + interval '5 hours', 4, 700,
                       'Evening flight — HER women-only cab from Rushikonda girls hostel gate.', array[meera], null, true);
  update rides set trip_code = 'AI-452' where id = r_her1;

  r_her2 := _demo_ride(meera, 'campus', 'vskp-station', b + interval '1 day 4 hours', 3, 450,
                       'HER ride for Godavari Express.', null, null, true);
  update rides set trip_code = '12727' where id = r_her2;

  -- Heavy-luggage SUV showcase ride (5 bags -> triggers "Needs SUV" badge!)
  r_suv := _demo_ride(kabir, 'campus', 'vtz-airport', b + interval '3 hours 20 minutes', 4, 850,
                      'Big semester-break suitcases, booking an Innova.', array[meera, rohan]);
  update rides set trip_code = '6E-512' where id = r_suv;
  update ride_members set bags = 2 where ride_id = r_suv and user_id in (kabir, meera);
  update ride_members set bags = 1 where ride_id = r_suv and user_id = rohan;

  perform _demo_ride(arjun, 'campus', 'vskp-station', b + interval '3 hours 50 minutes', 3, 400,
                     null, null);

  r_duv := _demo_ride(priya, 'campus', 'duvvada', b + interval '1 day', 4, 750,
                      'Boarding at Duvvada platform 1.', array[kabir]);
  update rides set trip_code = '12864' where id = r_duv;

  -- Asha's own HER ride from Vizag Airport back to GITAM Rushikonda.
  r_asha := _demo_ride(asha, 'vtz-airport', 'campus', b + interval '2 days 1 hour', 3, 700,
                       'Landing from Hyderabad, can wait 20 min at arrivals.', null, null, true);
  update rides set trip_code = '6E-714' where id = r_asha;

  -- Custom location demo rides (NAD Junction & MVP Colony — FULL ride to test Waitlist!)
  perform _demo_ride(rohan, 'campus', 'NAD Junction', b + interval '1 day 2 hours', 2, 500,
                     'Heading towards NAD / Gopalapatnam side.', array[arjun]);
  perform _demo_ride(meera, 'MVP Colony', 'vtz-airport', b + interval '1 day 30 minutes', 4, 450,
                     'Early flight from MVP Double Road, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'rtc-complex', 'campus', b + interval '3 days', 4, 400,
                     null, array[priya]);

  -- Historical completed rides so trust scores (completed trips) appear immediately
  r_hist1 := _demo_ride(rohan, 'campus', 'vtz-airport', b - interval '3 days', 4, 650,
                        null, array[priya, asha, kabir], 'COMPLETED');
  r_hist2 := _demo_ride(priya, 'vtz-airport', 'campus', b - interval '6 days', 3, 650,
                        null, array[meera, asha], 'COMPLETED');
  r8 := _demo_ride(kabir, 'campus', 'vtz-airport', b - interval '5 hours', 3, 650,
                   null, array[asha, arjun], 'COMPLETED');
  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at Rushikonda gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to UniLoop (GITAM Visakhapatnam) 👋',
    'You are Asha. Search by flight (6E-512), check the luggage boot meter, try HER Mode, or open Group Chat!');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

grant select on public.ride_feed, public.my_ride_feed to authenticated;

revoke execute on function
  public.ride_total_bags(uuid), public.user_completed_rides(uuid),
  public.get_my_profile(),
  public.create_ride(text, text, timestamptz, int, int, text, boolean, text, int),
  public.join_ride(uuid, int),
  public.update_my_bags(uuid, int),
  public.mark_at_pickup(uuid),
  public.get_ride_members(uuid),
  public.reseed_demo_data()
from public, anon, authenticated;

grant execute on function
  public.ride_total_bags(uuid), public.user_completed_rides(uuid),
  public.get_my_profile(),
  public.create_ride(text, text, timestamptz, int, int, text, boolean, text, int),
  public.join_ride(uuid, int),
  public.update_my_bags(uuid, int),
  public.mark_at_pickup(uuid),
  public.get_ride_members(uuid)
to authenticated;

grant execute on function public.reseed_demo_data() to service_role;
