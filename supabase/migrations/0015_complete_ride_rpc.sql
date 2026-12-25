-- =====================================================================
-- Manual Ride Completion RPC (Owner "Mark ride completed")
-- ---------------------------------------------------------------------
-- Allows the ride owner to mark an active (OPEN / FULL) ride COMPLETED
-- once the trip finishes (in addition to the automatic pg_cron completion
-- 1 hour after departure). Moves the ride to My Rides -> Past, increments
-- completed_rides reliability counts, preserves saved cab details, and
-- notifies co-riders so they can wrap up UPI settlement.
-- =====================================================================

create or replace function public.complete_ride(p_ride uuid)
returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
  m      record;
begin
  select * into v_ride from rides r where r.id = p_ride for update;
  if not found or v_ride.is_demo <> v_me.is_demo then
    raise exception 'Ride not found';
  end if;
  if v_ride.creator_id <> v_me.id then
    raise exception 'Only the ride owner can mark this ride completed';
  end if;
  if v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'Only active rides can be marked completed';
  end if;

  update rides
  set status = 'COMPLETED', updated_at = now()
  where id = p_ride
  returning * into v_ride;

  for m in
    select rm.user_id from ride_members rm
    where rm.ride_id = p_ride and rm.user_id <> v_me.id
  loop
    perform _notify(
      m.user_id,
      p_ride,
      'RIDE_COMPLETED',
      'Ride marked completed',
      _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
        || ' was marked completed by ' || coalesce(v_me.full_name, 'the ride owner')
        || '. View cab history & settle UPI in My rides → Past.'
    );
  end loop;

  return v_ride;
end $$;

revoke execute on function public.complete_ride(uuid) from public, anon, authenticated;
grant execute on function public.complete_ride(uuid) to authenticated;
