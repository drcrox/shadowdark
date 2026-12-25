-- Push notifications say "Session ..." instead of "Crawl ...". Run in the Supabase SQL editor.
-- Patches the live functions in place (their text, nothing else). Safe to run more than once.
do $do$
declare f regprocedure; d text;
begin
  foreach f in array array['public.wm_push_crawl_diff(jsonb,jsonb)'::regprocedure,
                           'public.wm_push_reminder_list(jsonb,timestamptz)'::regprocedure] loop
    d := pg_get_functiondef(f);
    if position('''Crawl' in d) > 0 then
      d := replace(d, '''Crawl', '''Session');
      execute d;
    end if;
  end loop;
end $do$;
