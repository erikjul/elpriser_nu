// Gemmer siden, så den kan åbnes uden internet. Nettet bruges altid først; priserne selv ligger i browserens lager.
const C = 'elpris-1', PAGE = './';
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.add(new Request(PAGE, { cache: 'reload' })))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('elpris-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith((async () => {
    const c = await caches.open(C), net = fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(c.put(PAGE, k)); } return r; });
    const slow = new Promise(r => setTimeout(r, 4000)).then(() => c.match(PAGE));
    try { return (await Promise.race([net, slow])) || await net; } catch { return (await c.match(PAGE)) || Response.error(); }
  })());
});
