/* Modern Music Player — service worker.
   Strategy (v5, Android perf):
   - Hashed assets (assets/app-*.js|css): cache-first. The hash changes on
     every deploy, so cache-first can never serve a stale build — and
     repeat opens skip the network entirely instead of re-downloading
     ~370KB of JS/CSS on a slow connection.
   - Navigations/HTML: network-first with a 2.5s timeout, cache fallback,
     so a fresh deploy is picked up but a slow network never blocks boot.
   - Images/icons: stale-while-revalidate.
   - Audio and cross-origin APIs/streams are never intercepted. */

const CACHE_VERSION = "v5-perf";
const CACHE_NAME = `music-player-${CACHE_VERSION}`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./data.json",
  "./icons/logo.svg",
  "./img/toonel2.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        // Cache entries one by one so a single missing file can't
        // abort the whole install.
        Promise.allSettled(APP_SHELL.map((url) => cache.add(url)))
      )
      .then(() => self.skipWaiting())
  );
});

// The page asks a waiting worker to take over immediately so a fresh
// deploy reaches Android/PWA users instead of sitting behind the old one.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isAudioRequest(request, url) {
  return (
    request.destination === "audio" ||
    url.pathname.includes("/music/") ||
    /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(url.pathname)
  );
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    });
  if (!cached) return network;
  // Slow network must not block boot when we already have the shell.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 2500));
  return Promise.race([network.catch(() => cached), timeout]);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never touch cross-origin traffic (Audius / iTunes APIs and streams).
  if (url.origin !== self.location.origin) return;

  // Never touch audio: streaming and Range/seek requests go straight
  // to the network, exactly as without a service worker.
  if (isAudioRequest(request, url) || request.headers.has("range")) return;

  if (request.destination === "image") {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Hashed build assets are immutable: cache-first, zero network on
  // repeat opens.
  if (url.pathname.includes("/assets/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Navigations, HTML, manifest and data: freshest first, cache fallback.
  event.respondWith(networkFirst(request));
});
