// Network-first: always try the live site, fall back to the last copy seen.
// Cross-origin requests (Supabase) are never touched, so data is never stale.
const CACHE = 'shadowdark-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok) { const c = res.clone(); caches.open(CACHE).then(k => k.put(r, c)); }
      return res;
    }).catch(() => caches.match(r))
  );
});

// ---- push notifications ----------------------------------------------------
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(d.title || 'Shadowdark', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png',
    data: { url: d.url || '/shadowdark/home.html' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/shadowdark/home.html', self.location.origin).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(w => w.url.startsWith(self.location.origin + '/shadowdark/'));
    return c ? c.focus().then(() => c.navigate(url).catch(() => {})) : clients.openWindow(url);
  }));
});
