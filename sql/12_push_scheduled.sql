-- A newly scheduled session sends "Crawl scheduled" (to the GM, anyone seated, and every player free in that slot). Run after 11.
do $do$
declare f regprocedure := 'public.wm_push_crawl_diff(jsonb,jsonb)'; d text; a text; b text; i int;
  reps text[][] := array[
    [$a$if o is null then continue; end if;$a$,
     $b$if o is null then
      if n is null or jsonb_typeof(n) <> 'object' then continue; end if;
      if exists (select 1 from jsonb_each(coalesce(p_old->'ev2', '{}'::jsonb))
                  where p_new->'ev2'->key is null and value->'seats' = n->'seats'
                    and coalesce(value->>'rumor', '') = coalesce(n->>'rumor', '')) then continue; end if;  -- a move
    end if;$b$],
    [$a$if n is null or jsonb_typeof(n) <> 'object' then$a$,
     $b$if o is null then
      kind := 'new'; ns := coalesce(jsonb_array_length(n->'seats'), 0); mx := coalesce((n->>'max')::int, 6);
    elsif n is null or jsonb_typeof(n) <> 'object' then$b$],
    [$a$title := case kind when 'cancelled'$a$, $b$title := case kind when 'new' then 'Crawl scheduled' when 'cancelled'$b$],
    [$a$kind in ('on','full','moved')$a$, $b$kind in ('new','on','full','moved')$b$],
    [$a$seats := coalesce(o->'seats', '[]'::jsonb) || coalesce(n->'seats', '[]'::jsonb);$a$,
     $b$seats := coalesce(o->'seats', '[]'::jsonb) || coalesce(n->'seats', '[]'::jsonb);
    if kind = 'new' then   -- plus players free then: this date's override, else their usual week
      seats := seats || coalesce((
        select jsonb_agg(u->>'email') from jsonb_array_elements(coalesce(p_new->'users', '[]'::jsonb)) u
         where (coalesce(p_new->'allowed', '[]'::jsonb) ? (u->>'email') or u->>'test' = 'true')
           and coalesce(p_new->'av2'->(u->>'email')->k,
                        p_new->'rec'->(u->>'email')->((extract(isodow from d)::int - 1) || ',' || b),
                        'false'::jsonb) not in ('false'::jsonb, '0'::jsonb, 'null'::jsonb)), '[]'::jsonb);
    end if;$b$]];
begin
  d := pg_get_functiondef(f);
  for i in 1 .. array_length(reps, 1) loop
    a := reps[i][1]; b := reps[i][2];
    if position(a in d) = 0 then raise exception 'text % not found', i; end if;
    d := replace(d, a, b);
  end loop;
  execute d;
end $do$;
