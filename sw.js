/* Modern Music Player — service worker.
   Strategy:
   - App shell (HTML, hashed React JS/CSS in assets/, manifest, data):
     network-first, cache fallback,
     so a fresh deploy is picked up immediately and nobody is stuck on an
     old version; the cache only serves when offline.
   - Images/icons: stale-while-revalidate.
   - Audio files and cross-origin requests (Audius / iTunes streams and
     APIs) are never intercepted, so playback and Range requests behave
     exactly as they do without a service worker. */

const CACHE_VERSION = "v4-react";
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
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = await cache.match("./index.html");
      if (shell) return shell;
    }
    throw error;
  }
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

  // Navigations, HTML/CSS/JS, manifest and data: freshest first.
  event.respondWith(networkFirst(request));
});
