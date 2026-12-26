// The service worker: keeps a copy of the public pages on the visitor's
// phone, so the site still opens on a bad connection.
//
// scripts/prerender.js fills in the two values below at build time and
// writes the result to dist/sw.js.
//
// It only ever keeps the public pages and the files they need. Anything
// from Supabase (logins, prescriptions, orders, stock) goes straight to the
// network and is never stored, because phones and shop computers get shared.
const VERSION = "__VERSION__";
const FILES = __FILES__;

const CACHE = `gptpharm-${VERSION}`;
const OFFLINE = "/offline";
const known = new Set(FILES);

self.addEventListener("install", (event) => {
  // Skip the browser's own cache for pages, so we never store an old one.
  // Files in /assets are named after their contents and can't be stale.
  const requests = FILES.map((file) => new Request(file, { cache: file.startsWith("/assets/") ? "default" : "reload" }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => names.filter((name) => name.startsWith("gptpharm-") && name !== CACHE))
      .then((old) => Promise.all(old.map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") event.respondWith(page(request, url));
  else if (url.pathname.startsWith("/assets/") && known.has(url.pathname)) event.respondWith(asset(request));
});

// Pages always come from the network when there is one, so visitors see
// every update straight away
async function page(request, url) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(CACHE);
    const path = url.pathname.replace(/(.)\/$/, "$1");
    return (known.has(path) && (await cache.match(path))) || cache.match(OFFLINE);
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request.url)) ?? fetch(request);
}
