-- Western Reaches: web push notifications, stage 1.
-- Device subscriptions, a test button, and an alert to the GM when someone
-- queues an access request. Safe to run more than once.
--
-- After running this: deploy supabase/functions/send-push, then fill in
-- wm_push_cfg (the last block of this file, commented out).

create extension if not exists pg_net with schema extensions;

-- 1. subscriptions ------------------------------------------------------------
-- RLS on with no policies: the browser key cannot read or write these rows
-- directly. Only the security-definer functions below, and the sender (service
-- role), touch them.
create table if not exists public.wm_push_subs (
  endpoint   text primary key,
  email      text not null,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.wm_push_subs enable row level security;
grant select, delete on public.wm_push_subs to service_role;  -- the sender reads and prunes rows
create index if not exists wm_push_subs_email on public.wm_push_subs (email);

-- 2. where the sender lives: one row, filled in by hand, never readable from the page
create table if not exists public.wm_push_cfg (
  id     int primary key default 1 check (id = 1),
  url    text,
  secret text
);
alter table public.wm_push_cfg enable row level security;
insert into public.wm_push_cfg (id) values (1) on conflict do nothing;

-- 3. subscribe / unsubscribe, for a signed-in browser --------------------------
create or replace function public.wm_push_subscribe(p_token uuid, p_endpoint text, p_p256dh text, p_auth text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e text;
begin
  select email into e from public.wm_session where token = p_token;
  if e is null then return jsonb_build_object('ok', false); end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 600
     or coalesce(length(p_p256dh), 0) not between 1 and 200
     or coalesce(length(p_auth), 0) not between 1 and 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  insert into public.wm_push_subs (endpoint, email, p256dh, auth)
  values (p_endpoint, lower(e), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wm_push_unsubscribe(p_token uuid, p_endpoint text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e text;
begin
  select email into e from public.wm_session where token = p_token;
  if e is null then return jsonb_build_object('ok', false); end if;
  delete from public.wm_push_subs where endpoint = p_endpoint and email = lower(e);
  return jsonb_build_object('ok', true);
end $$;

-- 4. the one place that asks the sender to push. Not callable from the page. ---
create or replace function public.wm_push_send(p_to text[], p_title text, p_body text, p_url text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare c public.wm_push_cfg;
begin
  select * into c from public.wm_push_cfg where id = 1;
  if c.url is null or c.secret is null then return; end if;
  perform net.http_post(
    url     := c.url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret),
    body    := jsonb_build_object('to', to_jsonb(p_to), 'title', p_title, 'body', p_body, 'url', p_url));
exception when others then
  null;   -- a failed push must never break the action that caused it
end $$;
revoke all on function public.wm_push_send(text[], text, text, text) from public, anon, authenticated;

-- 5. test button on Profile: sends a push to the person who pressed it ----------
create or replace function public.wm_push_test(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e text;
begin
  select email into e from public.wm_session where token = p_token;
  if e is null then return jsonb_build_object('ok', false); end if;
  perform public.wm_push_send(array[lower(e)], 'Shadowdark', 'Notifications are working.', '/shadowdark/home.html');
  return jsonb_build_object('ok', true);
end $$;

-- 6. a queued access request tells the GM --------------------------------------
create or replace function public.wm_push_on_request()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare g text;
begin
  if new.status = 'pending' then
    select gm_email into g from public.wm_state where id = 1;
    if g is not null then
      perform public.wm_push_send(array[lower(g)], 'New access request',
        left(coalesce(new.name, 'Someone'), 40) || ' wants to join', '/shadowdark/profile.html?tab=users');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists wm_push_request on public.wm_requests;
create trigger wm_push_request after insert on public.wm_requests
  for each row execute function public.wm_push_on_request();

grant execute on function public.wm_push_subscribe(uuid, text, text, text) to anon;
grant execute on function public.wm_push_unsubscribe(uuid, text) to anon;
grant execute on function public.wm_push_test(uuid) to anon;

-- 7. RUN THIS BY HAND once the function is deployed (use your own secret) ------
-- update public.wm_push_cfg
--    set url    = 'https://lyfgkcmhaeyxhpgtewpv.supabase.co/functions/v1/send-push',
--        secret = 'PASTE-THE-PUSH_SECRET-HERE'
--  where id = 1;
