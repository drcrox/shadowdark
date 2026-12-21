-- Western Reaches: web push, stage 3. Crawl reminders. Needs 05 and 06 first.
-- Safe to run more than once.
--
-- Two reminders per crawl that has 2+ players:
--   h24  24 hours before the start (until 2 hours before; after that it is stale)
--   h2   2 hours before the start (until the crawl starts)
-- A job runs every 10 minutes. wm_push_sent remembers what already went out, so
-- nothing repeats. A crawl that turns "on" after a window opens still gets that
-- reminder at the next tick; a window already over is skipped, never sent late.
-- For now reminders go only to the GM. To include seated players, add them to
-- the recipient list in wm_push_reminders (marked below).

create extension if not exists pg_cron;

create table if not exists public.wm_push_sent (
  crawl_key text not null,
  kind      text not null,
  sent_at   timestamptz not null default now(),
  primary key (crawl_key, kind)
);
alter table public.wm_push_sent enable row level security;

-- Pure: which reminders are due for this data at this moment.
create or replace function public.wm_push_reminder_list(p_data jsonb, p_now timestamptz)
returns table(crawl_key text, kind text, title text, body text, seats jsonb)
language plpgsql stable set search_path = public, extensions as $$
declare
  k text; e jsonb; d date; b int; n int; mx int; start_ts timestamp; ln timestamp; lbl text; rtitle text;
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
    lbl := left(coalesce(rtitle, 'Crawl'), 40) || ' at '
        || to_char(start_ts, 'FMHH12:MI AM') || ' (' || n || '/' || mx || ')';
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

-- The job: find what is due, skip what was sent, push the rest.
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
      -- recipients: GM only. To add seated players, append them here:
      --   array(select lower(x) from jsonb_array_elements_text(r.seats) x) || lower(s.gm_email)
      perform public.wm_push_send(array[lower(s.gm_email)], r.title, r.body, '/shadowdark/home.html');
      sent := sent + 1;
    end if;
  end loop;
  delete from public.wm_push_sent
   where split_part(crawl_key, ',', 1) < to_char((p_now at time zone 'America/Denver')::date - 7, 'YYYY-MM-DD');
  return sent;
end $$;

revoke all on function public.wm_push_reminder_list(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.wm_push_reminders(timestamptz) from public, anon, authenticated;

-- every 10 minutes (replaces the job if it already exists)
select cron.unschedule(jobid) from cron.job where jobname = 'wm-push-reminders';
select cron.schedule('wm-push-reminders', '*/10 * * * *', 'select public.wm_push_reminders()');
