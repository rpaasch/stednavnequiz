// Offline-cache af app-skallen. Strategi:
//  - App-skal (HTML/JS/CSS/manifest): NETWORK-FIRST — altid frisk kode når man er
//    online, så man aldrig sidder fast i en gammel cachet version. Falder tilbage
//    til cache offline.
//  - Data (.json) og ikoner: CACHE-FIRST — de er store/stabile og skal være hurtige.
const CACHE = "stednavnequiz-v6";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./src/app.js",
  "./src/quiz.js",
  "./data/places_seed.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cachePut(request, response) {
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;

  const cacheFirst = url.pathname.endsWith(".json") || url.pathname.includes("/icons/");
  if (cacheFirst) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            cachePut(request, res);
            return res;
          })
      )
    );
  } else {
    // Network-first for app-skallen.
    event.respondWith(
      fetch(request)
        .then((res) => {
          cachePut(request, res);
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match("./index.html")))
    );
  }
});
