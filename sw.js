// Offline shell for Dossier. News and markets always come from the network.
const CACHE = "dossier-v44";
const SHELL = ["/", "/index.html", "/assets/style.css", "/assets/app.js", "/assets/profile.js", "/assets/prompts.js",
  "/assets/providers.js", "/assets/desks.js", "/assets/roles.js", "/assets/lab.js", "/assets/watch.js",
  "/assets/companies.js", "/assets/cluster.js", "/assets/bets.js", "/assets/learn.js", "/manifest.webmanifest"];

self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || (u.pathname.startsWith("/api/") && u.pathname !== "/api/icon")) return;
  // Network first so updates land immediately; fall back to the cached shell offline.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === "navigate" ? caches.match("/index.html") : Response.error()))));
});
