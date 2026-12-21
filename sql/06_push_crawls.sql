-- Western Reaches: web push, stage 2. Tells the GM when a crawl changes state.
-- Needs 05_push.sql first. Safe to run more than once.
--
-- Crawls live in wm_state.data -> 'ev2', keyed "YYYY-MM-DD,block" with
-- {seats:[emails], max, rumor}. Block n starts at 09:30 + 90 min * n.
-- wm_push_crawl_diff compares the old and new copy and returns one line per
-- crawl that changed state; the trigger sends those to the GM.
--
--   cancelled  the crawl was removed
--   full       seats reached the party size
--   on         seats reached 2 (the minimum to run)
--   short      seats fell back under 2
-- Past crawls are ignored, so tidying old entries never pushes anything.

create or replace function public.wm_push_crawl_diff(p_old jsonb, p_new jsonb)
returns table(title text, body text) language plpgsql stable set search_path = public, extensions as $$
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
    perform public.wm_push_send(array[lower(g)], r.title, r.body, '/shadowdark/home.html');
  end loop;
  return new;
exception when others then
  return new;   -- a failed push must never block a save
end $$;

drop trigger if exists wm_push_state on public.wm_state;
create trigger wm_push_state after update of data on public.wm_state
  for each row when (old.data->'ev2' is distinct from new.data->'ev2')
  execute function public.wm_push_on_state();

revoke all on function public.wm_push_crawl_diff(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.wm_push_on_state() from public, anon, authenticated;
