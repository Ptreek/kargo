// Kargo service worker: installable app shell + offline fallback.
// Safety rules:
// - Only same-origin GET requests for static shell assets are cached.
// - Supabase/API/CDN traffic is never intercepted or cached, so live
//   data, auth and orders always come from the network.
// - Navigations are network-first (fresh pages win); the cached shell
//   or offline.html is only a fallback when the network is gone.
const CACHE = 'kargo-shell-v124';
const SHELL = [
  './', './index.html', './login.html', './caffe.html', './merchant.html',
  './admin.html','./ai-team.html','./preview.html', './offline.html','./trial.html', './shared.css', './app.css',
  './theme.js', './kargo.js', './ui.js', './demo.js', './forecast.js', './offers.js', './ops.js', './ops-ui.js', './sidebar.js','./ai-team.js',
  './logo.svg', './octopus.svg', './octopus-dark.svg', './favicon.svg', './manifest.webmanifest'
];
const STATIC_RE = /\.(?:html|css|js|svg|png|webmanifest)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch APIs/CDNs

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./offline.html')))
    );
    return;
  }

  if (!STATIC_RE.test(url.pathname)) return;
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return network; // network-first: fresh shell wins, cache is offline fallback
    })
  );
});
