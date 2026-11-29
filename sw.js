const CACHE_NAME = 'duewell-v5';
const urlsToCache = ['./', './index.html', './app.html', './manifest.json', './icon-192.png', './icon-512.png', './privacy.html', './termini.html'];
// Componenti esterni necessari per avviare l'app anche senza rete (solo questi, mai i dati dell'utente)
const EXTERNAL = [/^https:\/\/www\.gstatic\.com\/firebasejs\//, /^https:\/\/fonts\.googleapis\.com\//, /^https:\/\/fonts\.gstatic\.com\//];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => Promise.all(urlsToCache.map((u) => cache.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Toglie solo le vecchie versioni di questa app, senza toccare altre app sullo stesso dominio
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => (k.startsWith('fd-app-') || k.startsWith('duewell-')) && k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === location.origin){
    // Prima la rete (aggiornamenti subito visibili), la copia salvata solo se offline.
    event.respondWith(
      fetch(req, {cache: 'no-cache'})
        .then((response) => {
          if(response && response.ok){ const clone = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)); }
          return response;
        })
        .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('./app.html') : undefined)))
    );
    return;
  }
  if(EXTERNAL.some((re) => re.test(req.url))){
    // Componenti esterni: copia salvata subito, aggiornata in background
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((hit) => {
          const net = fetch(req).then((response) => { if(response && (response.ok || response.type === 'opaque')) cache.put(req, response.clone()); return response; }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});

// Notifiche push: il testo arriva cifrato con la chiave di questo dispositivo (IndexedDB «duewell-push»)
function dwKey(){
  return new Promise((res) => {
    const r = indexedDB.open('duewell-push', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { try{ const t = r.result.transaction('kv').objectStore('kv').get('key'); t.onsuccess = () => res(t.result || null); t.onerror = () => res(null); }catch(e){ res(null); } };
    r.onerror = () => res(null);
  });
}
async function dwOpen(c){
  const key = await dwKey(); if(!key || !c) return null;
  const bin = Uint8Array.from(atob(c), (ch) => ch.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bin.slice(0, 12)}, key, bin.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let data = {}; try{ data = event.data ? event.data.json() : {}; }catch(e){}
    let msg = null; try{ msg = await dwOpen(data.c); }catch(e){ msg = null; }
    if(!msg) msg = {title: 'Duewell', body: data.t === 'test' ? 'Le notifiche funzionano ✓' : 'Hai delle scadenze: apri Duewell per vederle.', tag: 'duewell'};
    // iPhone richiede che ogni push mostri un avviso
    await self.registration.showNotification(msg.title || 'Duewell', {body: msg.body || '', tag: msg.tag || 'duewell', icon: './icon-192.png', badge: './icon-192.png', data: {url: './'}});
  })());
});

// Un tocco sull'avviso apre (o riporta in primo piano) Duewell
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((list) => {
    for(const c of list){ if('focus' in c) return c.focus(); }
    return self.clients.openWindow('./');
  }));
});
