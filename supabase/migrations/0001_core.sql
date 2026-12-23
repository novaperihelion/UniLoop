-- =====================================================================
-- UniLoop core schema
-- ---------------------------------------------------------------------
-- Design rules (read this first):
--   * All times are stored as timestamptz (UTC inside Postgres).
--     The app shows them in Asia/Kolkata.
--   * Browsers can only READ tables (through Row Level Security).
--     Every WRITE goes through a SECURITY DEFINER function below, so
--     business rules (no overbooking, no duplicate joins...) cannot be
--     skipped by calling the API directly.
--   * "Demo world" vs "real world": demo accounts only ever see demo
--     data, real accounts never see demo data.
-- =====================================================================

-- ---------- Types ----------------------------------------------------
create type public.ride_status   as enum ('OPEN', 'FULL', 'COMPLETED', 'CANCELLED');
create type public.place_kind    as enum ('CAMPUS', 'AIRPORT', 'RAILWAY');
create type public.report_reason as enum ('NO_SHOW', 'RUDE', 'SPAM', 'OTHER');
create type public.report_status as enum ('PENDING', 'UPHELD', 'DISMISSED');

-- ---------- Tables ---------------------------------------------------

-- Small key/value store for server-side settings (e.g. allowed email domain).
create table public.app_settings (
  key   text primary key,
  value text not null
);

-- Fixed list of pickup / drop points. Edit these rows for your college.
create table public.places (
  id         text primary key,
  name       text not null,
  short_name text not null,
  kind       public.place_kind not null,
  sort_order int  not null default 0
);

-- Public-ish profile: visible to other students of the same "world".
-- No phone or email here on purpose (see contacts).
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  full_name     text check (full_name is null or char_length(btrim(full_name)) between 2 and 60),
  role          text not null default 'student' check (role in ('student', 'admin')),
  is_demo       boolean not null default false,
  is_blocked    boolean not null default false,
  no_show_count int not null default 0 check (no_show_count >= 0),
  created_at    timestamptz not null default now()
);

-- Private contact details. Only you, and people in a ride with you, can read them.
create table public.contacts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email   text not null,
  phone   text check (phone is null or phone ~ '^[6-9][0-9]{9}$')
);

create table public.rides (
  id                   uuid primary key default gen_random_uuid(),
  creator_id           uuid not null references public.profiles (id),
  from_place           text not null references public.places (id),
  to_place             text not null references public.places (id),
  depart_at            timestamptz not null,
  seats_total          int  not null check (seats_total between 2 and 6), -- includes the creator
  member_count         int  not null default 0,
  est_fare             int  not null check (est_fare between 50 and 10000), -- whole cab, in rupees
  note                 text check (note is null or char_length(note) <= 200),
  status               public.ride_status not null default 'OPEN',
  is_demo              boolean not null default false,
  time_version         int not null default 1,       -- bumps every time depart_at changes
  confirm_requested_at timestamptz,                  -- set by the T-3h job
  alone_warned_at      timestamptz,                  -- set by the T-3h job
  released_at          timestamptz,                  -- set by the T-2h job
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint different_places check (from_place <> to_place),
  -- Last line of defence against overbooking: the DB refuses any row
  -- where more people are in the ride than there are seats.
  constraint no_overbooking check (member_count between 0 and seats_total)
);

create index rides_search_idx on public.rides (from_place, to_place, depart_at)
  where status in ('OPEN', 'FULL');
create index rides_creator_idx on public.rides (creator_id);

create table public.ride_members (
  ride_id          uuid not null references public.rides (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  joined_at        timestamptz not null default now(),
  confirmed_at     timestamptz,  -- answered "Yes, I'm coming" in the last 3 hours
  accepted_version int not null, -- which ride time_version this member agreed to
  -- The primary key makes a duplicate join impossible.
  primary key (ride_id, user_id)
);
create index ride_members_user_idx on public.ride_members (user_id);

create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  ride_id    uuid references public.rides (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.reports (
  id          bigint generated always as identity primary key,
  ride_id     uuid not null references public.rides (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason      public.report_reason not null,
  details     text check (details is null or char_length(details) <= 500),
  status      public.report_status not null default 'PENDING',
  admin_note  text,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  constraint not_self check (reporter_id <> reported_id),
  constraint one_report_per_reason unique (ride_id, reporter_id, reported_id, reason)
);

-- ---------- Seed: places (edit for your college) ----------------------
insert into public.places (id, name, short_name, kind, sort_order) values
  ('campus',       'Campus Main Gate',                 'Campus',        'CAMPUS',  1),
  ('hyd-airport',  'Rajiv Gandhi Intl Airport (HYD)',  'Airport',       'AIRPORT', 2),
  ('secunderabad', 'Secunderabad Junction (SC)',       'Secunderabad',  'RAILWAY', 3),
  ('nampally',     'Hyderabad Deccan / Nampally (HYB)','Nampally',      'RAILWAY', 4),
  ('kacheguda',    'Kacheguda (KCG)',                  'Kacheguda',     'RAILWAY', 5),
  ('lingampally',  'Lingampally (LPI)',                'Lingampally',   'RAILWAY', 6);

-- =====================================================================
-- Helper functions (used by RLS policies and by other functions)
-- =====================================================================

create function public.me_is_demo() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_demo from profiles where id = auth.uid()), false)
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and not is_blocked)
$$;

create function public.is_member(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ride_members where ride_id = p_ride and user_id = auth.uid())
$$;

-- True if the caller and p_user are in the same (recent or upcoming) ride.
create function public.shares_ride_with(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from ride_members a
    join ride_members b on b.ride_id = a.ride_id
    join rides r        on r.id = a.ride_id
    where a.user_id = auth.uid()
      and b.user_id = p_user
      and r.status <> 'CANCELLED'
      and r.depart_at > now() - interval '2 days'
  )
$$;

-- Format a timestamp in IST for notification text. IST has no daylight
-- saving, so a fixed +05:30 offset is always correct.
create function public._ist(p_ts timestamptz) returns text
language sql immutable as $$
  select to_char((p_ts at time zone 'UTC') + interval '5 hours 30 minutes', 'DD Mon, HH12:MI AM')
$$;

create function public._place_name(p_id text) returns text
language sql stable set search_path = public as $$
  select short_name from places where id = p_id
$$;

create function public._notify(p_user uuid, p_ride uuid, p_kind text, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, ride_id, kind, title, body)
  values (p_user, p_ride, p_kind, p_title, p_body)
$$;

-- Notify every member of a ride except one person (usually the actor).
create function public._notify_ride(p_ride uuid, p_except uuid, p_kind text, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, ride_id, kind, title, body)
  select m.user_id, p_ride, p_kind, p_title, p_body
  from ride_members m
  where m.ride_id = p_ride and m.user_id is distinct from p_except
$$;

-- Raises a friendly error unless the caller is logged in, has finished
-- their profile and is not blocked. Returns their profile row.
create function public._require_active_user() returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare
  v_me profiles;
  v_phone text;
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  select * into v_me from profiles where id = auth.uid();
  if not found then
    raise exception 'Profile not found';
  end if;
  if v_me.is_blocked then
    raise exception 'Your account is blocked. Please contact the admin.';
  end if;
  select phone into v_phone from contacts where user_id = v_me.id;
  if v_me.full_name is null or v_phone is null then
    raise exception 'Please add your name and phone number first';
  end if;
  return v_me;
end $$;

-- A person cannot be in two active rides that leave within 90 minutes
-- of each other. Stops double-booking yourself and spam posts.
create function public._check_no_clash(p_user uuid, p_depart timestamptz, p_ignore_ride uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_other timestamptz;
begin
  select r.depart_at into v_other
  from ride_members m join rides r on r.id = m.ride_id
  where m.user_id = p_user
    and r.status in ('OPEN', 'FULL')
    and r.id is distinct from p_ignore_ride
    and r.depart_at between p_depart - interval '90 minutes' and p_depart + interval '90 minutes'
  limit 1;
  if found then
    raise exception 'You are already in another ride at %', _ist(v_other);
  end if;
end $$;

-- =====================================================================
-- Sign-up trigger: create profile + contacts when a user signs up.
-- Also enforces the college email domain inside the database.
-- =====================================================================
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_demo   boolean := coalesce((new.raw_app_meta_data ->> 'is_demo')::boolean, false)
                      or lower(split_part(new.email, '@', 2)) = 'demo.example.com';
  v_domain text;
begin
  select value into v_domain from app_settings where key = 'allowed_domain';
  if not v_demo and coalesce(v_domain, '') <> ''
     and lower(split_part(new.email, '@', 2)) <> lower(v_domain) then
    raise exception 'Only @% email addresses can sign up', v_domain;
  end if;
  insert into profiles (id, is_demo) values (new.id, v_demo);
  insert into contacts (user_id, email) values (new.id, lower(new.email));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- Core ride logic
-- =====================================================================

-- Removes one member from a ride and keeps everything consistent:
-- seat count, status, creator hand-over, cancellation, notifications.
-- Used by leave_ride, the T-2h release job and admin blocking.
create function public._remove_member(p_ride uuid, p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
  v_next uuid;
  v_name text;
begin
  -- Lock the ride row: any other join/leave on this ride waits here.
  select * into v_ride from rides where id = p_ride for update;
  if not found then
    raise exception 'Ride not found';
  end if;

  delete from ride_members where ride_id = p_ride and user_id = p_user;
  if not found then
    raise exception 'You are not in this ride';
  end if;

  select coalesce(full_name, 'Someone') into v_name from profiles where id = p_user;

  if v_ride.member_count <= 1 then
    -- Nobody left: cancel the ride.
    update rides set member_count = 0, status = 'CANCELLED', updated_at = now()
    where id = p_ride;
    return;
  end if;

  if v_ride.creator_id = p_user then
    -- Creator left: the member who joined earliest takes over.
    select user_id into v_next from ride_members
    where ride_id = p_ride order by joined_at, user_id limit 1;
  end if;

  update rides set
    member_count = member_count - 1,
    creator_id   = coalesce(v_next, creator_id),
    status       = case when status = 'FULL' and depart_at > now() then 'OPEN'::ride_status else status end,
    updated_at   = now()
  where id = p_ride;

  perform _notify_ride(p_ride, v_next,
    case when p_reason = 'RELEASED' then 'SEAT_RELEASED' else 'MEMBER_LEFT' end,
    case when p_reason = 'RELEASED' then 'A seat opened up' else v_name || ' left your ride' end,
    case when p_reason = 'RELEASED'
         then v_name || ' did not confirm, so their seat was released. The share may go up.'
         else 'The estimated share may change. ' || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place) end);

  if v_next is not null then
    perform _notify(v_next, p_ride, 'OWNER_CHANGED', 'You now manage this ride',
      v_name || ' left, so you are the new ride owner for ' || _place_name(v_ride.from_place)
      || ' → ' || _place_name(v_ride.to_place) || ' at ' || _ist(v_ride.depart_at) || '.');
  end if;
end $$;

create function public.save_profile(p_full_name text, p_phone text) returns void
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
  update profiles set full_name = btrim(p_full_name) where id = auth.uid();
  update contacts set phone = p_phone where user_id = auth.uid();
end $$;

create function public.get_my_profile()
returns table (id uuid, full_name text, email text, phone text, role text,
               is_demo boolean, is_blocked boolean, no_show_count int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, c.email, c.phone, p.role, p.is_demo, p.is_blocked, p.no_show_count
  from profiles p join contacts c on c.user_id = p.id
  where p.id = auth.uid()
$$;

create function public.create_ride(p_from text, p_to text, p_depart_at timestamptz,
                                   p_seats int, p_fare int, p_note text default null)
returns public.rides language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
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
  -- Anti-spam: at most 3 upcoming rides created per person.
  if (select count(*) from rides where creator_id = v_me.id
        and status in ('OPEN', 'FULL') and depart_at > now()) >= 3 then
    raise exception 'You can have at most 3 upcoming rides that you created';
  end if;
  perform _check_no_clash(v_me.id, p_depart_at, null);

  insert into rides (creator_id, from_place, to_place, depart_at, seats_total, member_count,
                     est_fare, note, is_demo)
  values (v_me.id, p_from, p_to, p_depart_at, p_seats, 1, p_fare,
          nullif(btrim(coalesce(p_note, '')), ''), v_me.is_demo)
  returning * into v_ride;

  insert into ride_members (ride_id, user_id, accepted_version, confirmed_at)
  values (v_ride.id, v_me.id, 1,
          case when p_depart_at <= now() + interval '3 hours' then now() end);
  return v_ride;
end $$;

-- ATOMIC JOIN. The "for update" lock means two people pressing Join on
-- the last seat at the same moment are handled one after the other:
-- the first gets the seat, the second sees "this ride just filled up".
create function public.join_ride(p_ride uuid) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.is_demo <> v_me.is_demo then
    raise exception 'Ride not found';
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

  -- Late joiners (inside the 3-hour window) count as confirmed.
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

-- ATOMIC LEAVE (uses the same row lock through _remove_member).
create function public.leave_ride(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  if v_ride.depart_at <= now() then
    raise exception 'This ride has already left';
  end if;
  perform _remove_member(p_ride, auth.uid(), 'LEFT');
end $$;

-- "Yes, I'm still coming" — only possible inside the 3-hour window.
create function public.confirm_seat(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status not in ('OPEN', 'FULL') or v_ride.depart_at <= now() then
    raise exception 'This ride is no longer active';
  end if;
  if v_ride.depart_at > now() + interval '3 hours' then
    raise exception 'You can confirm from 3 hours before departure';
  end if;
  update ride_members set confirmed_at = now(), accepted_version = v_ride.time_version
  where ride_id = p_ride and user_id = auth.uid();
  if not found then
    raise exception 'You are not in this ride';
  end if;
end $$;

-- Accept a changed departure time.
create function public.accept_time_change(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride;
  if not found or v_ride.status not in ('OPEN', 'FULL') or v_ride.depart_at <= now() then
    raise exception 'This ride is no longer active';
  end if;
  update ride_members set
    accepted_version = v_ride.time_version,
    confirmed_at = case when v_ride.depart_at <= now() + interval '3 hours' then now() else confirmed_at end
  where ride_id = p_ride and user_id = auth.uid();
  if not found then
    raise exception 'You are not in this ride';
  end if;
end $$;

-- Creator changes the time: everyone else must accept again.
create function public.update_ride_time(p_ride uuid, p_depart_at timestamptz) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.creator_id <> v_me.id then
    raise exception 'Only the ride owner can change the time';
  end if;
  if v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  if p_depart_at < now() + interval '30 minutes' then
    raise exception 'Departure must be at least 30 minutes from now';
  end if;
  if p_depart_at > now() + interval '60 days' then
    raise exception 'You can only plan rides up to 60 days ahead';
  end if;
  if p_depart_at = v_ride.depart_at then
    raise exception 'That is the same time';
  end if;
  perform _check_no_clash(v_me.id, p_depart_at, p_ride);

  update rides set
    depart_at = p_depart_at,
    time_version = time_version + 1,
    confirm_requested_at = null,
    alone_warned_at = null,
    released_at = null,
    updated_at = now()
  where id = p_ride
  returning * into v_ride;

  update ride_members set
    confirmed_at = case when user_id = v_me.id and p_depart_at <= now() + interval '3 hours' then now() end,
    accepted_version = case when user_id = v_me.id then v_ride.time_version else accepted_version end
  where ride_id = p_ride;

  perform _notify_ride(p_ride, v_me.id, 'TIME_CHANGED', 'Departure time changed',
    v_me.full_name || ' moved the ride to ' || _ist(p_depart_at)
    || '. Please accept the new time or leave the ride.');
  return v_ride;
end $$;

create function public.cancel_ride(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.creator_id is distinct from auth.uid() then
    raise exception 'Only the ride owner can cancel the ride';
  end if;
  if v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  update rides set status = 'CANCELLED', updated_at = now() where id = p_ride;
  perform _notify_ride(p_ride, auth.uid(), 'RIDE_CANCELLED', 'Ride cancelled',
    'The owner cancelled ' || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
    || ' at ' || _ist(v_ride.depart_at) || '.');
end $$;

-- Member list with phone numbers. Only members of this ride (or an admin) may call it.
create function public.get_ride_members(p_ride uuid)
returns table (user_id uuid, full_name text, phone text, is_creator boolean, joined_at timestamptz,
               confirmed boolean, accepted_current_time boolean, no_show_count int)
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
           p.no_show_count
    from ride_members m
    join profiles p on p.id = m.user_id
    join contacts c on c.user_id = m.user_id
    where m.ride_id = p_ride
    order by m.joined_at;
end $$;

create function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null
$$;

-- =====================================================================
-- Reports and admin tools
-- =====================================================================

create function public.report_user(p_ride uuid, p_user uuid, p_reason public.report_reason,
                                   p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  select * into v_ride from rides where id = p_ride;
  if not found or not is_member(p_ride) then
    raise exception 'You can only report people from your own rides';
  end if;
  if not exists (select 1 from ride_members where ride_id = p_ride and user_id = p_user) then
    raise exception 'That person is not in this ride';
  end if;
  if p_user = auth.uid() then
    raise exception 'You cannot report yourself';
  end if;
  if p_reason = 'NO_SHOW' and now() < v_ride.depart_at - interval '15 minutes' then
    raise exception 'You can report a no-show only around departure time';
  end if;
  if (select count(*) from reports where reporter_id = auth.uid()
        and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many reports today. Please try again tomorrow.';
  end if;
  begin
    insert into reports (ride_id, reporter_id, reported_id, reason, details)
    values (p_ride, auth.uid(), p_user, p_reason, nullif(btrim(coalesce(p_details, '')), ''));
  exception when unique_violation then
    raise exception 'You already reported this person for this ride';
  end;
end $$;

create function public._require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Admins only';
  end if;
end $$;

create function public.admin_cancel_ride(p_ride uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ride rides;
begin
  perform _require_admin();
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.is_demo <> me_is_demo() then
    raise exception 'Ride not found';
  end if;
  if v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  update rides set status = 'CANCELLED', updated_at = now() where id = p_ride;
  perform _notify_ride(p_ride, null, 'RIDE_CANCELLED', 'Ride removed by admin',
    _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place) || ' at ' || _ist(v_ride.depart_at)
    || ' was removed. Reason: ' || coalesce(nullif(btrim(p_reason), ''), 'not given'));
end $$;

create function public.admin_set_blocked(p_user uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_target profiles;
  r record;
begin
  perform _require_admin();
  select * into v_target from profiles where id = p_user;
  if not found or v_target.is_demo <> me_is_demo() then
    raise exception 'User not found';
  end if;
  if p_user = auth.uid() then
    raise exception 'You cannot block yourself';
  end if;
  update profiles set is_blocked = p_blocked where id = p_user;
  if p_blocked then
    -- Remove a blocked user from every upcoming ride so others are not stranded.
    for r in
      select m.ride_id from ride_members m join rides x on x.id = m.ride_id
      where m.user_id = p_user and x.status in ('OPEN', 'FULL') and x.depart_at > now()
    loop
      perform _remove_member(r.ride_id, p_user, 'BLOCKED');
    end loop;
    perform _notify(p_user, null, 'ACCOUNT_BLOCKED', 'Your account was blocked',
      'An admin blocked your account after reviewing reports. Contact the admin if this is a mistake.');
  else
    perform _notify(p_user, null, 'ACCOUNT_UNBLOCKED', 'Your account is active again',
      'An admin unblocked your account. Welcome back!');
  end if;
end $$;

create function public.admin_resolve_report(p_report bigint, p_uphold boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_rep reports;
begin
  perform _require_admin();
  select * into v_rep from reports where id = p_report for update;
  if not found or (select is_demo from profiles where id = v_rep.reporter_id) <> me_is_demo() then
    raise exception 'Report not found';
  end if;
  if v_rep.status <> 'PENDING' then
    raise exception 'This report was already reviewed';
  end if;
  update reports set
    status = case when p_uphold then 'UPHELD'::report_status else 'DISMISSED'::report_status end,
    admin_note = nullif(btrim(coalesce(p_note, '')), ''),
    resolved_at = now()
  where id = p_report;
  if p_uphold and v_rep.reason = 'NO_SHOW' then
    update profiles set no_show_count = no_show_count + 1 where id = v_rep.reported_id;
  end if;
  perform _notify(v_rep.reporter_id, v_rep.ride_id, 'REPORT_RESOLVED', 'Your report was reviewed',
    case when p_uphold then 'Thanks — an admin agreed with your report and took action.'
         else 'An admin reviewed your report and did not take action this time.' end);
end $$;

create function public.admin_list_reports()
returns table (id bigint, ride_id uuid, reason public.report_reason, details text,
               status public.report_status, created_at timestamptz,
               reporter_id uuid, reporter_name text, reported_id uuid, reported_name text,
               reported_blocked boolean, reported_no_shows int,
               from_place text, to_place text, depart_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_admin();
  return query
    select r.id, r.ride_id, r.reason, r.details, r.status, r.created_at,
           r.reporter_id, a.full_name, r.reported_id, b.full_name, b.is_blocked, b.no_show_count,
           x.from_place, x.to_place, x.depart_at
    from reports r
    join profiles a on a.id = r.reporter_id
    join profiles b on b.id = r.reported_id
    join rides x on x.id = r.ride_id
    where a.is_demo = me_is_demo()
    order by (r.status = 'PENDING') desc, r.created_at desc
    limit 200;
end $$;

create function public.admin_list_users(p_search text default null)
returns table (id uuid, full_name text, email text, role text, is_blocked boolean,
               no_show_count int, reports_against bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_admin();
  return query
    select p.id, p.full_name, c.email, p.role, p.is_blocked, p.no_show_count,
           (select count(*) from reports r where r.reported_id = p.id),
           p.created_at
    from profiles p join contacts c on c.user_id = p.id
    where p.is_demo = me_is_demo()
      and (p_search is null or p_search = ''
           or p.full_name ilike '%' || p_search || '%' or c.email ilike '%' || p_search || '%')
    order by p.is_blocked desc, p.no_show_count desc, p.created_at desc
    limit 200;
end $$;

-- =====================================================================
-- Scheduled job (pg_cron runs this every 5 minutes, see 0002)
-- =====================================================================
create function public.run_ride_jobs() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
  m record;
  v_completed int := 0;
  v_asked int := 0;
  v_released int := 0;
begin
  -- 1) Rides that left more than an hour ago are COMPLETED.
  update rides set status = 'COMPLETED', updated_at = now()
  where status in ('OPEN', 'FULL') and depart_at < now() - interval '1 hour';
  get diagnostics v_completed = row_count;

  -- 2) T-3h: ask unconfirmed members to confirm; warn lonely creators.
  for r in
    select * from rides
    where status in ('OPEN', 'FULL') and confirm_requested_at is null
      and depart_at > now() and depart_at <= now() + interval '3 hours'
    for update skip locked
  loop
    insert into notifications (user_id, ride_id, kind, title, body)
    select mm.user_id, r.id, 'CONFIRM_REQUEST', 'Are you still coming?',
           'Your ride ' || _place_name(r.from_place) || ' → ' || _place_name(r.to_place) || ' leaves at '
           || _ist(r.depart_at) || '. Confirm now, or your seat is released 2 hours before departure.'
    from ride_members mm
    where mm.ride_id = r.id and (mm.confirmed_at is null or mm.accepted_version <> r.time_version);

    if r.member_count = 1 and r.alone_warned_at is null then
      perform _notify(r.creator_id, r.id, 'ALONE_WARNING', 'Nobody has joined yet',
        'Your ride at ' || _ist(r.depart_at) || ' still has only you. Share the link, change the time, '
        || 'or plan to go alone.');
    end if;

    update rides set confirm_requested_at = now(),
                     alone_warned_at = case when member_count = 1 then now() else alone_warned_at end
    where id = r.id;
    v_asked := v_asked + 1;
  end loop;

  -- 3) T-2h: release seats of people who did not confirm. Everyone gets at
  --    least 15 minutes after being asked (matters if the time was changed late).
  for r in
    select * from rides
    where status in ('OPEN', 'FULL') and released_at is null
      and confirm_requested_at is not null
      and confirm_requested_at <= now() - interval '15 minutes'
      and depart_at > now() and depart_at <= now() + interval '2 hours'
    for update skip locked
  loop
    update rides set released_at = now() where id = r.id;
    for m in
      select mm.user_id from ride_members mm
      where mm.ride_id = r.id and (mm.confirmed_at is null or mm.accepted_version <> r.time_version)
      order by mm.joined_at desc
    loop
      perform _remove_member(r.id, m.user_id, 'RELEASED');
      perform _notify(m.user_id, r.id, 'SEAT_RELEASED', 'Your seat was released',
        'You did not confirm the ride at ' || _ist(r.depart_at) || ', so your seat was given up. '
        || 'You can join again if seats are left.');
      v_released := v_released + 1;
    end loop;
  end loop;

  return jsonb_build_object('completed', v_completed, 'asked', v_asked, 'released', v_released);
end $$;

-- =====================================================================
-- Views (security_invoker = the reader's RLS rules apply)
-- =====================================================================
create view public.ride_feed with (security_invoker = true) as
select r.id, r.from_place, r.to_place, r.depart_at, r.seats_total, r.member_count,
       (r.seats_total - r.member_count) as seats_left,
       r.est_fare,
       ceil(r.est_fare::numeric / greatest(r.member_count, 1))::int as share_now,
       ceil(r.est_fare::numeric / least(r.member_count + 1, r.seats_total))::int as share_if_join,
       r.status, r.note, r.creator_id, p.full_name as creator_name,
       p.no_show_count as creator_no_shows, r.time_version, r.created_at,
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

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.app_settings  enable row level security;
alter table public.places        enable row level security;
alter table public.profiles      enable row level security;
alter table public.contacts      enable row level security;
alter table public.rides         enable row level security;
alter table public.ride_members  enable row level security;
alter table public.notifications enable row level security;
alter table public.reports       enable row level security;

create policy places_read on public.places for select using (true);

create policy profiles_read on public.profiles for select to authenticated
  using (is_demo = public.me_is_demo());

create policy contacts_read on public.contacts for select to authenticated
  using (user_id = (select auth.uid()) or public.shares_ride_with(user_id));

create policy rides_read on public.rides for select to authenticated
  using (is_demo = public.me_is_demo());

create policy members_read on public.ride_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(ride_id) or public.is_admin());

create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy reports_read on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()));

-- ---------- Privileges: read-only tables, writes only through functions
revoke all on all tables in schema public from anon, authenticated;
grant select on public.places to anon, authenticated;
grant select on public.profiles, public.contacts, public.rides, public.ride_members,
                public.notifications, public.reports to authenticated;
grant select on public.ride_feed, public.my_ride_feed to authenticated;
grant update (read_at) on public.notifications to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.me_is_demo(), public.is_admin(), public.is_member(uuid), public.shares_ride_with(uuid),
  public.save_profile(text, text), public.get_my_profile(),
  public.create_ride(text, text, timestamptz, int, int, text),
  public.join_ride(uuid), public.leave_ride(uuid), public.confirm_seat(uuid),
  public.accept_time_change(uuid), public.update_ride_time(uuid, timestamptz),
  public.cancel_ride(uuid), public.get_ride_members(uuid), public.mark_notifications_read(),
  public.report_user(uuid, uuid, public.report_reason, text),
  public.admin_cancel_ride(uuid, text), public.admin_set_blocked(uuid, boolean),
  public.admin_resolve_report(bigint, boolean, text),
  public.admin_list_reports(), public.admin_list_users(text)
to authenticated;
