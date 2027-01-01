/* PolyTrack service worker.
 *
 * Page navigations stay network-first (no-store) so a new deploy appears at
 * once. Versioned static files (?v=...) are cache-first keyed by the full URL
 * including the version string, so a version bump fetches the new file and an
 * unchanged file comes from the cache even offline. Unversioned static assets
 * (images, audio, wasm, models, track files) use stale-while-revalidate: the
 * cached copy answers at once and the fresh copy replaces it in the background.
 */
const CACHE_PREFIX = "polytrack-static-";
const CACHE_NAME = CACHE_PREFIX + "v10";

const STATIC_EXT =
  /\.(?:js|mjs|css|wasm|glb|gltf|bin|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|mp3|ogg|wav|webm|mp4|json|track|map)$/i;

self.addEventListener("install", function (event) {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter(function (key) {
          return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
        }).map(function (key) {
          return caches.delete(key);
        })
      );
      await self.clients.claim();
    })()
  );
});

function isCacheableStatic(request, url) {
  if (request.method !== "GET") return false;
  if (url.origin !== self.location.origin) return false;
  if (request.headers.has("range")) return false;
  const path = url.pathname;
  if (path.endsWith("/sw.js") || path.endsWith("/sw-register.js")) return false;
  if (path.indexOf("/api/") !== -1) return false;
  if (path.endsWith("/") || path.endsWith(".html")) return false;
  return STATIC_EXT.test(path);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.status === 200) {
    cache.put(request, response.clone()).catch(function () {});
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(function (response) {
      if (response && response.ok && response.status === 200) {
        cache.put(request, response.clone()).catch(function () {});
      }
      return response;
    })
    .catch(function () {
      return null;
    });
  if (cached) return cached;
  const response = await network;
  if (response) return response;
  return fetch(request);
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(function () {
        return fetch(request);
      })
    );
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  if (!isCacheableStatic(request, url)) return;

  if (url.searchParams.has("v")) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
