-- =====================================================================
-- 1) Private Cab Details (plate, car model) + Owner UPI ID (member-only)
--    Preserved permanently in My Rides history (Past & Upcoming).
-- 2) Fare Settlement Checklist (paid_at / paid_confirmed_at per member)
-- 3) Passive Ride Watches (ride_watches) — auto-notifies watchers when
--    a matching ride is created (respecting HER Mode & demo isolation).
-- =====================================================================

-- Private ride metadata: ONLY ride members (past or present) & admins can read.
create table public.ride_private_details (
  ride_id    uuid primary key references public.rides (id) on delete cascade,
  cab_plate  text check (cab_plate is null or char_length(btrim(cab_plate)) between 4 and 20),
  cab_model  text check (cab_model is null or char_length(btrim(cab_model)) between 2 and 60),
  payer_upi  text check (payer_upi is null or payer_upi ~ '^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$'),
  updated_at timestamptz not null default now()
);

alter table public.ride_private_details enable row level security;

create policy ride_private_read on public.ride_private_details for select to authenticated
  using (public.is_member(ride_id) or public.is_admin());

revoke all on public.ride_private_details from anon, authenticated;
grant select on public.ride_private_details to authenticated;

-- Settlement columns on ride_members.
alter table public.ride_members
  add column if not exists paid_at timestamptz,
  add column if not exists paid_confirmed_at timestamptz;

-- Passive ride watches: "Alert me when someone posts this route".
create table public.ride_watches (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  from_place  text not null check (char_length(btrim(from_place)) between 2 and 120),
  to_place    text not null check (char_length(btrim(to_place)) between 2 and 120),
  target_at   timestamptz not null,
  women_only  boolean not null default false,
  is_demo     boolean not null default false,
  notified_at timestamptz,
  created_at  timestamptz not null default now(),
  constraint watch_diff_places check (lower(btrim(from_place)) <> lower(btrim(to_place)))
);

create index ride_watches_active_idx on public.ride_watches (is_demo, target_at)
  where notified_at is null;
create index ride_watches_user_idx on public.ride_watches (user_id, target_at);

alter table public.ride_watches enable row level security;

create policy ride_watches_read on public.ride_watches for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.ride_watches from anon, authenticated;
grant select on public.ride_watches to authenticated;

-- Helper: fuzzy match two place strings/preset IDs inside SQL for watch notifications.
create function public._places_match(p_a text, p_b text) returns boolean
language sql stable set search_path = public as $$
  select lower(btrim(p_a)) = lower(btrim(p_b))
     or lower(_place_name(p_a)) like '%' || lower(btrim(p_b)) || '%'
     or lower(_place_name(p_b)) like '%' || lower(btrim(p_a)) || '%'
     or lower(_place_name(p_a)) like '%' || lower(_place_name(p_b)) || '%'
     or lower(_place_name(p_b)) like '%' || lower(_place_name(p_a)) || '%'
$$;

-- Owner updates cab plate, car model, and/or UPI ID (stays saved in My Rides history).
create function public.update_ride_cab_and_upi(
  p_ride uuid,
  p_cab_plate text default null,
  p_cab_model text default null,
  p_payer_upi text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me    profiles := _require_active_user();
  v_ride  rides;
  v_plate text := nullif(upper(regexp_replace(btrim(coalesce(p_cab_plate, '')), '\s+', ' ', 'g')), '');
  v_model text := nullif(btrim(coalesce(p_cab_model, '')), '');
  v_upi   text := nullif(lower(btrim(coalesce(p_payer_upi, ''))), '');
begin
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.creator_id <> v_me.id then
    raise exception 'Only the ride owner can update cab details or UPI ID';
  end if;
  if v_ride.status = 'CANCELLED' then
    raise exception 'Cannot update a cancelled ride';
  end if;
  if v_ride.status = 'COMPLETED' and v_ride.depart_at < now() - interval '24 hours' then
    raise exception 'Cab details lock 24 hours after departure';
  end if;
  if v_plate is not null and char_length(v_plate) not between 4 and 20 then
    raise exception 'Vehicle number should be 4 to 20 characters (e.g. AP 31 TV 4821)';
  end if;
  if v_model is not null and char_length(v_model) not between 2 and 60 then
    raise exception 'Car model should be 2 to 60 characters';
  end if;
  if v_upi is not null and v_upi !~ '^[a-z0-9._-]{2,64}@[a-z]{2,32}$' then
    raise exception 'Enter a valid UPI ID (e.g. name@okaxis or 9876543210@ybl)';
  end if;

  insert into ride_private_details (ride_id, cab_plate, cab_model, payer_upi, updated_at)
  values (p_ride, v_plate, v_model, v_upi, now())
  on conflict (ride_id) do update set
    cab_plate  = excluded.cab_plate,
    cab_model  = excluded.cab_model,
    payer_upi  = excluded.payer_upi,
    updated_at = now();

  update rides set updated_at = now() where id = p_ride;

  if v_plate is not null or v_upi is not null then
    perform _notify_ride(
      p_ride,
      v_me.id,
      'CAB_DETAILS_UPDATED',
      case when v_plate is not null then 'Cab details added: ' || v_plate else 'UPI split ID added' end,
      v_me.full_name || ' updated trip details for '
        || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
        || case when v_model is not null then ' (' || v_model || ')' else '' end
        || '. Open Ride Details to view or share your Safety Card.'
    );
  end if;
end $$;

create function public.get_ride_private_details(p_ride uuid)
returns table (cab_plate text, cab_model text, payer_upi text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.is_demo <> me_is_demo() then
    raise exception 'Ride not found';
  end if;
  if not (is_member(p_ride) or is_admin()) then
    raise exception 'Join the ride to view cab details and UPI ID';
  end if;

  return query
    select d.cab_plate, d.cab_model, d.payer_upi
    from ride_private_details d
    where d.ride_id = p_ride;
end $$;

-- Co-rider marks their fare share as paid via UPI/cash.
create function public.mark_fare_paid(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_share int;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status = 'CANCELLED' then
    raise exception 'This ride is not active';
  end if;
  if v_ride.creator_id = v_me.id then
    raise exception 'The ride owner collects the split — confirm co-riders instead';
  end if;
  update ride_members set paid_at = now()
  where ride_id = p_ride and user_id = v_me.id;
  if not found then
    raise exception 'You are not in this ride';
  end if;

  v_share := ceil(v_ride.est_fare::numeric / greatest(v_ride.member_count, 1))::int;
  update rides set updated_at = now() where id = p_ride;

  perform _notify(
    v_ride.creator_id,
    p_ride,
    'FARE_PAID',
    v_me.full_name || ' marked ₹' || v_share || ' as paid',
    'Open ' || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
      || ' to confirm receipt once it arrives in your UPI app.'
  );
end $$;

-- Ride owner confirms they received a co-rider's fare share.
create function public.confirm_fare_received(p_ride uuid, p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.creator_id <> v_me.id then
    raise exception 'Only the ride owner can confirm payments';
  end if;
  if p_member = v_me.id then
    raise exception 'Cannot confirm your own payment';
  end if;
  update ride_members
  set paid_at = coalesce(paid_at, now()),
      paid_confirmed_at = now()
  where ride_id = p_ride and user_id = p_member;
  if not found then
    raise exception 'That person is not in this ride';
  end if;

  update rides set updated_at = now() where id = p_ride;

  perform _notify(
    p_member,
    p_ride,
    'FARE_CONFIRMED',
    'Fare split settled ✓',
    v_me.full_name || ' confirmed receiving your cab share for '
      || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place) || '.'
  );
end $$;

-- Passive route watch RPCs.
create function public.watch_route(
  p_from text,
  p_to text,
  p_target_at timestamptz,
  p_women_only boolean default false
) returns public.ride_watches
language plpgsql security definer set search_path = public as $$
declare
  v_me    profiles := _require_active_user();
  v_from  text := btrim(coalesce(p_from, ''));
  v_to    text := btrim(coalesce(p_to, ''));
  v_her   boolean := coalesce(p_women_only, false);
  v_watch ride_watches;
begin
  if v_her and v_me.gender is distinct from 'female' then
    raise exception 'Only female students can create a HER route watch';
  end if;
  if char_length(v_from) not between 2 and 120 or char_length(v_to) not between 2 and 120 then
    raise exception 'Pickup and drop locations must be 2 to 120 characters';
  end if;
  if lower(v_from) = lower(v_to) then
    raise exception 'Pick two different places';
  end if;
  if p_target_at < now() then
    raise exception 'Watch time must be in the future';
  end if;
  if p_target_at > now() + interval '60 days' then
    raise exception 'You can watch routes up to 60 days ahead';
  end if;
  if (select count(*) from ride_watches where user_id = v_me.id and target_at > now() and notified_at is null) >= 5 then
    raise exception 'You can have at most 5 active route watches';
  end if;

  insert into ride_watches (user_id, from_place, to_place, target_at, women_only, is_demo)
  values (v_me.id, v_from, v_to, p_target_at, v_her, v_me.is_demo)
  returning * into v_watch;
  return v_watch;
end $$;

create function public.delete_watch(p_watch_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  delete from ride_watches where id = p_watch_id and user_id = auth.uid();
end $$;

-- Update create_ride to automatically notify matching passive route watchers!
create or replace function public.create_ride(p_from text, p_to text, p_depart_at timestamptz,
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
  w      record;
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

  -- Notify any students passively watching this route within ±60 minutes!
  for w in
    select rw.id, rw.user_id
    from ride_watches rw
    join profiles wp on wp.id = rw.user_id
    where rw.is_demo = v_me.is_demo
      and rw.notified_at is null
      and rw.user_id <> v_me.id
      and not wp.is_blocked
      and rw.target_at between p_depart_at - interval '60 minutes' and p_depart_at + interval '60 minutes'
      and _places_match(rw.from_place, v_from)
      and _places_match(rw.to_place, v_to)
      and (not rw.women_only or v_her)
      and (not v_her or wp.gender = 'female')
  loop
    perform _notify(
      w.user_id,
      v_ride.id,
      'WATCH_MATCH',
      'New ride matches your watched slot!',
      _place_name(v_from) || ' → ' || _place_name(v_to) || ' at ' || _ist(p_depart_at)
        || ' (~₹' || ceil(p_fare::numeric / 2) || ' each if you join). Tap to grab a seat!'
    );
    update ride_watches set notified_at = now() where id = w.id;
  end loop;

  return v_ride;
end $$;

-- Update get_ride_members to include paid_at and paid_confirmed_at.
drop function if exists public.get_ride_members(uuid);
create function public.get_ride_members(p_ride uuid)
returns table (user_id uuid, full_name text, phone text, is_creator boolean, joined_at timestamptz,
               confirmed boolean, accepted_current_time boolean, no_show_count int,
               completed_rides int, bags int, at_pickup_at timestamptz,
               paid_at timestamptz, paid_confirmed_at timestamptz)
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
           m.at_pickup_at,
           m.paid_at,
           m.paid_confirmed_at
    from ride_members m
    join profiles p on p.id = m.user_id
    join contacts c on c.user_id = m.user_id
    where m.ride_id = p_ride
    order by m.joined_at;
end $$;

-- Update my_ride_feed to include cab_plate, cab_model, payer_upi, and payment status
-- so BOTH Upcoming AND Past ride history show the logged cab plate & model!
drop view if exists public.my_ride_feed;
create view public.my_ride_feed with (security_invoker = true) as
select f.*, m.joined_at, m.confirmed_at, m.accepted_version,
       m.bags as my_bags,
       m.at_pickup_at as my_at_pickup_at,
       m.paid_at as my_paid_at,
       m.paid_confirmed_at as my_paid_confirmed_at,
       d.cab_plate,
       d.cab_model,
       d.payer_upi,
       (m.accepted_version <> f.time_version) as needs_time_accept,
       (f.status in ('OPEN', 'FULL') and f.depart_at > now()
         and f.depart_at <= now() + interval '3 hours'
         and (m.confirmed_at is null or m.accepted_version <> f.time_version)) as needs_confirm
from public.ride_feed f
join public.ride_members m on m.ride_id = f.id and m.user_id = auth.uid()
left join public.ride_private_details d on d.ride_id = f.id;

-- Update demo seed to populate cab details + UPI ID on BOTH active & completed rides
-- so judges immediately see cab plate history inside My Rides -> Past!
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
  delete from ride_watches where is_demo;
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

  -- R1: Asha's upcoming Airport ride (with cab plate, UPI ID, chat & flight 6E-512).
  r1 := _demo_ride(rohan, 'campus', 'vtz-airport', b + interval '2 hours 45 minutes', 4, 650,
                   'Meeting at GITAM Main Gate.', array[priya, asha]);
  update rides set confirm_requested_at = now(), trip_code = '6E-512' where id = r1;
  update ride_members set confirmed_at = null, bags = 1 where ride_id = r1 and user_id = asha;
  update ride_members set bags = 1 where ride_id = r1 and user_id in (rohan, priya);
  insert into ride_private_details (ride_id, cab_plate, cab_model, payer_upi)
  values (r1, 'AP 31 TV 4821', 'White Swift Dzire', 'rohan.iyer@okaxis');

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

  -- Heavy-luggage SUV showcase ride (5 bags -> Needs SUV badge!)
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

  -- Custom location demo rides (NAD Junction FULL for Waitlist + MVP Colony)
  perform _demo_ride(rohan, 'campus', 'NAD Junction', b + interval '1 day 2 hours', 2, 500,
                     'Heading towards NAD / Gopalapatnam side.', array[arjun]);
  perform _demo_ride(meera, 'MVP Colony', 'vtz-airport', b + interval '1 day 30 minutes', 4, 450,
                     'Early flight from MVP Double Road, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'rtc-complex', 'campus', b + interval '3 days', 4, 400,
                     null, array[priya]);

  -- Past / Completed ride history WITH cab plates & settled UPI records in My Rides -> Past!
  r_hist1 := _demo_ride(rohan, 'campus', 'vtz-airport', b - interval '3 days', 4, 650,
                        null, array[priya, asha, kabir], 'COMPLETED');
  insert into ride_private_details (ride_id, cab_plate, cab_model, payer_upi)
  values (r_hist1, 'AP 31 CH 2219', 'Silver Dzire Tour', 'rohan.iyer@okaxis');
  update ride_members set paid_at = b - interval '2 days', paid_confirmed_at = b - interval '2 days'
  where ride_id = r_hist1 and user_id in (priya, asha, kabir);

  r_hist2 := _demo_ride(priya, 'vtz-airport', 'campus', b - interval '6 days', 3, 650,
                        null, array[meera, asha], 'COMPLETED');
  insert into ride_private_details (ride_id, cab_plate, cab_model, payer_upi)
  values (r_hist2, 'AP 39 TQ 7740', 'White Etios Sedan', 'priya.nair@okhdfcbank');
  update ride_members set paid_at = b - interval '5 days', paid_confirmed_at = b - interval '5 days'
  where ride_id = r_hist2 and user_id in (meera, asha);

  r8 := _demo_ride(kabir, 'campus', 'vtz-airport', b - interval '5 hours', 3, 650,
                   null, array[asha, arjun], 'COMPLETED');
  insert into ride_private_details (ride_id, cab_plate, cab_model, payer_upi)
  values (r8, 'AP 31 BX 9012', 'Grey Innova Crysta', 'kabir.singh@ybl');
  update ride_members set paid_at = b - interval '4 hours', paid_confirmed_at = b - interval '4 hours'
  where ride_id = r8 and user_id = asha;

  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at Rushikonda gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to UniLoop (GITAM Visakhapatnam) 👋',
    'You are Asha. Open your Airport ride to try UPI Pay, Family Safety Card & Group Chat — or check Past rides for saved cab plates!');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

grant select on public.my_ride_feed to authenticated;

revoke execute on function
  public._places_match(text, text),
  public.update_ride_cab_and_upi(uuid, text, text, text),
  public.get_ride_private_details(uuid),
  public.mark_fare_paid(uuid),
  public.confirm_fare_received(uuid, uuid),
  public.watch_route(text, text, timestamptz, boolean),
  public.delete_watch(bigint),
  public.get_ride_members(uuid),
  public.reseed_demo_data()
from public, anon, authenticated;

grant execute on function
  public.update_ride_cab_and_upi(uuid, text, text, text),
  public.get_ride_private_details(uuid),
  public.mark_fare_paid(uuid),
  public.confirm_fare_received(uuid, uuid),
  public.watch_route(text, text, timestamptz, boolean),
  public.delete_watch(bigint),
  public.get_ride_members(uuid)
to authenticated;

grant execute on function public.reseed_demo_data() to service_role;
