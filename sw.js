const CACHE_NAME = "vhpelican-pwa-v6";
const SHARE_CACHE = "vhpelican-share-tmp";
const APP_SHELL = [
  "./vhp.html",
  "./manifest.json",
  "./vhp.png",
  "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.7.0/sql-wasm.js",
  "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.7.0/sql-wasm.wasm"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // 1. Handle Android PWA Share Target POST (same-origin)
  if (url.origin === self.location.origin && event.request.method === "POST" && url.searchParams.has("share-target")) {
    event.respondWith((async () => {
      const formData = await event.request.formData();
      const cache = await caches.open(SHARE_CACHE);

      const meta = {
        title: formData.get("title") || "",
        text: formData.get("text") || "",
        url: formData.get("url") || "",
        hasFile: false,
        fileName: "",
        fileType: ""
      };

      const file = formData.get("shared_files");
      if (file && typeof file.arrayBuffer === "function" && file.size > 0) {
        meta.hasFile = true;
        meta.fileName = file.name || `shared_${Date.now()}`;
        meta.fileType = file.type || "application/octet-stream";
        await cache.put(
          "/__shared_file__",
          new Response(file, {
            headers: {
              "Content-Type": meta.fileType,
              "X-File-Name": encodeURIComponent(meta.fileName)
            }
          })
        );
      }

      await cache.put(
        "/__shared_meta__",
        new Response(JSON.stringify(meta), {
          headers: { "Content-Type": "application/json" }
        })
      );

      // Check if an existing VHPelican window is already open
      const openClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const activeClient = openClients.find((c) => c.url.includes("vhp.html"));

      if (activeClient) {
        // Tell the already-open tab to consume the share immediately without reloading!
        activeClient.postMessage({ type: "VHP_INCOMING_SHARE" });
        try { await activeClient.focus(); } catch {}
        return Response.redirect("./vhp.html?shared_handed_off=1", 303);
      }

      return Response.redirect("./vhp.html?shared=1", 303);
    })());
    return;
  }

  // 2. Serve & immediately wipe temporary share payload when page consumes it
  if (url.origin === self.location.origin && url.pathname.endsWith("/__consume_share__")) {
    event.respondWith((async () => {
      const cache = await caches.open(SHARE_CACHE);
      const metaRes = await cache.match("/__shared_meta__");
      if (!metaRes) {
        return new Response(JSON.stringify({ empty: true }), {
          headers: { "Content-Type": "application/json" }
        });
      }
      const meta = await metaRes.json();
      await cache.delete("/__shared_meta__");
      return new Response(JSON.stringify(meta), {
        headers: { "Content-Type": "application/json" }
      });
    })());
    return;
  }

  if (url.origin === self.location.origin && url.pathname.endsWith("/__consume_share_file__")) {
    event.respondWith((async () => {
      const cache = await caches.open(SHARE_CACHE);
      const fileRes = await cache.match("/__shared_file__");
      await cache.delete("/__shared_file__");
      return fileRes || new Response(null, { status: 404 });
    })());
    return;
  }

  // 3. Only cache sql.js from cdnjs; let all other cross-origin requests pass straight through untouched
  if (url.origin !== self.location.origin) {
    if (url.hostname === "https://cloudflare.com") {
      event.respondWith(
        caches.match(event.request).then((cached) => cached || fetch(event.request))
      );
    }
    return;
  }

  // 4. Network-first for HTML, cache-first for same-origin static assets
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
