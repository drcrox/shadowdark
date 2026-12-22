-- When a session is moved and still has open seats, also tell players who are NOT on it but are
-- free in the new slot ("Crawl moved, seats open"). Patches the live function in place, so it keeps
-- everything from 10-13. Run after 14. Not safe to run twice (it checks and stops if already applied).
do $do$
declare f regprocedure := 'public.wm_push_crawl_diff(jsonb,jsonb)'; d text; a text; b text; i int;
  reps text[][] := array[
    [$a$mk text; mlbl text;$a$, $b$mk text; mlbl text; nn int; mmx int; ex jsonb;$b$],
    [E'    return next;\n  end loop;',
     $b$    if kind = 'moved' then
      nn := coalesce(jsonb_array_length(n->'seats'), 0);
      mmx := coalesce((n->>'max')::int, 6);
      if nn < mmx then
        ex := coalesce((
          select jsonb_agg(u->>'email') from jsonb_array_elements(coalesce(p_new->'users', '[]'::jsonb)) u
           where (coalesce(p_new->'allowed', '[]'::jsonb) ? (u->>'email') or u->>'test' = 'true')
             and not exists (select 1 from jsonb_array_elements_text(coalesce(n->'seats', '[]'::jsonb)) s where lower(s) = lower(u->>'email'))
             and coalesce(p_new->'av2'->(u->>'email')->mk,
                          p_new->'rec'->(u->>'email')->((extract(isodow from split_part(mk, ',', 1)::date)::int - 1) || ',' || coalesce(nullif(split_part(mk, ',', 2), ''), '0')),
                          'false'::jsonb) not in ('false'::jsonb, '0'::jsonb, 'null'::jsonb)), '[]'::jsonb);
        if jsonb_array_length(ex) > 0 then
          return next;   -- the normal "Crawl moved" row to the seated players goes first
          title := 'Crawl moved, seats open';
          body := left(coalesce(rtitle, n->>'title', o->>'title', 'Crawl'), 40) || ' is now ' || mlbl
               || ', ' || (mmx - nn) || ' of ' || mmx || ' seats open' || coalesce(', ' || plc, '');
          seats := ex;
          return next;
          continue;
        end if;
      end if;
    end if;
    return next;
  end loop;$b$]];
begin
  d := pg_get_functiondef(f);
  if position('Crawl moved, seats open' in d) > 0 then raise exception 'already applied'; end if;
  for i in 1 .. array_length(reps, 1) loop
    a := reps[i][1]; b := reps[i][2];
    if position(a in d) = 0 then raise exception 'text % not found', i; end if;
    d := replace(d, a, b);
  end loop;
  execute d;
end $do$;
