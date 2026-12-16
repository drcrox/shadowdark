-- Western Reaches — self-registration with a join code.
--
-- The code is a COLUMN on wm_state, not a key inside wm_state.data. That blob
-- is handed whole to every signed-in browser, so a code kept in it would be
-- readable by anyone who already has an account. As a column it never leaves
-- the server.
--
-- Checking it in JavaScript would be worse again: the page is public, so the
-- code would be readable by anyone, and the RPC could be called directly
-- without the page at all. It is verified here.
--
-- Safe to run more than once.

alter table public.wm_state add column if not exists join_code text;
update public.wm_state set join_code = 'ashmere' where id = 1 and join_code is null;

create or replace function public.wm_request_access(
  p_email text, p_name text, p_gauntlet boolean, p_chars jsonb,
  p_phone text, p_avail jsonb, p_password text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  e  text := lower(trim(coalesce(p_email,'')));
  n  text := left(trim(coalesce(p_name,'')), 40);
  ph text := nullif(btrim(left(regexp_replace(coalesce(p_phone,''), '[^0-9+().\- ]', '', 'g'), 30)), '');
  av jsonb := '{}'::jsonb;
  code text := lower(btrim(coalesce(p_code,'')));
  s  public.wm_state;
  d  jsonb;
  u  jsonb;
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

  select * into s from public.wm_state where id = 1 for update;

  -- wrong code is refused outright; an empty one falls through to the GM queue
  if code <> '' and code is distinct from lower(btrim(coalesce(s.join_code,''))) then
    perform pg_sleep(0.3);
    return jsonb_build_object('ok', false, 'error', 'badcode');
  end if;

  if code = '' then
    if (select count(*) from public.wm_requests where status = 'pending') >= 100 then
      return jsonb_build_object('ok', false, 'error', 'full');
    end if;
    insert into public.wm_requests (email, name, gauntlet, chars, phone, avail, pass_hash)
    values (e, n, coalesce(p_gauntlet,false), '[]'::jsonb, ph, av,
            crypt(p_password, gen_salt('bf', 10)))
    on conflict (lower(email)) where status = 'pending'
    do update set name = excluded.name, gauntlet = excluded.gauntlet,
                  chars = excluded.chars, phone = excluded.phone,
                  avail = excluded.avail, pass_hash = excluded.pass_hash,
                  created_at = now();
    return jsonb_build_object('ok', true, 'joined', false);
  end if;

  -- correct code: make the account now, the same shape approval would make
  d := s.data;
  if not (coalesce(d->'allowed','[]'::jsonb) ? e) then
    d := jsonb_set(d, '{allowed}', coalesce(d->'allowed','[]'::jsonb) || to_jsonb(e), true);
  end if;

  u := jsonb_build_object('email', e, 'name', n);
  if ph is not null then u := u || jsonb_build_object('phone', ph, 'showPhone', false); end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(d->'users','[]'::jsonb)) x
                 where x->>'email' = e) then
    d := jsonb_set(d, '{users}', coalesce(d->'users','[]'::jsonb) || jsonb_build_array(u), true);
  end if;

  if av <> '{}'::jsonb then
    d := jsonb_set(d, '{rec}', coalesce(d->'rec','{}'::jsonb), true);
    if coalesce(d#>'{rec}'->e, '{}'::jsonb) = '{}'::jsonb then
      d := jsonb_set(d, array['rec', e], av, true);
    end if;
  end if;

  d := jsonb_set(d, '{tomb}', coalesce(d->'tomb','{}'::jsonb), true);
  d := jsonb_set(d, '{tomb,users}', coalesce((select jsonb_agg(x)
       from jsonb_array_elements(coalesce(d#>'{tomb,users}','[]'::jsonb)) x
       where x#>>'{}' <> e), '[]'::jsonb), true);

  insert into public.wm_auth (email, pass_hash)
  values (e, crypt(p_password, gen_salt('bf',10)))
  on conflict (email) do nothing;

  update public.wm_state set data = d, version = version + 1, updated_at = now() where id = 1;
  -- any earlier pending request from this person is now moot
  update public.wm_requests set status = 'approved', resolved_at = now(), pass_hash = null
   where lower(email) = e and status = 'pending';
  return jsonb_build_object('ok', true, 'joined', true);
end $$;

revoke all on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text,text) from public;
grant execute on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text,text) to anon;
