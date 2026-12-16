-- Western Reaches — signup no longer rolls characters, so stop demanding them.
--
-- The request form used to roll four level-0 crawlers when someone said they
-- were new, and wm_request_access enforced "gauntlet implies exactly 4
-- characters". The rolling was removed from the form, so the client now sends
-- an empty list with gauntlet true and every new player's request was rejected
-- as 'invalid'. The gauntlet flag stays: it tells the GM this person is new.
--
-- Safe to run more than once.

create or replace function public.wm_request_access(
  p_email text, p_name text, p_gauntlet boolean, p_chars jsonb,
  p_phone text, p_avail jsonb, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  e  text := lower(trim(coalesce(p_email,'')));
  n  text := left(trim(coalesce(p_name,'')), 40);
  ph text := nullif(btrim(left(regexp_replace(coalesce(p_phone,''), '[^0-9+().\- ]', '', 'g'), 30)), '');
  av jsonb := '{}'::jsonb;
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 120 or length(n) < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if not public.wm_pw_ok(p_password) then
    return jsonb_build_object('ok', false, 'error', 'weak');
  end if;
  if exists (select 1 from public.wm_auth a where a.email = e) then
    return jsonb_build_object('ok', false, 'error', 'exists');
  end if;

  if p_avail is not null and jsonb_typeof(p_avail) = 'object' then
    select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into av
    from (select key as k from jsonb_each(p_avail)
          where key ~ '^[0-6],[0-7]$' and value = 'true'::jsonb limit 56) t;
  end if;

  if (select count(*) from public.wm_requests where status = 'pending') >= 100 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;

  -- p_chars is accepted for signature compatibility and deliberately ignored.
  insert into public.wm_requests (email, name, gauntlet, chars, phone, avail, pass_hash)
  values (e, n, coalesce(p_gauntlet,false), '[]'::jsonb, ph, av,
          crypt(p_password, gen_salt('bf', 10)))
  on conflict (lower(email)) where status = 'pending'
  do update set name = excluded.name, gauntlet = excluded.gauntlet,
                chars = excluded.chars, phone = excluded.phone,
                avail = excluded.avail, pass_hash = excluded.pass_hash,
                created_at = now();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text) from public;
grant execute on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text) to anon;
