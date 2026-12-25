-- =====================================================================
-- Optional Account UPI Credentials (QR Code, UPI ID, UPI Number)
-- ---------------------------------------------------------------------
-- Stored privately in public.contacts (strictly protected by RLS).
-- Exposed ONLY to:
--   1. The user themselves via get_my_profile()
--   2. Members of a ride where this user is the ride owner, via
--      get_ride_private_details(p_ride).
-- All 3 fields are optional so students can complete onboarding without
-- adding any payment details.
-- =====================================================================

alter table public.contacts
  add column if not exists upi_id text
    check (upi_id is null or upi_id ~ '^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$'),
  add column if not exists upi_number text
    check (upi_number is null or upi_number ~ '^[6-9][0-9]{9}$'),
  add column if not exists upi_qr_data text
    check (
      upi_qr_data is null
      or (
        char_length(upi_qr_data) <= 280000
        and upi_qr_data ~ '^data:image/(png|jpeg|webp);base64,'
      )
    );

-- Extend save_profile with optional UPI fields while keeping 3-arg calls backward compatible.
drop function if exists public.save_profile(text, text, text);
create function public.save_profile(
  p_full_name text,
  p_phone text,
  p_gender text default null,
  p_upi_id text default null,
  p_upi_number text default null,
  p_upi_qr_data text default null,
  p_update_upi boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_current_gender text;
  v_upi_id         text := nullif(lower(btrim(coalesce(p_upi_id, ''))), '');
  v_upi_number     text := nullif(btrim(coalesce(p_upi_number, '')), '');
  v_upi_qr         text := nullif(btrim(coalesce(p_upi_qr_data, '')), '');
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

  if p_update_upi then
    if v_upi_id is not null and v_upi_id !~ '^[a-z0-9._-]{2,64}@[a-z]{2,32}$' then
      raise exception 'Enter a valid UPI ID (e.g. name@okaxis or 9876543210@ybl)';
    end if;
    if v_upi_number is not null and v_upi_number !~ '^[6-9][0-9]{9}$' then
      raise exception 'UPI number must be a valid 10-digit Indian mobile number';
    end if;
    if v_upi_qr is not null and (
      char_length(v_upi_qr) > 280000
      or v_upi_qr !~ '^data:image/(png|jpeg|webp);base64,'
    ) then
      raise exception 'UPI QR image must be a PNG, JPEG, or WebP under 200 KB';
    end if;
  end if;

  select gender into v_current_gender from profiles where id = auth.uid();

  if p_gender is not null and v_current_gender is not null and p_gender <> v_current_gender then
    if p_gender <> 'female' and exists (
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
    raise exception 'Gender is locked after onboarding. Contact an admin if it needs correction.';
  end if;

  update profiles
  set full_name = btrim(p_full_name),
      gender    = coalesce(v_current_gender, p_gender)
  where id = auth.uid();

  if p_update_upi then
    update contacts
    set phone       = p_phone,
        upi_id      = v_upi_id,
        upi_number  = v_upi_number,
        upi_qr_data = v_upi_qr
    where user_id = auth.uid();
  else
    update contacts set phone = p_phone where user_id = auth.uid();
  end if;
end $$;

-- Include saved optional UPI fields in get_my_profile().
drop function if exists public.get_my_profile();
create function public.get_my_profile()
returns table (
  id uuid,
  full_name text,
  email text,
  phone text,
  role text,
  gender text,
  is_demo boolean,
  is_blocked boolean,
  no_show_count int,
  completed_rides int,
  upi_id text,
  upi_number text,
  upi_qr_data text
)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, c.email, c.phone, p.role, p.gender,
         p.is_demo, p.is_blocked, p.no_show_count,
         public.user_completed_rides(p.id),
         c.upi_id, c.upi_number, c.upi_qr_data
  from profiles p join contacts c on c.user_id = p.id
  where p.id = auth.uid()
$$;

-- Return cab details + ride owner's UPI ID (per-ride override or account default),
-- UPI number, and UPI QR image strictly to ride members & admins.
drop function if exists public.get_ride_private_details(uuid);
create function public.get_ride_private_details(p_ride uuid)
returns table (
  cab_plate text,
  cab_model text,
  payer_upi text,
  payer_upi_number text,
  payer_upi_qr text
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
    raise exception 'Join the ride to view cab details and UPI credentials';
  end if;

  return query
    select d.cab_plate,
           d.cab_model,
           coalesce(d.payer_upi, c.upi_id),
           c.upi_number,
           c.upi_qr_data
    from rides r
    join contacts c on c.user_id = r.creator_id
    left join ride_private_details d on d.ride_id = r.id
    where r.id = p_ride;
end $$;

revoke execute on function
  public.save_profile(text, text, text, text, text, text, boolean),
  public.get_my_profile(),
  public.get_ride_private_details(uuid)
from public, anon, authenticated;

grant execute on function
  public.save_profile(text, text, text, text, text, text, boolean),
  public.get_my_profile(),
  public.get_ride_private_details(uuid)
to authenticated;
