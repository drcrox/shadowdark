-- Western Reaches: web push, stage 4. Players get crawl alerts too.
-- Needs 05, 06 and 07 first. Safe to run more than once.
--
-- A crawl's alerts (on / full / short / cancelled) and its reminders now go to
-- the GM and to everyone seated on that crawl, not just the GM. For a cancelled
-- crawl that means the players who were on it. People with no push subscription
-- are simply skipped by the sender.

drop function if exists public.wm_push_crawl_diff(jsonb, jsonb);
create or replace function public.wm_push_crawl_diff(p_old jsonb, p_new jsonb)
returns table(title text, body text, seats jsonb) language plpgsql stable set search_path = public, extensions as $$
declare
  k text; o jsonb; n jsonb; os int; ns int; mx int; kind text;
  today text := to_char((now() at time zone 'America/Denver')::date, 'YYYY-MM-DD');
  d date; b int; rtitle text; lbl text;
begin
  for k in
    select x from (select jsonb_object_keys(coalesce(p_old->'ev2', '{}'::jsonb)) x
                   union select jsonb_object_keys(coalesce(p_new->'ev2', '{}'::jsonb))) u
    where split_part(x, ',', 1) >= today
  loop
    o := p_old->'ev2'->k;  n := p_new->'ev2'->k;
    if o is null then continue; end if;                       -- newly posted: stay quiet
    if jsonb_typeof(o) <> 'object' then continue; end if;
    os := coalesce(jsonb_array_length(o->'seats'), 0);
    kind := null;
    if n is null or jsonb_typeof(n) <> 'object' then
      kind := 'cancelled'; ns := 0; mx := coalesce((o->>'max')::int, 6);
    else
      ns := coalesce(jsonb_array_length(n->'seats'), 0);
      mx := coalesce((n->>'max')::int, 6);
      if ns >= mx and os < mx and ns >= 2 then kind := 'full';
      elsif ns >= 2 and os < 2 then kind := 'on';
      elsif ns < 2 and os >= 2 then kind := 'short';
      end if;
    end if;
    continue when kind is null;

    d := split_part(k, ',', 1)::date;
    b := coalesce(nullif(split_part(k, ',', 2), '')::int, 0);
    select r->>'title' into rtitle
      from jsonb_array_elements(coalesce(p_new->'rumors', p_old->'rumors', '[]'::jsonb)) r
     where r->>'id' = coalesce(n->>'rumor', o->>'rumor') limit 1;
    lbl := to_char(d, 'FMDy Mon FMDD') || ' at '
        || to_char(time '09:30' + (b * 90) * interval '1 minute', 'FMHH12:MI AM');
    title := case kind when 'cancelled' then 'Crawl cancelled'
                       when 'full'      then 'Crawl is full'
                       when 'on'        then 'Crawl is on'
                       else                  'Crawl is short of players' end;
    body := left(coalesce(rtitle, 'Crawl'), 40) || ', ' || lbl
         || case kind when 'cancelled' then ''
                      when 'short' then ' (' || ns || ' of 2 needed)'
                      else ' (' || ns || '/' || mx || ')' end;
    seats := coalesce(o->'seats', '[]'::jsonb) || coalesce(n->'seats', '[]'::jsonb);   -- everyone who was or is on it
    return next;
  end loop;
end $$;


create or replace function public.wm_push_on_state()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare g text; r record;
begin
  g := new.gm_email;
  if g is null then return new; end if;
  for r in select * from public.wm_push_crawl_diff(old.data, new.data) loop
    perform public.wm_push_send(
      array(select distinct lower(x) from (select g as x union all select jsonb_array_elements_text(r.seats)) q where x is not null),
      r.title, r.body, '/shadowdark/home.html');
  end loop;
  return new;
exception when others then
  return new;   -- a failed push must never block a save
end $$;
revoke all on function public.wm_push_crawl_diff(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.wm_push_on_state() from public, anon, authenticated;

create or replace function public.wm_push_reminders(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; r record; sent int := 0;
begin
  select * into s from public.wm_state where id = 1;
  if s.gm_email is null then return 0; end if;
  for r in select * from public.wm_push_reminder_list(s.data, p_now) loop
    insert into public.wm_push_sent (crawl_key, kind) values (r.crawl_key, r.kind)
      on conflict do nothing;
    if found then
      perform public.wm_push_send(
        array(select distinct lower(x) from (select s.gm_email as x union all select jsonb_array_elements_text(r.seats)) q where x is not null),
        r.title, r.body, '/shadowdark/home.html');
      sent := sent + 1;
    end if;
  end loop;
  delete from public.wm_push_sent
   where split_part(crawl_key, ',', 1) < to_char((p_now at time zone 'America/Denver')::date - 7, 'YYYY-MM-DD');
  return sent;
end $$;

revoke all on function public.wm_push_reminders(timestamptz) from public, anon, authenticated;
