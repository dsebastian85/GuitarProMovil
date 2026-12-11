// Service worker: uso sin conexión y actualizaciones sin mezclar versiones.
//
// Cada versión se descarga COMPLETA en su propia caché y la app se sirve siempre
// de una sola caché, así nunca conviven archivos de dos versiones. La nueva queda
// en espera hasta que el usuario pulsa "Actualizar" (js/app.js) o cierra la app.
// Las canciones no pasan por aquí: viven en el almacenamiento privado (OPFS).

// La pone sola .githooks/pre-commit a partir del contenido de los archivos. Si no
// cambia, los móviles no se enteran de que hay una versión nueva.
const VERSION = "fcb304d1f3";

const PREFIX = "guitarpro-app-";
const CACHE = PREFIX + VERSION;
const SHELL = [
  "index.html", "manifest.webmanifest", "css/app.css",
  "js/app.js", "js/player.js", "js/storage.js", "js/chords.js", "js/metronome.js", "js/ui.js",
  "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(async (path) => {
      // "reload" y ?v= evitan las copias antiguas del navegador y de GitHub Pages
      const res = await fetch(`${path}?v=${VERSION}`, { cache: "reload" });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);   // se reintentará
      await cache.put(path, res);
    }));
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data === "actualizar") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req.mode === "navigate" ? "index.html" : req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
