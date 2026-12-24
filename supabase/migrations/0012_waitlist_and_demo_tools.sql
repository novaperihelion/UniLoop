-- =====================================================================
-- Waitlist for FULL rides + Demo-only Admin simulation & reset RPCs
-- ---------------------------------------------------------------------
-- 1. ride_waitlist: students can opt in to be alerted the moment a FULL
--    ride re-opens (when someone leaves OR the T-2h job releases a seat).
-- 2. _remove_member() automatically notifies waitlisted users when a FULL
--    ride re-opens; join_ride() clears the user from the waitlist.
-- 3. Demo-only admin helpers (strictly is_admin() AND me_is_demo()) so
--    judges can trigger T-3h/T-2h seat release live and reset demo data.
-- =====================================================================

create table public.ride_waitlist (
  ride_id    uuid not null references public.rides (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (ride_id, user_id)
);

create index ride_waitlist_user_idx on public.ride_waitlist (user_id);

alter table public.ride_waitlist enable row level security;

create policy waitlist_read on public.ride_waitlist for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.ride_waitlist from anon, authenticated;
grant select on public.ride_waitlist to authenticated;

create function public.is_waitlisted(p_ride uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ride_waitlist where ride_id = p_ride and user_id = auth.uid())
$$;

create function public.ride_waitlist_count(p_ride uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from ride_waitlist where ride_id = p_ride
$$;

create function public.join_waitlist(p_ride uuid) returns void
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
  if v_ride.depart_at <= now() then
    raise exception 'This ride has already left';
  end if;
  if v_ride.status <> 'FULL' then
    raise exception 'This ride already has open seats — join directly!';
  end if;

  insert into ride_waitlist (ride_id, user_id)
  values (p_ride, v_me.id)
  on conflict do nothing;
end $$;

create function public.leave_waitlist(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Please log in first';
  end if;
  delete from ride_waitlist where ride_id = p_ride and user_id = auth.uid();
end $$;

-- Update _remove_member so re-opening a FULL ride automatically notifies waitlisted students.
create or replace function public._remove_member(p_ride uuid, p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ride     rides;
  v_next     uuid;
  v_name     text;
  v_reopened boolean;
begin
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
    update rides set member_count = 0, status = 'CANCELLED', updated_at = now()
    where id = p_ride;
    delete from ride_waitlist where ride_id = p_ride;
    return;
  end if;

  if v_ride.creator_id = p_user then
    select user_id into v_next from ride_members
    where ride_id = p_ride order by joined_at, user_id limit 1;
  end if;

  v_reopened := (v_ride.status = 'FULL' and v_ride.depart_at > now());

  update rides set
    member_count = member_count - 1,
    creator_id   = coalesce(v_next, creator_id),
    status       = case when v_reopened then 'OPEN'::ride_status else status end,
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

  -- Alert anyone on the waitlist the instant a FULL ride has an open seat again.
  if v_reopened then
    insert into notifications (user_id, ride_id, kind, title, body)
    select w.user_id, p_ride, 'WAITLIST_OPEN', 'A seat just opened up!',
           _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
           || ' at ' || _ist(v_ride.depart_at) || ' has an open seat now. Join quickly before it fills!'
    from ride_waitlist w
    where w.ride_id = p_ride and w.user_id <> p_user;
  end if;
end $$;

-- Update join_ride to clear the joining user from ride_waitlist if they were waiting.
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

-- Recreate feed views to include waitlist status & count.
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
       public.is_member(r.id) as i_am_member,
       public.is_waitlisted(r.id) as i_am_waitlisted,
       public.ride_waitlist_count(r.id) as waitlist_count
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

-- Demo-only Admin tools (strictly locked to is_admin() AND me_is_demo()).
create function public.admin_run_demo_jobs(p_simulate_release boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_target uuid;
begin
  perform _require_admin();
  if not me_is_demo() then
    raise exception 'Demo simulation is only available in Demo Admin mode';
  end if;

  if coalesce(p_simulate_release, false) then
    -- Pick the soonest demo ride that still has an unconfirmed member and advance it
    -- into the T-2h release window so judges can watch automatic seat release live.
    select r.id into v_target
    from rides r
    where r.is_demo
      and r.status in ('OPEN', 'FULL')
      and r.released_at is null
      and exists (
        select 1 from ride_members m
        where m.ride_id = r.id and (m.confirmed_at is null or m.accepted_version <> r.time_version)
      )
    order by r.depart_at asc
    limit 1;

    if v_target is not null then
      update rides
      set depart_at            = now() + interval '115 minutes',
          confirm_requested_at = now() - interval '25 minutes'
      where id = v_target;
    end if;
  end if;

  return public.run_ride_jobs();
end $$;

create function public.admin_reset_demo_world() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require_admin();
  if not me_is_demo() then
    raise exception 'Reset is only available in Demo Admin mode';
  end if;
  perform public.reseed_demo_data();
end $$;

grant select on public.ride_feed, public.my_ride_feed to authenticated;

revoke execute on function
  public.is_waitlisted(uuid), public.ride_waitlist_count(uuid),
  public.join_waitlist(uuid), public.leave_waitlist(uuid),
  public.admin_run_demo_jobs(boolean), public.admin_reset_demo_world()
from public, anon, authenticated;

grant execute on function
  public.is_waitlisted(uuid), public.ride_waitlist_count(uuid),
  public.join_waitlist(uuid), public.leave_waitlist(uuid),
  public.admin_run_demo_jobs(boolean), public.admin_reset_demo_world()
to authenticated;
