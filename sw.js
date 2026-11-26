const CACHE = 'crowdtune-v13';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'icon.svg', 'logo.svg', 'default-cover.jpg', 'manifest.webmanifest'];
const LIB = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.3/dist/umd/supabase.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    await c.addAll(SHELL);
    await Promise.all(LIB.map(u => c.add(new Request(u, { mode: 'no-cors' })).catch(() => { })));
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Only handle: this site's own files, the Supabase library from its CDN, and cover images.
// Server data (Supabase API, uploads, MP3 files) is never cached here, so it is always fresh.
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const own = u.origin === self.location.origin;
  const lib = u.hostname === 'cdn.jsdelivr.net' || u.hostname === 'unpkg.com';
  if (!(own || lib || r.destination === 'image')) return;
  e.respondWith(
    fetch(r)
      .then(res => {
        if (res.status === 200 || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)).catch(() => { }); }
        return res;
      })
      .catch(() => caches.match(r).then(m => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || null;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      if (list.length) { list[0].postMessage({ type: 'open', data: d }); return list[0].focus(); }
      return self.clients.openWindow(d ? './?open=' + encodeURIComponent(JSON.stringify(d)) : './');
    })
  );
});
