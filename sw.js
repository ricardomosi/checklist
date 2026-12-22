// Service Worker para PWA WebAPK e funcionamento offline resiliente
const CACHE_NAME = 'checklist-jpatricio-v20';
const MEDIA_CACHE_NAME = 'checklist-media-v1';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './favicon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of ASSETS_TO_CACHE) {
        try {
          await cache.add(asset);
        } catch (err) {
          console.warn('Cache asset ignorado na instalacao:', asset, err);
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME && key !== MEDIA_CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = event.request.url;

  // Cache-first para mídias públicas do Supabase Storage (usa CORS para gravar status 200 real e evitar respostas opacas não cacheadas)
  if (reqUrl.includes('.supabase.co/storage/v1/object/public/') && !event.request.headers.has('range')) {
    event.respondWith(
      caches.open(MEDIA_CACHE_NAME).then((cache) => {
        return cache.match(reqUrl).then((cachedMedia) => {
          if (cachedMedia) return cachedMedia;
          return fetch(new Request(reqUrl, { mode: 'cors', credentials: 'omit' }))
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200) {
                cache.put(reqUrl, networkResponse.clone()).catch(() => {});
              }
              return networkResponse;
            })
            .catch(() => fetch(event.request));
        });
      })
    );
    return;
  }

  // Estratégia Network-first com fallback para Cache (ativos locais da aplicação)
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && reqUrl.startsWith(self.location.origin)) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html') || caches.match('./');
          }
        });
      })
  );
});
