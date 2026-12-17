/* Service worker : rend le site installable, garde les fichiers versionnes et montre une page claire hors connexion.
   L'API n'est jamais mise en cache : scores, parties et classements viennent toujours du serveur. */
'use strict';

const CACHE = 'port-quiz-1';
const OFFLINE = '/offline.html';
const SHELL = [OFFLINE, '/favicon.svg', '/icons/icon-192.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Fichier versionne (?v=...) : garde seulement si le serveur l'annonce immuable, c'est-a-dire de sa version courante.
   Tous les fichiers partagent la meme version : les entrees d'une autre version (fichiers modifies, renommes ou
   supprimes) sont retirees au passage. */
async function versioned(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && (response.headers.get('cache-control') || '').includes('immutable')) {
    await cache.put(request, response.clone());
    const version = new URL(request.url).searchParams.get('v');
    for (const old of await cache.keys()) {
      const v = new URL(old.url).searchParams.get('v');
      if (v && v !== version) await cache.delete(old);
    }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  /* Pages : toujours le reseau, la page hors ligne seulement si le serveur est injoignable */
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE)));
    return;
  }
  if (url.searchParams.has('v')) event.respondWith(versioned(request));
});
