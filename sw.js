const prefix = "vhd-voice-shell-";
const cacheName = prefix + "v2.14";
const scope = self.registration.scope;
const files = [
  "./", "./index.html", "./field.css?v=2.14", "./unified.mjs?v=2.14", "./asset-catalog.mjs?v=2.8.2",
  "./catalog-search.mjs?v=2.8.1",
  "./swipe-actions.mjs?v=2.10",
  "./report.mjs?v=2.13", "./report-pdf.mjs?v=2.13", "./report.css?v=2.13",
  "./lib/jspdf.umd.min.js", "./lib/jspdf.plugin.autotable.min.js",
  "./lib/vhd-report-sans-regular.ttf", "./lib/vhd-report-sans-bold.ttf",
  "./unified-data.mjs", "./field-import.mjs", "./commands.mjs?v=2.2", "./manifest.webmanifest",
  "./assets/icon-180.png", "./assets/icon-192.png", "./assets/icon-512.png",
];
const shell = new Set(files.map(path => new URL(path, scope).href));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(path => new Request(new URL(path, scope), { cache: "reload" })))
  ).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !shell.has(request.url)) return;
  const cache = caches.open(cacheName);
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await cache).match(request)));
  } else {
    event.respondWith(cache.then(async store => (await store.match(request)) ?? fetch(request)));
  }
});
