/*
 * Fowlex's service worker: the app keeps working with little or no signal.
 *
 * - The app's own files (scripts, styles, fonts, icons) never change under the same name, so they
 *   come from the phone once fetched.
 * - Pages come fresh from the farm's server when there's signal, and a copy is kept; with no signal,
 *   the last copy opens instead (or the offline page, for a page never opened on this phone).
 * - The API and anything that saves are never cached: what's recorded offline waits in the app's
 *   own outbox and is sent when the signal is back.
 * - Signing out clears every kept page, so the next person on the phone sees none of them.
 */
const VERSION = "v1";
const STATIC = `fowlex-static-${VERSION}`;
const PAGES = `fowlex-pages-${VERSION}`;
const OFFLINE = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGES)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: "reload" })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") ||
  url.pathname.startsWith("/icons/") ||
  url.pathname === "/icon.png" ||
  url.pathname === "/apple-icon.png" ||
  url.pathname === "/manifest.webmanifest";

/** The page a request is for, without Next's own query (so one copy per page). */
const pageKey = (url) => {
  const u = new URL(url);
  u.searchParams.delete("_rsc");
  return u.toString();
};

/** Keeps a copy (made before the response is handed on) in a cache, the worker kept alive until it's in. */
function keep(event, cacheName, key, copy) {
  const kept = caches
    .open(cacheName)
    .then((c) => c.put(key, copy))
    .catch(() => undefined);
  try {
    event.waitUntil(kept);
  } catch {
    // The event is over: the copy still goes in.
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (isStatic(url)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            // Copied now: once the page has the response, its body is used and can't be copied.
            if (res.ok) keep(event, STATIC, request, res.clone());
            return res;
          }),
      ),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Only real pages are kept: not a redirect to sign in, not an error.
          if (res.ok && !res.redirected) keep(event, PAGES, pageKey(request.url), res.clone());
          return res;
        })
        .catch(() =>
          caches
            .match(pageKey(request.url))
            .then((hit) => hit || caches.match(OFFLINE))
            .then((hit) => hit || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } })),
        ),
    );
  }
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  // Keep the pages people work in, so they open offline even if not visited lately.
  if (data.type === "warm" && Array.isArray(data.paths)) {
    event.waitUntil(
      caches.open(PAGES).then((cache) =>
        Promise.all(
          data.paths.map((path) =>
            fetch(path, { credentials: "same-origin" })
              .then((res) =>
                res.ok && !res.redirected ? cache.put(pageKey(new URL(path, self.location.origin)), res) : null,
              )
              .catch(() => null),
          ),
        ),
      ),
    );
  }
  // Signed out: forget every page kept for this person.
  if (data.type === "clear") event.waitUntil(caches.delete(PAGES));
});

// Phone notifications (Phase 12, src/lib/notify): show what the server sent, and open the page it
// names when tapped, bringing Fowlex forward if it's already open.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Fowlex", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Fowlex", {
      body: data.body || "",
      tag: data.tag || "fowlex",
      renotify: true,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === url.origin);
      if (open) return open.navigate(url.href).then((w) => (w || open).focus());
      return self.clients.openWindow(url.href);
    }),
  );
});
