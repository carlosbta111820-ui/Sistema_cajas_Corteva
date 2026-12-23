const CACHE_NAME = "cp3-patio-pwa-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg"
];
const CDN_ASSETS = [
  "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
  "https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache core app shell safely
    await Promise.allSettled(
      APP_SHELL.map(async (url) => {
        try {
          const resp = await fetch(url, { cache: "reload" });
          if (resp.ok) await cache.put(url, resp);
        } catch (err) {
          // Ignore individual fetch errors during install
        }
      })
    );
    // Pre-cache CDN scripts (XLSX & QRCode) for offline report/QR rendering
    await Promise.allSettled(
      CDN_ASSETS.map(async (url) => {
        try {
          const resp = await fetch(url, { mode: "cors" });
          if (resp.ok) await cache.put(url, resp);
        } catch (err) {
          // Ignore if offline during install
        }
      })
    );
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Never intercept non-GET requests (POST login, upsert, delete, checklist, etc.)
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Never cache Google Apps Script API responses
  if (
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("script.googleusercontent.com")
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isHtmlNav = req.mode === "navigate" || (isSameOrigin && url.pathname.endsWith(".html"));

  // HTML pages (index.html, and caseta.html if placed in same folder): Network-First with cache fallback
  if (isHtmlNav) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const netResp = await fetch(req);
        if (netResp && netResp.ok) {
          cache.put(req, netResp.clone());
        }
        return netResp;
      } catch (err) {
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) return cached;
        return (await cache.match("./index.html")) || new Response("Sin conexión / Offline", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  // Static same-origin assets & allowed CDN libraries: Cache-First with background refresh
  const isAllowedCdn = CDN_ASSETS.some((asset) => req.url.startsWith(asset));
  if (isSameOrigin || isAllowedCdn) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      const fetchPromise = fetch(req)
        .then((netResp) => {
          if (netResp && netResp.ok) {
            cache.put(req, netResp.clone());
          }
          return netResp;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })());
  }
});
