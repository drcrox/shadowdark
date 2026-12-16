-- Western Reaches — carry phone + availability on an access request.
-- Safe to run more than once. Nothing here touches login or passwords.

-- 1. columns -----------------------------------------------------------------
alter table public.wm_requests add column if not exists phone text;
alter table public.wm_requests add column if not exists avail jsonb not null default '{}'::jsonb;

-- 2. a 6-argument overload. The old 4-argument function is left in place so a
--    browser running cached JS keeps working; PostgREST picks by body keys.
create or replace function public.wm_request_access(
  p_email text, p_name text, p_gauntlet boolean, p_chars jsonb,
  p_phone text, p_avail jsonb)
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

  if p_gauntlet then
    if p_chars is null or jsonb_typeof(p_chars) <> 'array'
       or jsonb_array_length(p_chars) <> 4 or pg_column_size(p_chars) > 20000 then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    ch := p_chars;
  end if;

  -- Availability arrives from an anonymous caller and ends up in the shared
  -- blob, so it is rebuilt key by key rather than trusted: only "day,block"
  -- with day 0-6 and block 0-7, only true, at most the 56 real slots.
  if p_avail is not null and jsonb_typeof(p_avail) = 'object' then
    select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into av
    from (
      select key as k from jsonb_each(p_avail)
      where key ~ '^[0-6],[0-7]$' and value = 'true'::jsonb
      limit 56
    ) t;
  end if;

  if (select count(*) from public.wm_requests where status = 'pending') >= 100 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;

  insert into public.wm_requests (email, name, gauntlet, chars, phone, avail)
  values (e, n, coalesce(p_gauntlet,false), ch, ph, av)
  on conflict (lower(email)) where status = 'pending'
  do update set name = excluded.name, gauntlet = excluded.gauntlet,
                chars = excluded.chars, phone = excluded.phone,
                avail = excluded.avail, created_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- 3. the GM's pending list shows the new fields -------------------------------
create or replace function public.wm_requests_list(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; e text;
begin
  select email into e from public.wm_session where token = p_token;
  select * into s from public.wm_state where id = 1;
  if e is null or e <> s.gm_email then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'email', r.email, 'name', r.name, 'gauntlet', r.gauntlet,
      'chars', r.chars, 'phone', r.phone, 'avail', r.avail,
      'created_at', r.created_at) order by r.created_at)
    from public.wm_requests r where r.status = 'pending'), '[]'::jsonb));
end $$;

-- 4. approval writes them onto the account ------------------------------------
--    phone -> users[].phone (showPhone stays false: the GM sees it, nobody else)
--    avail -> rec[email],   the same key the calendar and profile already use
create or replace function public.wm_request_resolve(p_token uuid, p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; e text; r public.wm_requests; d jsonb; newchars jsonb; u jsonb;
begin
  select email into e from public.wm_session where token = p_token;
  select * into s from public.wm_state where id = 1 for update;
  if e is null or e <> s.gm_email then return jsonb_build_object('ok', false); end if;
  select * into r from public.wm_requests where id = p_id and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if not p_approve then
    update public.wm_requests set status = 'declined', resolved_at = now() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  d := s.data;

  if not (coalesce(d->'allowed','[]'::jsonb) ? r.email) then
    d := jsonb_set(d, '{allowed}', coalesce(d->'allowed','[]'::jsonb) || to_jsonb(r.email), true);
  end if;

  u := jsonb_build_object('email', r.email, 'name', r.name);
  if r.phone is not null then
    u := u || jsonb_build_object('phone', r.phone, 'showPhone', false);
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(d->'users','[]'::jsonb)) x
                 where x->>'email' = r.email) then
    d := jsonb_set(d, '{users}', coalesce(d->'users','[]'::jsonb) || jsonb_build_array(u), true);
  elsif r.phone is not null then
    d := jsonb_set(d, '{users}', (
      select jsonb_agg(case when x->>'email' = r.email
             then x || jsonb_build_object('phone', r.phone,
                        'showPhone', coalesce(x->'showPhone', 'false'::jsonb))
             else x end)
      from jsonb_array_elements(coalesce(d->'users','[]'::jsonb)) x), true);
  end if;

  -- availability, only if they have none yet, so re-approving never wipes it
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

  if r.gauntlet then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', substr(md5(random()::text || o::text || clock_timestamp()::text), 1, 7),
      'owner', r.email,
      'name', left(coalesce(nullif(trim(c->>'name'),''), 'Nameless'), 40),
      'ancestry', case when (c->>'ancestry') in ('Dwarf','Elf','Goblin','Halfling','Half-Orc','Human') then c->>'ancestry' else 'Human' end,
      'class', 'None', 'level', 0, 'xp', 0,
      'alignment', case when (c->>'alignment') in ('Lawful','Neutral','Chaotic') then c->>'alignment' else 'Neutral' end,
      'background', left(coalesce(c->>'background',''), 40),
      'base', (select jsonb_object_agg(k, case when (c#>>array['base',k]) ~ '^[0-9]{1,2}$' then greatest(3, least(18, (c#>>array['base',k])::int)) else 10 end)
               from unnest(array['STR','DEX','CON','INT','WIS','CHA']) k),
      'stats', (select jsonb_object_agg(k, case when (c#>>array['base',k]) ~ '^[0-9]{1,2}$' then greatest(3, least(18, (c#>>array['base',k])::int)) else 10 end)
               from unnest(array['STR','DEX','CON','INT','WIS','CHA']) k),
      'hp', case when (c->>'hp') ~ '^[0-9]{1,2}$' then greatest(1, least(20, (c->>'hp')::int)) else 1 end,
      'ac', case when (c->>'ac') ~ '^[0-9]{1,2}$' then greatest(5, least(20, (c->>'ac')::int)) else 10 end,
      'hpRolls', '[]'::jsonb, 'talents', '[]'::jsonb, 'choices', '{}'::jsonb, 'spells', '[]'::jsonb,
      'gear', (select coalesce(jsonb_agg(jsonb_build_object('name', t2.x, 'slots', 1)), '[]'::jsonb)
               from (select x from jsonb_array_elements_text(case when jsonb_typeof(c->'gear') = 'array' then c->'gear' else '[]'::jsonb end) as t(x)
                     where x in ('Torch','Dagger','Pole','Shortbow and 5 arrows','Rope, 60''','Oil, flask','Crowbar','Iron spikes (10)','Flint and steel','Grappling hook','Club','Caltrops (one bag)') limit 4) t2),
      'armor', 'None', 'shield', false, 'mithral', false, 'notes', '',
      'at', (extract(epoch from now()) * 1000)::bigint + o) ), '[]'::jsonb)
    into newchars
    from jsonb_array_elements(r.chars) with ordinality as t(c, o);
    d := jsonb_set(d, '{chars}', coalesce(d->'chars','[]'::jsonb) || newchars, true);
  end if;

  update public.wm_state set data = d, version = version + 1, updated_at = now() where id = 1;
  update public.wm_requests set status = 'approved', resolved_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- 5. grants for the new overload ----------------------------------------------
revoke all on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb) from public;
grant execute on function public.wm_request_access(text,text,boolean,jsonb,text,jsonb) to anon;
