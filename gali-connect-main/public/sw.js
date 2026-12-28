const CACHE_NAME = "vegamart-v11";
const MAP_CACHE_NAME = "vegamart-map-tiles-v1";
const STORE_ICON_CACHE = "vegamart-store-icons-v1";

const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-192.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/offline",
];

const SENSITIVE_PATH_PREFIXES = [
  "/auth",
  "/cart",
  "/checkout",
  "/orders",
  "/order-success",
  "/login",
  "/signup",
  "/profile",
  "/addresses",
  "/vendor",
  "/delivery",
  "/admin",
];

function extractStoreSlug(pathname) {
  const match = pathname.match(/^\/store\/([^/]+)/);
  return match && match[1] ? match[1] : null;
}

function storeNavCacheName(slug) {
  return `vegamart-store-nav-${slug}-v1`;
}

function isSensitivePathname(pathname) {
  const slug = extractStoreSlug(pathname);
  let subPath = slug ? pathname.slice(`/store/${slug}`.length) || "/" : pathname;
  if (!slug && (subPath === "/app" || subPath.startsWith("/app/"))) {
    subPath = subPath === "/app" ? "/" : subPath.slice(4) || "/";
  }
  return SENSITIVE_PATH_PREFIXES.some(
    (prefix) => subPath === prefix || subPath.startsWith(`${prefix}/`),
  );
}

function renderStoreOfflineResponse(slug) {
  const safeSlug = slug && /^[a-zA-Z0-9_-]+$/.test(slug) ? encodeURIComponent(slug) : null;
  const homeHref = safeSlug ? `/store/${safeSlug}/` : "/offline";
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Offline</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}
    .card{max-width:380px;background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:28px;text-align:center;box-shadow:0 10px 30px -15px rgba(15,23,42,.15)}
    h1{font-size:20px;margin:0 0 8px}
    p{font-size:13px;color:#475569;line-height:1.5;margin:0 0 18px}
    a,button{display:inline-block;background:#16a34a;color:#fff;font-weight:700;font-size:13px;padding:10px 18px;border-radius:999px;border:0;text-decoration:none;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>You are offline</h1>
    <p>Please check your internet connection and reload this store to browse live prices and place orders.</p>
    <a href="${homeHref}">Retry</a>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE_NAME &&
                key !== MAP_CACHE_NAME &&
                key !== STORE_ICON_CACHE &&
                !key.startsWith("vegamart-store-nav-"),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Never cache mutations (cart, checkout, payment, order creation)
  if (request.method !== "GET") return;

  // In dev (localhost) never intercept Vite module URLs
  if (self.location.hostname === "localhost") return;

  const url = new URL(request.url);

  // NEVER intercept API requests, WebSockets, or dynamic manifests (so admin activation reflects live)
  if (
    url.pathname.startsWith("/api") ||
    url.pathname.includes("/api/") ||
    url.hostname.startsWith("api.") ||
    url.pathname.startsWith("/ws") ||
    url.pathname.endsWith("manifest.webmanifest")
  ) {
    return;
  }

  // Handle page navigations with partitioned caches & sensitive-route exclusions
  if (request.mode === "navigate") {
    const storeSlug = extractStoreSlug(url.pathname);
    const sensitive = isSensitivePathname(url.pathname);

    if (sensitive) {
      event.respondWith(
        fetch(request).catch(() =>
          storeSlug
            ? renderStoreOfflineResponse(storeSlug)
            : caches.match("/offline").then((r) => r || renderStoreOfflineResponse(null)),
        ),
      );
      return;
    }

    if (storeSlug) {
      const storeCacheKey = storeNavCacheName(storeSlug);
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(storeCacheKey).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() =>
            caches.open(storeCacheKey).then(async (cache) => {
              const exact = await cache.match(request);
              if (exact) return exact;
              const storeHome = await cache.match(`/store/${storeSlug}/`);
              return storeHome || renderStoreOfflineResponse(storeSlug);
            }),
          ),
      );
      return;
    }

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(async (cached) => {
            if (cached) return cached;
            if (url.pathname === "/app" || url.pathname.startsWith("/app/")) {
              const appHome = await caches.match("/app/");
              if (appHome) return appHome;
            }
            return (await caches.match("/offline")) || caches.match("/");
          }),
        ),
    );
    return;
  }

  // Vendor-specific PWA logos: isolated by full URL, Network-First so logo updates appear promptly
  if (/^\/store\/[^/]+\/logo$/.test(url.pathname) && url.origin === self.location.origin) {
    event.respondWith(
      caches.open(STORE_ICON_CACHE).then(async (cache) => {
        try {
          const networkRes = await fetch(request);
          if (networkRes.ok) {
            cache.put(request, networkRes.clone());
          } else if (networkRes.status === 404 || networkRes.status === 410) {
            cache.delete(request);
          }
          return networkRes;
        } catch {
          const cached = await cache.match(request);
          return cached || Response.error();
        }
      }),
    );
    return;
  }

  // Cache Map Tiles (OpenStreetMap / CartoDB / Satellite)
  const isMapTile =
    url.hostname.includes("tile.openstreetmap.de") ||
    url.hostname.includes("tile.openstreetmap.org") ||
    url.hostname.includes("basemaps.cartocdn.com") ||
    url.hostname.includes("arcgisonline.com") ||
    (url.pathname.endsWith(".png") &&
      (url.pathname.includes("/tile/") || url.pathname.includes("/osm/")));

  if (isMapTile) {
    event.respondWith(
      caches.open(MAP_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          fetch(request)
            .then((networkRes) => {
              if (networkRes.status === 200) {
                cache.put(request, networkRes.clone());
              }
            })
            .catch(() => {});
          return cached;
        }

        try {
          const networkRes = await fetch(request);
          if (networkRes.status === 200) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch {
          return new Response("", { status: 200, headers: { "Content-Type": "image/png" } });
        }
      }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Versioned static assets (JS/CSS/images/fonts) — strictly validate MIME before caching
  // so a 200 HTML soft-404 or stale error response can never poison CSS/JS caches.
  if (
    request.destination === "image" ||
    request.destination === "font" ||
    request.destination === "script" ||
    request.destination === "style"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (response.ok) {
                const ct = (response.headers.get("content-type") || "").toLowerCase();
                const validType =
                  (request.destination === "style" && ct.includes("text/css")) ||
                  (request.destination === "script" && (ct.includes("javascript") || ct.includes("ecmascript"))) ||
                  (request.destination === "image" && ct.startsWith("image/")) ||
                  (request.destination === "font" && (ct.includes("font") || ct.includes("octet-stream")));
                if (validType) {
                  const copy = response.clone();
                  caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                }
              }
              return response;
            })
            .catch(() => caches.match(request).then((fallback) => fallback || Response.error())),
      ),
    );
  }
});
