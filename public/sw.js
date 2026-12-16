/* Intervolt ECMS service worker: shows notifications and keeps the number on the app icon up to date. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

function setBadge(n) {
  try {
    if (!self.navigator || !self.navigator.setAppBadge) return Promise.resolve();
    return n > 0 ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge();
  } catch (_) {
    return Promise.resolve();
  }
}

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: e.data ? e.data.text() : "Intervolt" }; }
  const title = d.title || "Intervolt";
  e.waitUntil(Promise.all([
    setBadge(Number(d.badge) || 0),
    self.registration.showNotification(title, {
      body: d.body || "",
      tag: d.tag || undefined,
      renotify: !!d.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { link: d.link || "/notifications" },
    }),
  ]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.link) || "/notifications", self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) {
        await c.focus();
        if ("navigate" in c) await c.navigate(url).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});

/* The page tells us the latest count (after reading notifications). */
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "badge") e.waitUntil(setBadge(Number(e.data.count) || 0));
});
