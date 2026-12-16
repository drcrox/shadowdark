-- Western Reaches — per-user passwords. Identity stays the email address;
-- only the password check changes. Safe to run more than once.
--
-- Credentials live in their own table, never in wm_state.data: that blob is
-- handed whole to every signed-in browser, so a hash stored there would be a
-- hash every player could read.

create extension if not exists pgcrypto;

-- 1. credentials ---------------------------------------------------------------
create table if not exists public.wm_auth (
  email        text primary key,
  pass_hash    text not null,
  must_change  boolean not null default false,
  fail_count   integer not null default 0,
  locked_until timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.wm_auth enable row level security;
revoke all on public.wm_auth from anon, authenticated;

-- 2. the password rule, enforced here. The form is a courtesy; this is the rule.
create or replace function public.wm_pw_ok(p text)
returns boolean language sql immutable as $$
  select p is not null
     and length(p) >= 8
     and p ~ '[A-Za-z]'
     and p ~ '[0-9]'
     and p ~ '[^A-Za-z0-9]'
$$;

-- 3. the password is chosen at request time and rides on the request row -------
alter table public.wm_requests add column if not exists pass_hash text;

create or replace function public.wm_request_access(
  p_email text, p_name text, p_gauntlet boolean, p_chars jsonb,
  p_phone text, p_avail jsonb, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  e  text := lower(trim(coalesce(p_email,'')));
  n  text := left(trim(coalesce(p_name,'')), 40);
  ph text := nullif(btrim(left(regexp_replace(coalesce(p_phone,''), '[^0-9+().\- ]', '', 'g'), 30)), '');
  ch jsonb := '[]'::jsonb;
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

  if p_gauntlet then
    if p_chars is null or jsonb_typeof(p_chars) <> 'array'
       or jsonb_array_length(p_chars) <> 4 or pg_column_size(p_chars) > 20000 then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    ch := p_chars;
  end if;

  if p_avail is not null and jsonb_typeof(p_avail) = 'object' then
    select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into av
    from (select key as k from jsonb_each(p_avail)
          where key ~ '^[0-6],[0-7]$' and value = 'true'::jsonb limit 56) t;
  end if;

  if (select count(*) from public.wm_requests where status = 'pending') >= 100 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;

  insert into public.wm_requests (email, name, gauntlet, chars, phone, avail, pass_hash)
  values (e, n, coalesce(p_gauntlet,false), ch, ph, av,
          crypt(p_password, gen_salt('bf', 10)))
  on conflict (lower(email)) where status = 'pending'
  do update set name = excluded.name, gauntlet = excluded.gauntlet,
                chars = excluded.chars, phone = excluded.phone,
                avail = excluded.avail, pass_hash = excluded.pass_hash,
                created_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- 4. login verifies a per-user hash -------------------------------------------
--    Same contract as before: {ok, token, data, version, email}, plus
--    must_change so the client can force a reset after a GM-set password.
create or replace function public.wm_login(p_email text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e text := lower(trim(coalesce(p_email,''))); a public.wm_auth; s public.wm_state; t uuid;
begin
  select * into a from public.wm_auth where email = e;
  if not found then
    perform pg_sleep(0.3);                       -- same cost as a wrong password
    return jsonb_build_object('ok', false);
  end if;
  if a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;
  if crypt(coalesce(p_password,''), a.pass_hash) <> a.pass_hash then
    update public.wm_auth
       set fail_count = fail_count + 1,
           locked_until = case when fail_count + 1 >= 8 then now() + interval '15 minutes' end,
           updated_at = now()
     where email = e;
    perform pg_sleep(0.3);
    return jsonb_build_object('ok', false);
  end if;

  select * into s from public.wm_state where id = 1;
  if not (coalesce(s.data->'allowed','[]'::jsonb) ? e) and e <> s.gm_email then
    return jsonb_build_object('ok', false);
  end if;

  update public.wm_auth set fail_count = 0, locked_until = null, updated_at = now()
   where email = e;
  t := gen_random_uuid();
  insert into public.wm_session (token, email) values (t, e);
  return jsonb_build_object('ok', true, 'token', t, 'data', s.data,
                            'version', s.version, 'email', e,
                            'must_change', a.must_change);
end $$;

-- 5. changing your own password ------------------------------------------------
create or replace function public.wm_set_own_password(p_token uuid, p_old text, p_new text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e text; a public.wm_auth;
begin
  select email into e from public.wm_session where token = p_token;
  if e is null then return jsonb_build_object('ok', false); end if;
  select * into a from public.wm_auth where email = e;
  if not found then return jsonb_build_object('ok', false); end if;
  -- a GM-set temporary password is changed without knowing the old one
  if not a.must_change and crypt(coalesce(p_old,''), a.pass_hash) <> a.pass_hash then
    return jsonb_build_object('ok', false, 'error', 'wrong');
  end if;
  if not public.wm_pw_ok(p_new) then return jsonb_build_object('ok', false, 'error', 'weak'); end if;
  update public.wm_auth set pass_hash = crypt(p_new, gen_salt('bf',10)),
         must_change = false, fail_count = 0, locked_until = null, updated_at = now()
   where email = e;
  return jsonb_build_object('ok', true);
end $$;

-- 6. GM resets someone's password ----------------------------------------------
create or replace function public.wm_gm_reset_password(p_token uuid, p_email text, p_new text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; me text; tgt text := lower(trim(coalesce(p_email,'')));
begin
  select email into me from public.wm_session where token = p_token;
  select * into s from public.wm_state where id = 1;
  if me is null or me <> s.gm_email then return jsonb_build_object('ok', false); end if;
  if not public.wm_pw_ok(p_new) then return jsonb_build_object('ok', false, 'error', 'weak'); end if;
  update public.wm_auth
     set pass_hash = crypt(p_new, gen_salt('bf',10)), must_change = true,
         fail_count = 0, locked_until = null, updated_at = now()
   where email = tgt;
  if not found then return jsonb_build_object('ok', false, 'error', 'nouser'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 7. first run: the GM claims an account --------------------------------------
--    Deliberately NOT granted to anon. Run it once from the SQL editor with
--    your own password; it refuses once any credential exists.
create or replace function public.wm_bootstrap_gm(p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare g text;
begin
  if exists (select 1 from public.wm_auth) then
    return jsonb_build_object('ok', false, 'error', 'already set up');
  end if;
  if not public.wm_pw_ok(p_password) then
    return jsonb_build_object('ok', false, 'error', 'weak');
  end if;
  select gm_email into g from public.wm_state where id = 1;
  insert into public.wm_auth (email, pass_hash) values (g, crypt(p_password, gen_salt('bf',10)));
  return jsonb_build_object('ok', true, 'email', g);
end $$;

-- 8. approval moves the hash into the credentials table ------------------------
create or replace function public.wm_request_resolve(p_token uuid, p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; e text; r public.wm_requests; d jsonb; u jsonb;
begin
  select email into e from public.wm_session where token = p_token;
  select * into s from public.wm_state where id = 1 for update;
  if e is null or e <> s.gm_email then return jsonb_build_object('ok', false); end if;
  select * into r from public.wm_requests where id = p_id and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if not p_approve then
    update public.wm_requests set status='declined', resolved_at=now(), pass_hash=null where id=p_id;
    return jsonb_build_object('ok', true);
  end if;
  d := s.data;

  if not (coalesce(d->'allowed','[]'::jsonb) ? r.email) then
    d := jsonb_set(d, '{allowed}', coalesce(d->'allowed','[]'::jsonb) || to_jsonb(r.email), true);
  end if;

  u := jsonb_build_object('email', r.email, 'name', r.name);
  if r.phone is not null then u := u || jsonb_build_object('phone', r.phone, 'showPhone', false); end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(d->'users','[]'::jsonb)) x
                 where x->>'email' = r.email) then
    d := jsonb_set(d, '{users}', coalesce(d->'users','[]'::jsonb) || jsonb_build_array(u), true);
  elsif r.phone is not null then
    d := jsonb_set(d, '{users}', (select jsonb_agg(case when x->>'email' = r.email
           then x || jsonb_build_object('phone', r.phone,
                     'showPhone', coalesce(x->'showPhone','false'::jsonb)) else x end)
         from jsonb_array_elements(coalesce(d->'users','[]'::jsonb)) x), true);
  end if;

  if r.avail <> '{}'::jsonb then
    d := jsonb_set(d, '{rec}', coalesce(d->'rec','{}'::jsonb), true);
    if coalesce(d#>'{rec}'->r.email, '{}'::jsonb) = '{}'::jsonb then
      d := jsonb_set(d, array['rec', r.email], r.avail, true);
    end if;
  end if;

  d := jsonb_set(d, '{tomb}', coalesce(d->'tomb','{}'::jsonb), true);
  d := jsonb_set(d, '{tomb,users}', coalesce((select jsonb_agg(x)
       from jsonb_array_elements(coalesce(d#>'{tomb,users}','[]'::jsonb)) x
       where x#>>'{}' <> r.email), '[]'::jsonb), true);

  -- credentials: the hash moves out of the request row and is wiped from it
  if r.pass_hash is not null then
    insert into public.wm_auth (email, pass_hash) values (r.email, r.pass_hash)
    on conflict (email) do nothing;
  end if;

  update public.wm_state set data = d, version = version + 1, updated_at = now() where id = 1;
  update public.wm_requests set status='approved', resolved_at=now(), pass_hash=null where id=p_id;
  return jsonb_build_object('ok', true);
end $$;

-- 9. grants --------------------------------------------------------------------
revoke all on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text) from public;
revoke all on function public.wm_set_own_password(uuid,text,text) from public;
revoke all on function public.wm_gm_reset_password(uuid,text,text) from public;
revoke all on function public.wm_bootstrap_gm(text) from public, anon, authenticated;
grant execute on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb,text) to anon;
grant execute on function public.wm_set_own_password(uuid,text,text) to anon;
grant execute on function public.wm_gm_reset_password(uuid,text,text) to anon;
