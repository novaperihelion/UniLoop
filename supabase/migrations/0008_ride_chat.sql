-- =====================================================================
-- Ride-scoped Group Chat
-- ---------------------------------------------------------------------
-- Only members of a specific ride (and admins) can read or send messages
-- in that ride's chat. Great for checking luggage space, pickup gate,
-- flight delays, or cab details without joining a noisy campus group.
-- =====================================================================

create table public.ride_messages (
  id         bigint generated always as identity primary key,
  ride_id    uuid not null references public.rides (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index ride_messages_ride_idx on public.ride_messages (ride_id, created_at asc);

alter table public.ride_messages enable row level security;

create policy ride_messages_read on public.ride_messages for select to authenticated
  using (
    exists (
      select 1 from public.rides r
      where r.id = ride_id
        and r.is_demo = public.me_is_demo()
    )
    and (public.is_member(ride_id) or public.is_admin())
  );

revoke all on public.ride_messages from anon, authenticated;
grant select on public.ride_messages to authenticated;

create function public.get_ride_messages(p_ride uuid)
returns table (
  id bigint,
  ride_id uuid,
  user_id uuid,
  sender_name text,
  body text,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_ride rides;
begin
  select * into v_ride from rides r where r.id = p_ride;
  if not found or v_ride.is_demo <> me_is_demo() then
    raise exception 'Ride not found';
  end if;
  if not (is_member(p_ride) or is_admin()) then
    raise exception 'Join the ride to read the group chat';
  end if;

  return query
    select m.id, m.ride_id, m.user_id, coalesce(p.full_name, 'Student'), m.body, m.created_at
    from ride_messages m
    join profiles p on p.id = m.user_id
    where m.ride_id = p_ride
    order by m.created_at asc, m.id asc
    limit 200;
end $$;

create function public.send_ride_message(p_ride uuid, p_body text)
returns table (
  id bigint,
  ride_id uuid,
  user_id uuid,
  sender_name text,
  body text,
  created_at timestamptz
)
language plpgsql security definer set search_path = public as $$
declare
  v_me    profiles := _require_active_user();
  v_ride  rides;
  v_clean text := btrim(coalesce(p_body, ''));
  v_msg   ride_messages;
  m       record;
begin
  select * into v_ride from rides r where r.id = p_ride;
  if not found or v_ride.is_demo <> v_me.is_demo then
    raise exception 'Ride not found';
  end if;
  if not is_member(p_ride) then
    raise exception 'Join the ride to send messages';
  end if;
  if v_ride.status = 'CANCELLED' then
    raise exception 'Cannot message in a cancelled ride';
  end if;
  if v_ride.status = 'COMPLETED' and v_ride.depart_at < now() - interval '24 hours' then
    raise exception 'Chat closed 24 hours after departure';
  end if;
  if char_length(v_clean) not between 1 and 500 then
    raise exception 'Message must be 1 to 500 characters';
  end if;

  -- Simple anti-spam rate limit: at most 20 messages per minute per user.
  if (select count(*) from ride_messages rm2
      where rm2.user_id = v_me.id and rm2.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down a bit — too many messages in a minute';
  end if;

  insert into ride_messages (ride_id, user_id, body)
  values (p_ride, v_me.id, v_clean)
  returning * into v_msg;

  -- Notify co-riders, throttled to at most 1 chat alert per 10 min per ride
  -- so active luggage/pickup discussions never spam the Alerts tab.
  for m in
    select rm.user_id
    from ride_members rm
    where rm.ride_id = p_ride
      and rm.user_id <> v_me.id
      and not exists (
        select 1 from notifications n
        where n.user_id = rm.user_id
          and n.ride_id = p_ride
          and n.kind = 'CHAT_MESSAGE'
          and n.created_at > now() - interval '10 minutes'
      )
  loop
    perform _notify(
      m.user_id,
      p_ride,
      'CHAT_MESSAGE',
      'New message in ' || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place),
      v_me.full_name || ': ' || left(v_clean, 120)
    );
  end loop;

  return query
    select v_msg.id, v_msg.ride_id, v_msg.user_id, coalesce(v_me.full_name, 'Student'),
           v_msg.body, v_msg.created_at;
end $$;

-- Update demo seed to include a realistic luggage chat on Asha's upcoming ride.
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

  -- R1: Asha is in it but has NOT confirmed yet (shows confirm flow + ride chat).
  r1 := _demo_ride(rohan, 'campus', 'hyd-airport', b + interval '2 hours 45 minutes', 4, 900,
                   'Indigo 6E-512. Meeting at main gate.', array[priya, asha]);
  update ride_members set confirmed_at = null where ride_id = r1 and user_id = asha;
  update rides set confirm_requested_at = now() where id = r1;
  perform _notify(asha, r1, 'CONFIRM_REQUEST', 'Are you still coming?',
    'Your ride Campus → Airport leaves at ' || _ist(b + interval '2 hours 45 minutes')
    || '. Confirm now, or your seat is released 2 hours before departure.');

  insert into ride_messages (ride_id, user_id, body, created_at) values
    (r1, rohan, 'Hey! Checking luggage before I book — I have 1 cabin trolley + backpack. What about you guys?', now() - interval '35 minutes'),
    (r1, priya, 'I have 1 medium suitcase and a laptop bag. A sedan boot should easily fit all of us!', now() - interval '22 minutes');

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
  perform _demo_ride(asha, 'hyd-airport', 'campus', b + interval '2 days 1 hour', 3, 950,
                     'Landing from Delhi, can wait 20 min.', null, null, true);
  perform _demo_ride(rohan, 'campus', 'nampally', b + interval '1 day 2 hours', 2, 600,
                     null, array[arjun]);
  perform _demo_ride(meera, 'campus', 'hyd-airport', b + interval '1 day 30 minutes', 4, 900,
                     'Early flight, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'kacheguda', 'campus', b + interval '3 days', 4, 750,
                     null, array[priya]);
  r8 := _demo_ride(kabir, 'campus', 'hyd-airport', b - interval '5 hours', 3, 900,
                   null, array[asha, arjun], 'COMPLETED');
  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at the gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to the UniLoop demo 👋',
    'You are Asha. Try HER Mode on Search, or open your Airport ride to test the co-rider Group Chat!');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

revoke execute on function
  public.get_ride_messages(uuid),
  public.send_ride_message(uuid, text),
  public.reseed_demo_data()
from public, anon, authenticated;

grant execute on function
  public.get_ride_messages(uuid),
  public.send_ride_message(uuid, text)
to authenticated;

grant execute on function public.reseed_demo_data() to service_role;
