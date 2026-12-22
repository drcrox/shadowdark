-- A session needs 3 players to run (was 2). Patches the live functions in place, so it keeps
-- everything added by 11 (open seats) and 12 (scheduled alerts). Run after 12.
do $do$
declare
  f1 regprocedure := 'public.wm_push_reminder_list(jsonb,timestamptz)';
  f2 regprocedure := 'public.wm_push_crawl_diff(jsonb,jsonb)';
  d text;
begin
  d := pg_get_functiondef(f1);
  if position('n < 2;' in d) = 0 then raise exception 'reminder threshold not found'; end if;
  execute replace(d, 'n < 2;', 'n < 3;');

  d := pg_get_functiondef(f2);
  if position('ns >= 2' in d) = 0 then raise exception 'diff threshold not found'; end if;
  d := replace(d, 'ns >= 2', 'ns >= 3');
  d := replace(d, 'os < 2', 'os < 3');
  d := replace(d, 'ns < 2', 'ns < 3');
  d := replace(d, 'os >= 2', 'os >= 3');
  d := replace(d, 'of 2 needed', 'of 3 needed');
  execute d;
end $do$;
