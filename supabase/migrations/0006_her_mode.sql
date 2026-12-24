-- =====================================================================
-- HER Mode (Women-only rides)
-- ---------------------------------------------------------------------
-- Safety rules enforced inside Postgres (cannot be bypassed from browser):
--   1. Only users with gender = 'female' can create or join women_only rides.
--   2. Row Level Security hides women_only rides from non-female students
--      (only female students and admins can view them).
--   3. ride_is_all_female() verifies every current member in a ride is female.
--   4. Users in an active upcoming HER ride cannot switch gender away from
--      'female' without leaving that ride first.
-- =====================================================================

alter table public.profiles
  add column if not exists gender text
  check (gender is null or gender in ('female', 'male', 'other', 'prefer_not_to_say'));

alter table public.rides
  add column if not exists women_only boolean not null default false;

create function public.me_is_female() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and gender = 'female')
$$;

-- True only when the ride has at least one member and EVERY member is female.
create function public.ride_is_all_female(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ride_members where ride_id = p_ride)
     and not exists (
       select 1
       from ride_members m
       join profiles p on p.id = m.user_id
       where m.ride_id = p_ride
         and p.gender is distinct from 'female'
     )
$$;

-- Tighten rides RLS so non-female students cannot even view HER rides.
drop policy if exists rides_read on public.rides;
create policy rides_read on public.rides for select to authenticated
  using (
    is_demo = public.me_is_demo()
    and (not women_only or public.me_is_female() or public.is_admin())
  );

-- Update save_profile to accept optional gender.
drop function if exists public.save_profile(text, text);
create function public.save_profile(p_full_name text, p_phone text, p_gender text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 60 then
    raise exception 'Name must be 2 to 60 characters';
  end if;
  if p_phone is null or p_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;
  if p_gender is not null and p_gender not in ('female', 'male', 'other', 'prefer_not_to_say') then
    raise exception 'Invalid gender option';
  end if;
  if p_gender is not null and p_gender <> 'female' and exists (
    select 1
    from ride_members m
    join rides r on r.id = m.ride_id
    where m.user_id = auth.uid()
      and r.women_only
      and r.status in ('OPEN', 'FULL')
      and r.depart_at > now()
  ) then
    raise exception 'Leave your active HER (women-only) rides before changing gender';
  end if;

  update profiles
  set full_name = btrim(p_full_name),
      gender    = coalesce(p_gender, gender)
  where id = auth.uid();
  update contacts set phone = p_phone where user_id = auth.uid();
end $$;

-- Update get_my_profile to include gender.
drop function if exists public.get_my_profile();
create function public.get_my_profile()
returns table (id uuid, full_name text, email text, phone text, role text,
               gender text, is_demo boolean, is_blocked boolean, no_show_count int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, c.email, c.phone, p.role, p.gender,
         p.is_demo, p.is_blocked, p.no_show_count
  from profiles p join contacts c on c.user_id = p.id
  where p.id = auth.uid()
$$;

-- Update create_ride to accept p_women_only.
drop function if exists public.create_ride(text, text, timestamptz, int, int, text);
create function public.create_ride(p_from text, p_to text, p_depart_at timestamptz,
                                   p_seats int, p_fare int, p_note text default null,
                                   p_women_only boolean default false)
returns public.rides language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  v_her  boolean := coalesce(p_women_only, false);
begin
  if v_her and v_me.gender is distinct from 'female' then
    raise exception 'Only female students can create a HER (women-only) ride';
  end if;
  if p_from = p_to then
    raise exception 'Pick two different places';
  end if;
  if not exists (select 1 from places where id = p_from) or not exists (select 1 from places where id = p_to) then
    raise exception 'Unknown place';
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
  values (v_me.id, p_from, p_to, p_depart_at, p_seats, 1, p_fare,
          nullif(btrim(coalesce(p_note, '')), ''), v_me.is_demo, v_her)
  returning * into v_ride;

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at)
  values (v_ride.id, v_me.id, 1,
          case when p_depart_at <= now() + interval '3 hours' then now() end);
  return v_ride;
end $$;

-- Update join_ride to block non-female users from joining women_only rides.
create or replace function public.join_ride(p_ride uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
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

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at)
  values (p_ride, v_me.id, v_ride.time_version,
          case when v_ride.depart_at <= now() + interval '3 hours' then now() end);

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

-- Recreate views with women_only and all_members_female.
drop view if exists public.my_ride_feed;
drop view if exists public.ride_feed;

create view public.ride_feed with (security_invoker = true) as
select r.id, r.from_place, r.to_place, r.depart_at, r.seats_total, r.member_count,
       (r.seats_total - r.member_count) as seats_left,
       r.est_fare,
       ceil(r.est_fare::numeric / greatest(r.member_count, 1))::int as share_now,
       ceil(r.est_fare::numeric / least(r.member_count + 1, r.seats_total))::int as share_if_join,
       r.status, r.note, r.creator_id, p.full_name as creator_name,
       p.no_show_count as creator_no_shows, r.time_version, r.created_at,
       r.women_only,
       public.ride_is_all_female(r.id) as all_members_female,
       public.is_member(r.id) as i_am_member
from public.rides r
join public.profiles p on p.id = r.creator_id;

create view public.my_ride_feed with (security_invoker = true) as
select f.*, m.joined_at, m.confirmed_at, m.accepted_version,
       (m.accepted_version <> f.time_version) as needs_time_accept,
       (f.status in ('OPEN', 'FULL') and f.depart_at > now()
         and f.depart_at <= now() + interval '3 hours'
         and (m.confirmed_at is null or m.accepted_version <> f.time_version)) as needs_confirm
from public.ride_feed f
join public.ride_members m on m.ride_id = f.id and m.user_id = auth.uid();

-- Update demo seed helper & seed data with genders + 2 HER rides.
drop function if exists public._demo_ride(uuid, text, text, timestamptz, int, int, text, uuid[], public.ride_status);
create function public._demo_ride(p_creator uuid, p_from text, p_to text, p_depart timestamptz,
                                  p_seats int, p_fare int, p_note text, p_members uuid[],
                                  p_status public.ride_status default null,
                                  p_women_only boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_all uuid[] := array[p_creator] || coalesce(p_members, '{}');
  v_count int := array_length(v_all, 1);
  i int;
begin
  insert into rides (creator_id, from_place, to_place, depart_at, seats_total, member_count, est_fare,
                     note, status, is_demo, women_only, created_at)
  values (p_creator, p_from, p_to, p_depart, p_seats, v_count, p_fare, p_note,
          coalesce(p_status, case when v_count >= p_seats then 'FULL'::ride_status else 'OPEN'::ride_status end),
          true, coalesce(p_women_only, false), now() - interval '1 day')
  returning id into v_id;
  for i in 1 .. v_count loop
    insert into ride_members (ride_id, user_id, joined_at, accepted_version, confirmed_at)
    values (v_id, v_all[i], now() - interval '1 day' + (i * interval '10 minutes'), 1,
            case when p_depart <= now() + interval '3 hours' then now() - interval '5 minutes' end);
  end loop;
  return v_id;
end $$;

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

  -- R1: Asha is in it but has NOT confirmed yet (shows the confirm flow).
  r1 := _demo_ride(rohan, 'campus', 'hyd-airport', b + interval '2 hours 45 minutes', 4, 900,
                   'Indigo 6E-512. Meeting at main gate.', array[priya, asha]);
  update ride_members set confirmed_at = null where ride_id = r1 and user_id = asha;
  update rides set confirm_requested_at = now() where id = r1;
  perform _notify(asha, r1, 'CONFIRM_REQUEST', 'Are you still coming?',
    'Your ride Campus → Airport leaves at ' || _ist(b + interval '2 hours 45 minutes')
    || '. Confirm now, or your seat is released 2 hours before departure.');

  -- HER Mode demo rides (female-only)
  perform _demo_ride(priya, 'campus', 'hyd-airport', b + interval '5 hours', 4, 1100,
                     'Late evening flight — HER women-only cab from girls hostel gate.', array[meera], null, true);
  perform _demo_ride(meera, 'campus', 'secunderabad', b + interval '1 day 4 hours', 3, 750,
                     'HER ride for morning express train.', null, null, true);

  perform _demo_ride(kabir, 'campus', 'hyd-airport', b + interval '3 hours 20 minutes', 4, 850,
                     'Two big suitcases, will book an SUV.', array[meera]);
  perform _demo_ride(arjun, 'campus', 'hyd-airport', b + interval '3 hours 50 minutes', 3, 800,
                     null, null);
  perform _demo_ride(priya, 'campus', 'secunderabad', b + interval '1 day', 4, 700,
                     'Train 12760, Charminar Exp.', array[kabir]);
  -- Asha's own ride, still alone (she can change time / update fare / cancel).
  perform _demo_ride(asha, 'hyd-airport', 'campus', b + interval '2 days 1 hour', 3, 950,
                     'Landing from Delhi, can wait 20 min.', null, null, true);
  perform _demo_ride(rohan, 'campus', 'nampally', b + interval '1 day 2 hours', 2, 600,
                     null, array[arjun]);
  perform _demo_ride(meera, 'campus', 'hyd-airport', b + interval '1 day 30 minutes', 4, 900,
                     'Early flight, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'kacheguda', 'campus', b + interval '3 days', 4, 750,
                     null, array[priya]);
  -- Completed ride with no-show report.
  r8 := _demo_ride(kabir, 'campus', 'hyd-airport', b - interval '5 hours', 3, 900,
                   null, array[asha, arjun], 'COMPLETED');
  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at the gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to the UniLoop demo 👋',
    'You are Asha. Try toggling HER Mode on the Search page to browse women-only rides!');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

-- Re-apply privileges cleanly.
grant select on public.ride_feed, public.my_ride_feed to authenticated;

revoke execute on function
  public.me_is_female(), public.ride_is_all_female(uuid),
  public.save_profile(text, text, text), public.get_my_profile(),
  public.create_ride(text, text, timestamptz, int, int, text, boolean),
  public.join_ride(uuid),
  public._demo_ride(uuid, text, text, timestamptz, int, int, text, uuid[], public.ride_status, boolean),
  public.reseed_demo_data()
from public, anon, authenticated;

grant execute on function
  public.me_is_female(), public.ride_is_all_female(uuid),
  public.save_profile(text, text, text), public.get_my_profile(),
  public.create_ride(text, text, timestamptz, int, int, text, boolean),
  public.join_ride(uuid)
to authenticated;

grant execute on function public.reseed_demo_data() to service_role;
