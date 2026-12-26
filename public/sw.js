// Shows the site's notifications (want list prices) and opens the page they are about.
// It keeps nothing and handles no page loads, so it can't serve an old version of the site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let n = {};
  try { n = e.data.json().data ?? {}; } catch { /* shown without its words */ }
  e.waitUntil(self.registration.showNotification(n.title || "Cardcaptor Stuart", {
    body: n.body || "", tag: n.tag || undefined, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { url: n.url || "/" },
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window" })).find(c => new URL(c.url).pathname === url.pathname);
    return open ? open.focus() : self.clients.openWindow(url.href);
  })());
});
