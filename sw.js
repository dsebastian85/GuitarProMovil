// Service worker: permite abrir la app sin conexión.
//
// Estrategia "primero la red": con conexión siempre se carga la última versión
// publicada (y se guarda en caché); sin conexión se usa la copia guardada.
// Las canciones no pasan por aquí: viven en el almacenamiento privado (OPFS).

const CACHE = "guitarpro-app-v1";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "js/app.js", "js/player.js", "js/storage.js", "js/chords.js", "js/metronome.js", "js/ui.js",
  "icons/icon-192.png", "icons/icon-512.png",
];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/Export/")) return;   // canciones de ejemplo del PC: sin caché
  e.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  // Red lenta o caída: usar la copia guardada; si no la hay, esperar a la red.
  const first = await Promise.race([
    net.catch(() => null),
    new Promise((r) => setTimeout(r, NETWORK_TIMEOUT_MS, null)),
  ]);
  if (first) return first;
  const hit = await cache.match(req, { ignoreSearch: true })
    || (req.mode === "navigate" ? await cache.match("index.html") : null);
  if (hit) return hit;
  try { return await net; } catch { return Response.error(); }
}
