-- GM alerts when someone joins or drops a session. Run in the Supabase SQL editor. Safe to run more than once.
-- Needs 05 and 06 first. This is a separate alert, so it leaves the state alerts (on / full / short /
-- cancelled / moved / scheduled) exactly as they are. Only the GM is told, and never about their own seat.
-- A session that was cancelled or moved is skipped here: those already have their own alert.

create or replace function public.wm_push_seat_moves(p_old jsonb, p_new jsonb, p_gm text)
returns table(title text, body text) language plpgsql stable set search_path = public, extensions as $$
declare
  k text; o jsonb; n jsonb; e text; who text; ns int; mx int; d date; b int; rtitle text; lbl text;
  today text := to_char((now() at time zone 'America/Denver')::date, 'YYYY-MM-DD');
begin
  for k in
    select x from jsonb_object_keys(coalesce(p_new->'ev2', '{}'::jsonb)) x
     where split_part(x, ',', 1) >= today
  loop
    o := p_old->'ev2'->k;  n := p_new->'ev2'->k;
    if o is null or n is null then continue; end if;
    if jsonb_typeof(o) <> 'object' or jsonb_typeof(n) <> 'object' then continue; end if;
    if jsonb_typeof(coalesce(o->'seats', '[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(n->'seats', '[]'::jsonb)) <> 'array' then continue; end if;

    ns := coalesce(jsonb_array_length(n->'seats'), 0);
    mx := coalesce((n->>'max')::int, 6);
    d := split_part(k, ',', 1)::date;
    b := coalesce(nullif(split_part(k, ',', 2), '')::int, 0);
    select r->>'title' into rtitle
      from jsonb_array_elements(coalesce(p_new->'rumors', '[]'::jsonb)) r
     where r->>'id' = n->>'rumor' limit 1;
    rtitle := left(coalesce(rtitle, nullif(n->>'title', ''), 'Session'), 40);
    lbl := to_char(d, 'FMDy Mon FMDD') || ' at '
        || to_char(time '09:30' + (b * 90) * interval '1 minute', 'FMHH12:MI AM');

    for e in
      select lower(s) from jsonb_array_elements_text(coalesce(n->'seats', '[]'::jsonb)) s
      except
      select lower(s) from jsonb_array_elements_text(coalesce(o->'seats', '[]'::jsonb)) s
    loop
      continue when e = lower(coalesce(p_gm, ''));
      select u->>'name' into who from jsonb_array_elements(coalesce(p_new->'users', '[]'::jsonb)) u
       where lower(u->>'email') = e limit 1;
      who := coalesce(nullif(who, ''), split_part(e, '@', 1));
      title := 'Player joined';
      body := who || ' joined ' || rtitle || ', ' || lbl || ' (' || ns || '/' || mx || ')';
      return next;
    end loop;

    for e in
      select lower(s) from jsonb_array_elements_text(coalesce(o->'seats', '[]'::jsonb)) s
      except
      select lower(s) from jsonb_array_elements_text(coalesce(n->'seats', '[]'::jsonb)) s
    loop
      continue when e = lower(coalesce(p_gm, ''));
      select u->>'name' into who from jsonb_array_elements(coalesce(p_new->'users', '[]'::jsonb)) u
       where lower(u->>'email') = e limit 1;
      who := coalesce(nullif(who, ''), split_part(e, '@', 1));
      title := 'Player dropped';
      body := who || ' dropped ' || rtitle || ', ' || lbl || ' (' || ns || '/' || mx || ')';
      return next;
    end loop;
  end loop;
end $$;

create or replace function public.wm_push_on_seats()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare r record;
begin
  if new.gm_email is null then return new; end if;
  for r in select * from public.wm_push_seat_moves(old.data, new.data, new.gm_email) loop
    perform public.wm_push_send(array[lower(new.gm_email)], r.title, r.body, '/shadowdark/home.html');
  end loop;
  return new;
exception when others then
  return new;   -- a failed push must never block a save
end $$;

drop trigger if exists wm_push_seats on public.wm_state;
create trigger wm_push_seats after update of data on public.wm_state
  for each row when (old.data->'ev2' is distinct from new.data->'ev2')
  execute function public.wm_push_on_seats();

revoke all on function public.wm_push_seat_moves(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.wm_push_on_seats() from public, anon, authenticated;
