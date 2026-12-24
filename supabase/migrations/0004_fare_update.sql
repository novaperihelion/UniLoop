-- =====================================================================
-- Allow ride owners to update the estimated cab fare after creating a
-- ride (e.g. after checking live Uber/Rapido pricing or booking a cab).
-- Everyone in the ride sees the updated per-person split and gets an alert.
-- =====================================================================

create function public.update_ride_fare(p_ride uuid, p_fare int) returns public.rides
language plpgsql security definer set search_path = public as $$
declare
  v_me   profiles := _require_active_user();
  v_ride rides;
begin
  select * into v_ride from rides where id = p_ride for update;
  if not found or v_ride.creator_id <> v_me.id then
    raise exception 'Only the ride owner can update the fare';
  end if;
  if v_ride.status not in ('OPEN', 'FULL') then
    raise exception 'This ride is no longer active';
  end if;
  if p_fare is null or p_fare not between 50 and 10000 then
    raise exception 'Fare must be between ₹50 and ₹10,000';
  end if;
  if p_fare = v_ride.est_fare then
    raise exception 'That is already the current fare';
  end if;

  update rides set
    est_fare   = p_fare,
    updated_at = now()
  where id = p_ride
  returning * into v_ride;

  perform _notify_ride(
    p_ride,
    v_me.id,
    'FARE_UPDATED',
    'Estimated fare updated',
    v_me.full_name || ' updated the cab fare for '
      || _place_name(v_ride.from_place) || ' → ' || _place_name(v_ride.to_place)
      || ' to ₹' || p_fare || ' (~₹' || ceil(p_fare::numeric / greatest(v_ride.member_count, 1))
      || ' each).'
  );

  return v_ride;
end $$;

revoke execute on function public.update_ride_fare(uuid, int) from public, anon;
grant execute on function public.update_ride_fare(uuid, int) to authenticated;
