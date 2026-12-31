const CACHE = "goalharvest-v48";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./src/app.js",
  "./src/model.js",
  "./src/helpers.js",
  "./src/view.js",
  "./src/forms.js",
  "./src/sync.js",
  "./src/task-sort.js",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./manifest.webmanifest",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  url.search = "";
  url.hash = "";
  const isAsset = ASSETS.some(
    (asset) => new URL(asset, self.location.href).href === url.href,
  );
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    isAsset
  )
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match(event.request)),
    );
});
