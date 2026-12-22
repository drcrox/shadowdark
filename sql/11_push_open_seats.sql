-- Reminders and on/full alerts say how many seats are open. Run in the Supabase SQL editor after 10.
create or replace function public.wm_push_reminder_list(p_data jsonb, p_now timestamptz)
returns table(crawl_key text, kind text, title text, body text, seats jsonb)
language plpgsql stable set search_path = public, extensions as $$
declare
  k text; e jsonb; d date; b int; n int; mx int; start_ts timestamp; ln timestamp; lbl text; rtitle text; plc text;
begin
  ln := p_now at time zone 'America/Denver';
  for k, e in select * from jsonb_each(coalesce(p_data->'ev2', '{}'::jsonb)) loop
    continue when jsonb_typeof(e) <> 'object';
    n := coalesce(jsonb_array_length(e->'seats'), 0);
    continue when n < 2;
    begin
      d := split_part(k, ',', 1)::date;
      b := coalesce(nullif(split_part(k, ',', 2), '')::int, 0);
    exception when others then continue;
    end;
    start_ts := d::timestamp + (570 + 90 * b) * interval '1 minute';
    mx := coalesce((e->>'max')::int, 6);
    select r->>'title' into rtitle
      from jsonb_array_elements(coalesce(p_data->'rumors', '[]'::jsonb)) r
     where r->>'id' = e->>'rumor' limit 1;
    plc := case when e->>'online' = 'true' then 'Online' else nullif(e->>'place', '') end;
    lbl := left(coalesce(rtitle, e->>'title', 'Crawl'), 40) || ' at '
        || to_char(start_ts, 'FMHH12:MI AM') || ', ' || case when n >= mx then 'full' else (mx - n) || ' of ' || mx || ' seats open' end || coalesce(', ' || plc, '');
    if ln >= start_ts - interval '24 hours' and ln < start_ts - interval '2 hours' then
      crawl_key := k; kind := 'h24'; seats := e->'seats'; body := lbl;
      title := case when d > ln::date then 'Crawl tomorrow' else 'Crawl today' end;
      return next;
    end if;
    if ln >= start_ts - interval '2 hours' and ln < start_ts then
      crawl_key := k; kind := 'h2'; title := 'Crawl in 2 hours'; body := lbl; seats := e->'seats'; return next;
    end if;
  end loop;
end $$;

create or replace function public.wm_push_crawl_diff(p_old jsonb, p_new jsonb)
returns table(title text, body text, seats jsonb) language plpgsql stable set search_path = public, extensions as $$
declare
  k text; o jsonb; n jsonb; os int; ns int; mx int; kind text;
  today text := to_char((now() at time zone 'America/Denver')::date, 'YYYY-MM-DD');
  d date; b int; rtitle text; lbl text; plc text; mk text; mlbl text;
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
      mk := null;
      select key into mk from jsonb_each(coalesce(p_new->'ev2', '{}'::jsonb))
       where p_old->'ev2'->key is null and jsonb_typeof(value) = 'object'
         and value->'seats' = o->'seats'
         and coalesce(value->>'rumor', '') = coalesce(o->>'rumor', '') limit 1;
      if mk is not null then kind := 'moved'; n := p_new->'ev2'->mk; end if;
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
    if kind = 'moved' then
      mlbl := to_char(split_part(mk, ',', 1)::date, 'FMDy Mon FMDD') || ' at '
           || to_char(time '09:30' + (coalesce(nullif(split_part(mk, ',', 2), '')::int, 0) * 90) * interval '1 minute', 'FMHH12:MI AM');
    end if;
    select r->>'title' into rtitle
      from jsonb_array_elements(coalesce(p_new->'rumors', p_old->'rumors', '[]'::jsonb)) r
     where r->>'id' = coalesce(n->>'rumor', o->>'rumor') limit 1;
    plc := case when coalesce(n->>'online', o->>'online') = 'true' then 'Online' else nullif(coalesce(n->>'place', o->>'place'), '') end;
    lbl := to_char(d, 'FMDy Mon FMDD') || ' at '
        || to_char(time '09:30' + (b * 90) * interval '1 minute', 'FMHH12:MI AM');
    title := case kind when 'cancelled' then 'Crawl cancelled'
                       when 'moved'     then 'Crawl moved'
                       when 'full'      then 'Crawl is full'
                       when 'on'        then 'Crawl is on'
                       else                  'Crawl is short of players' end;
    body := left(coalesce(rtitle, n->>'title', o->>'title', 'Crawl'), 40) || ', ' || lbl
         || case kind when 'cancelled' then ''
                      when 'moved' then ' moved to ' || mlbl
                      when 'short' then ' (' || ns || ' of 2 needed)'
                      else case when ns >= mx then ', full' else ', ' || (mx - ns) || ' of ' || mx || ' seats open' end end
         || case when kind in ('on','full','moved') then coalesce(', ' || plc, '') else '' end;
    seats := coalesce(o->'seats', '[]'::jsonb) || coalesce(n->'seats', '[]'::jsonb);   -- everyone who was or is on it
    return next;
  end loop;
end $$;
