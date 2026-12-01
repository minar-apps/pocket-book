// Offline cache for Ahmadiyya Pocket Book.
// The page and the search index are fetched from the network first (so updates show at once) and fall back to the cache offline.
// Answer texts and scans are served from the cache first. Bump VERSION when publishing new data —
// and keep it in step with APP_VERSION in index.html: the page registers
// this worker as sw.js?v=<APP_VERSION> because the preview host caches
// plain sw.js stale (it served pb-v7 after pb-v8 was pushed) while a ?v=
// URL is served fresh. A stale plain sw.js pinned the old worker and its
// old cached index.html/data, which is how pre-clean data kept reappearing
// live after the data was fixed.
const VERSION = "pb-v11";
const SHELL = ["./", "index.html", "data/index.json", "manifest.json", "icon-180.png", "icon-192.png", "icon-512.png",
  "guide/index.html", "guide/img/home.jpg", "guide/img/search.jpg", "guide/img/filter.jpg", "guide/img/topic.jpg", "guide/img/card.jpg", "guide/img/refs.jpg", "guide/img/scans.jpg", "guide/img/study.jpg", "guide/img/more.jpg"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  const own = url.origin === location.origin;
  if (!own && !/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return;
  const fresh = own && (e.request.mode === "navigate" || /\/(index\.html|sw\.js|data\/index\.json)$/.test(url.pathname) || url.pathname.endsWith("/"));
  // NOTE: cache lookups are exact-match (no ignoreSearch). The old
  // ignoreSearch:true made a cache-busted URL (?v=...) match the unversioned
  // cached entry, so a new preview served stale index.html/index.json —
  // that is how pre-clean data with Squarespace JS kept reappearing after
  // the data was fixed. A versioned request that misses the cache now goes
  // to the network instead of returning stale data.
  e.respondWith(caches.open(VERSION).then(async c => {
    if (fresh) {
      try { const r = await fetch(e.request, { cache: "no-cache" }); if (r.ok) c.put(e.request, r.clone()); return r; }
      catch { return (await c.match(e.request)) || Response.error(); }
    }
    const hit = await c.match(e.request);
    if (hit) return hit;
    const r = await fetch(e.request); if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r;
  }));
});
