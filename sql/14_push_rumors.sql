-- Monday rumor digest: one alert on Mondays at 5 PM Mountain saying how many rumors are open
-- (posted, not retired, not expired). Silent when there are none. Goes to the GM and every
-- player who has alerts on. Run after 13. Safe to run more than once.

create or replace function public.wm_push_rumor_digest_text(p_data jsonb, p_now timestamptz)
returns table(title text, body text) language plpgsql stable set search_path = public, extensions as $$
declare today text := to_char(p_now at time zone 'America/Denver', 'YYYY-MM-DD'); names text[]; n int;
begin
  select array_agg(left(coalesce(nullif(r->>'title', ''), 'Untitled rumor'), 40) order by ord), count(*)
    into names, n
    from jsonb_array_elements(coalesce(p_data->'rumors', '[]'::jsonb)) with ordinality as t(r, ord)
   where coalesce((r->>'retired')::boolean, false) = false
     and not (coalesce(r->>'expires', '') <> '' and r->>'expires' < today);
  if coalesce(n, 0) = 0 then return; end if;
  title := case when n = 1 then '1 open rumor' else n || ' open rumors' end;
  body  := array_to_string(names[1:3], ', ') || case when n > 3 then ' and ' || (n - 3) || ' more' else '' end;
  return next;
end $$;

create or replace function public.wm_push_rumor_digest(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public, extensions as $$
declare s public.wm_state; ln timestamp := p_now at time zone 'America/Denver'; t record; k text;
begin
  if extract(isodow from ln) <> 1 or ln::time < time '17:00' or ln::time >= time '21:00' then return 0; end if;
  select * into s from public.wm_state where id = 1;
  if s.gm_email is null then return 0; end if;
  select * into t from public.wm_push_rumor_digest_text(s.data, p_now);
  if t.title is null then return 0; end if;
  k := 'rumors-' || to_char(ln::date, 'YYYY-MM-DD');
  insert into public.wm_push_sent (crawl_key, kind) values (k, 'digest') on conflict do nothing;
  if not found then return 0; end if;
  perform public.wm_push_send(
    array(select distinct lower(x) from (select s.gm_email as x union all select email from public.wm_push_subs) q where x is not null),
    t.title, t.body, '/shadowdark/rumors.html');
  return 1;
end $$;

revoke all on function public.wm_push_rumor_digest_text(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.wm_push_rumor_digest(timestamptz) from public, anon, authenticated;

select cron.schedule('wm-push-rumors', '*/10 * * * *', 'select public.wm_push_rumor_digest()');
