-- =====================================================================
-- HER Mode hardening:
--   1. Dedicated HER_MISUSE report reason for women-only safety reports.
--   2. Lock gender after onboarding so users cannot flip male -> female
--      to bypass HER Mode (admins can correct mistakes via admin_set_gender).
-- =====================================================================

alter type public.report_reason add value if not exists 'HER_MISUSE';

create or replace function public.save_profile(p_full_name text, p_phone text, p_gender text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_current_gender text;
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
  update contacts set phone = p_phone where user_id = auth.uid();
end $$;

create or replace function public.admin_set_gender(p_user uuid, p_gender text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_target profiles;
  r record;
begin
  perform _require_admin();
  if p_gender not in ('female', 'male', 'other', 'prefer_not_to_say') then
    raise exception 'Invalid gender option';
  end if;
  select * into v_target from profiles where id = p_user;
  if not found or v_target.is_demo <> me_is_demo() then
    raise exception 'User not found';
  end if;

  update profiles set gender = p_gender where id = p_user;

  -- If an admin changes a user away from female, remove them from any active HER rides.
  if p_gender <> 'female' then
    for r in
      select m.ride_id from ride_members m join rides x on x.id = m.ride_id
      where m.user_id = p_user and x.women_only
        and x.status in ('OPEN', 'FULL') and x.depart_at > now()
    loop
      perform _remove_member(r.ride_id, p_user, 'LEFT');
    end loop;
  end if;
end $$;

revoke execute on function public.admin_set_gender(uuid, text) from public, anon;
grant execute on function public.admin_set_gender(uuid, text) to authenticated;
