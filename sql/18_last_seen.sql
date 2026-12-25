-- Western Reaches: the GM can see when each person last signed in and last opened the app.
-- Run in the Supabase SQL editor. Safe to run more than once. Adds a table and two functions;
-- changes nothing that exists.
create table if not exists public.wm_seen (
  email      text primary key,
  last_login timestamptz,
  last_seen  timestamptz not null default now(),
  opens      integer not null default 0
);
alter table public.wm_seen enable row level security;
revoke all on public.wm_seen from anon, authenticated;

-- the app calls this when it opens (and right after a sign-in). Cheap: one row per person.
create or replace function public.wm_ping(p_token uuid, p_login boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e text;
begin
  select email into e from public.wm_session where token = p_token;
  if e is null then return jsonb_build_object('ok', false); end if;
  insert into public.wm_seen (email, last_login, last_seen, opens)
       values (e, case when p_login then now() end, now(), 1)
  on conflict (email) do update
     set last_seen  = now(),
         last_login = case when p_login then now() else public.wm_seen.last_login end,
         opens      = public.wm_seen.opens + 1;
  return jsonb_build_object('ok', true);
end $$;

-- GM only
create or replace function public.wm_seen_list(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.wm_state; e text;
begin
  select email into e from public.wm_session where token = p_token;
  select * into s from public.wm_state where id = 1;
  if e is null or e <> s.gm_email then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('email', email, 'last_login', last_login, 'last_seen', last_seen, 'opens', opens))
    from public.wm_seen), '[]'::jsonb));
end $$;

grant execute on function public.wm_ping(uuid, boolean) to anon;
grant execute on function public.wm_seen_list(uuid) to anon;
