const CACHE_NAME = "vhpelican-pwa-v1";
const APP_SHELL = [
  "./vhp.html",
  "./manifest.json",
  "./vhp.png",
  "https://cloudflare.com",
  "https://cloudflare.com"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Never cache Cloudflare Worker relay traffic
  if (url.pathname.endsWith("/poll") || url.pathname.endsWith("/send") || url.pathname.endsWith("/delete")) {
    return;
  }

  // Network-first for HTML so updates deploy immediately, cache-first for static assets
  if (event.request.mode === "navigate" || url.pathname.endsWith("vhp.html")) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match("./vhp.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
