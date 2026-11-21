self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  event.waitUntil(self.registration.showNotification(d.title || 'Nido', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/' }, tag: d.tag,
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});

const CACHE = 'nido-offline-v2';
const OFFLINE = '/offline.html';
const SHOP = /\/hogar\/[0-9a-f-]{36}\/compra\/?$/;

function offline() {
  return caches.match(OFFLINE).then((hit) => hit || new Response('Sin conexión', {
    status: 503,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  }));
}

// La página sin conexión se guarda al instalar: así está disponible aunque la red se
// corte antes de haber visitado la compra.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => Promise.all(
    [OFFLINE, '/offline.css', '/offline.js', '/icon.svg'].map((u) => c.add(u).catch(() => undefined)),
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('nido-offline-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegaciones: la compra va red primero (y guarda copia); el resto cae en la página
  // sin conexión si la red falla. La app no promete más offline que eso.
  if (req.mode === 'navigate') {
    if (SHOP.test(url.pathname)) {
      event.respondWith(fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || offline())));
      return;
    }
    event.respondWith(fetch(req).catch(() => offline()));
    return;
  }

  // Recursos estáticos: se guardan al verlos para que la compra se vea bien sin conexión.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/fonts/') || url.pathname === '/offline.css' || url.pathname === '/offline.js') {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});
