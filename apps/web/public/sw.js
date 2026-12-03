/* OrthoPlan Vet — service worker minimal (PWA installable, consultation hors ligne de l'interface).
 * - Fichiers statiques versionnés de Next (/_next/static) : cache d'abord (immuables).
 * - Navigations : réseau d'abord, repli sur la dernière copie en cache.
 * - Jamais mis en cache : /api, Supabase, tout autre domaine, toute requête non GET.
 * Aucune donnée de santé n'est mise en cache ici : en mode démonstration, elles vivent dans
 * IndexedDB ; en mode Supabase, les URL signées passent par un autre domaine.
 */
const CACHE = "op-shell-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          return (await cache.match(req)) ?? (await cache.match("/")) ?? Response.error();
        }
      })(),
    );
  }
});
