-- Fix for 15 as first applied: the seated players' "Crawl moved" row was lost and the free-player
-- row went out twice. Patches the live function in place. Safe to run more than once, and a no-op if
-- 15 was applied after this fix.
do $do$
declare f regprocedure := 'public.wm_push_crawl_diff(jsonb,jsonb)'; d text;
begin
  d := pg_get_functiondef(f);
  if position('the normal "Crawl moved" row' in d) > 0 then return; end if;
  if position('Crawl moved, seats open' in d) = 0 then raise exception '15 has not been applied'; end if;
  d := replace(d, E'          title := ''Crawl moved, seats open'';',
    E'          return next;   -- the normal "Crawl moved" row to the seated players goes first\n          title := ''Crawl moved, seats open'';');
  d := replace(d, E'          seats := ex;\n          return next;\n        end if;',
    E'          seats := ex;\n          return next;\n          continue;\n        end if;');
  if position('the normal "Crawl moved" row' in d) = 0 then raise exception 'patch text not found'; end if;
  execute d;
end $do$;
