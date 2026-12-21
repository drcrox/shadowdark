// send-push: delivers a web push to every device subscribed under the given emails.
// Called only by the database (wm_push_send), with a shared secret. Deploy with
// "Verify JWT" OFF, because the database does not send one; the secret is the check.
//
// Secrets to set on the function:
//   PUSH_SECRET   same value as wm_push_cfg.secret
//   VAPID_PUBLIC  VAPID_PRIVATE  VAPID_SUBJECT (for example mailto:you@example.com)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT")!,
  Deno.env.get("VAPID_PUBLIC")!,
  Deno.env.get("VAPID_PRIVATE")!,
);

Deno.serve(async (req) => {
  if (req.method !== "POST" || req.headers.get("x-push-secret") !== Deno.env.get("PUSH_SECRET")) {
    return new Response("unauthorized", { status: 401 });
  }
  let msg: { to?: string[]; title?: string; body?: string; url?: string };
  try { msg = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  if (!Array.isArray(msg.to) || !msg.title) return new Response("bad request", { status: 400 });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const emails = msg.to.map((e) => String(e).toLowerCase());
  const { data: subs, error } = await db.from("wm_push_subs").select("endpoint,p256dh,auth").in("email", emails);
  if (error) return new Response("db error", { status: 500 });

  const payload = JSON.stringify({ title: msg.title, body: msg.body ?? "", url: msg.url ?? "/shadowdark/home.html" });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("wm_push_subs").delete().eq("endpoint", s.endpoint); // device is gone
    }
  }));
  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
});
