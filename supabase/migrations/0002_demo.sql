-- =====================================================================
-- Demo data for judges
-- ---------------------------------------------------------------------
-- Demo accounts are normal Supabase users whose app_metadata has
-- is_demo = true (only the service role can set that). RLS keeps them
-- inside the "demo world": they only see demo rides and demo people.
--
-- reseed_demo_data() wipes demo rides and rebuilds them relative to
-- the current time, so the demo always looks "live".
-- =====================================================================

create function public._demo_user(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select c.user_id from contacts c join profiles p on p.id = c.user_id
  where c.email = p_email and p.is_demo
$$;

-- Insert a demo ride directly (bypasses the normal checks on purpose,
-- e.g. so we can create a ride that already happened).
create function public._demo_ride(p_creator uuid, p_from text, p_to text, p_depart timestamptz,
                                  p_seats int, p_fare int, p_note text, p_members uuid[],
                                  p_status public.ride_status default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_all uuid[] := array[p_creator] || coalesce(p_members, '{}');
  v_count int := array_length(v_all, 1);
  i int;
begin
  insert into rides (creator_id, from_place, to_place, depart_at, seats_total, member_count, est_fare,
                     note, status, is_demo, created_at)
  values (p_creator, p_from, p_to, p_depart, p_seats, v_count, p_fare, p_note,
          coalesce(p_status, case when v_count >= p_seats then 'FULL'::ride_status else 'OPEN'::ride_status end),
          true, now() - interval '1 day')
  returning id into v_id;
  for i in 1 .. v_count loop
    insert into ride_members (ride_id, user_id, joined_at, accepted_version, confirmed_at)
    values (v_id, v_all[i], now() - interval '1 day' + (i * interval '10 minutes'), 1,
            case when p_depart <= now() + interval '3 hours' then now() - interval '5 minutes' end);
  end loop;
  return v_id;
end $$;

create function public.reseed_demo_data() returns void
language plpgsql security definer set search_path = public as $$
declare
  -- "now" rounded down to 5 minutes, so times look tidy.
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

  -- Reset names, phones, roles and flags (judges may have edited them).
  update profiles p set
    full_name = d.name, role = d.role, is_blocked = false, no_show_count = d.no_shows
  from (values
    ('asha@demo.example.com',  'Asha Verma (demo)',  'student', 0),
    ('rohan@demo.example.com', 'Rohan Iyer (demo)',  'student', 0),
    ('priya@demo.example.com', 'Priya Nair (demo)',  'student', 0),
    ('kabir@demo.example.com', 'Kabir Singh (demo)', 'student', 0),
    ('meera@demo.example.com', 'Meera Rao (demo)',   'student', 0),
    ('arjun@demo.example.com', 'Arjun Das (demo)',   'student', 1),
    ('admin@demo.example.com', 'Demo Admin',         'admin',   0)
  ) as d(email, name, role, no_shows)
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

  perform _demo_ride(kabir, 'campus', 'hyd-airport', b + interval '3 hours 20 minutes', 4, 850,
                     'Two big suitcases, will book an SUV.', array[meera]);
  perform _demo_ride(arjun, 'campus', 'hyd-airport', b + interval '3 hours 50 minutes', 3, 800,
                     null, null);
  perform _demo_ride(priya, 'campus', 'secunderabad', b + interval '1 day', 4, 700,
                     'Train 12760, Charminar Exp.', array[kabir]);
  -- R5: Asha's own ride, still alone (she can change time / cancel).
  perform _demo_ride(asha, 'hyd-airport', 'campus', b + interval '2 days 1 hour', 3, 950,
                     'Landing from Delhi, can wait 20 min.', null);
  perform _demo_ride(rohan, 'campus', 'nampally', b + interval '1 day 2 hours', 2, 600,
                     null, array[arjun]);
  perform _demo_ride(meera, 'campus', 'hyd-airport', b + interval '1 day 30 minutes', 4, 900,
                     'Early flight, leaving sharp.', array[arjun, rohan]);
  perform _demo_ride(kabir, 'kacheguda', 'campus', b + interval '3 days', 4, 750,
                     null, array[priya]);
  -- R8: a ride that already happened. Arjun did not show up.
  r8 := _demo_ride(kabir, 'campus', 'hyd-airport', b - interval '5 hours', 3, 900,
                   null, array[asha, arjun], 'COMPLETED');
  insert into reports (ride_id, reporter_id, reported_id, reason, details)
  values (r8, kabir, arjun, 'NO_SHOW', 'Waited 15 minutes at the gate, phone switched off.');

  perform _notify(asha, null, 'WELCOME', 'Welcome to the UniLoop demo 👋',
    'You are Asha. Everything here is sample data, so feel free to join, leave and create rides.');

  insert into app_settings (key, value) values ('demo_seeded_at', now()::text)
  on conflict (key) do update set value = excluded.value;
end $$;

-- Re-seed if the demo data is older than 3 hours. Safe to call often.
-- Real (non-demo) users calling it does nothing.
create function public.refresh_demo_if_stale() returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_last timestamptz;
begin
  if auth.uid() is not null and not me_is_demo() then
    return false;
  end if;
  perform pg_advisory_xact_lock(4243);
  select value::timestamptz into v_last from app_settings where key = 'demo_seeded_at';
  if v_last is not null and v_last > now() - interval '3 hours' then
    return false;
  end if;
  perform reseed_demo_data();
  return true;
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public._demo_user(text), public.reseed_demo_data(),
  public._demo_ride(uuid, text, text, timestamptz, int, int, text, uuid[], public.ride_status)
  from authenticated;
grant execute on function public.refresh_demo_if_stale() to authenticated;
