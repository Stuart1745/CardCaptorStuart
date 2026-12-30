// Shows the site's notifications (want list prices) and opens the page they are about. Also keeps the
// few pages that work without a connection (lib/offline.ts), once one of them asks it to. The site is
// always asked first, so a kept page is only seen when the site can't be reached.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

const PAGES = ["/collection", "/collection/put-away", "/collection/trade", "/life"], CACHE = "ccs-pages-1", ANY = { ignoreSearch: true, ignoreVary: true };
/** The files a page is made of. The names of those under /_next/static change whenever they do. */
const filesOf = html => html.match(/\/(?:_next\/static|brand|icons)\/[^"'\\\s)<>&]+/g) ?? [];

/** Keep the pages as they are now, with their files. The pages go in last, so what is kept always fits together. */
async function keepPages() {
  const pages = await Promise.all(PAGES.map(async p => {
    const res = await fetch(p, { cache: "no-cache" });
    if (!res.ok || res.redirected) throw new Error(`${p}: ${res.status}`);
    return { p, res, html: await res.clone().text() };
  }));
  const cache = await caches.open(CACHE), files = new Set(pages.flatMap(({ html }) => filesOf(html)));
  const was = await Promise.all(PAGES.map(async p => (await cache.match(p, ANY))?.text()));
  await Promise.all([...files].map(async f => { if (!(await cache.match(f, { ignoreVary: true }))) await cache.add(f); }));
  await Promise.all(pages.map(({ p, res }) => cache.put(p, res)));
  // The site changed: let go of the old files
  if (pages.some(({ html }, i) => was[i] !== undefined && was[i] !== html))
    for (const r of await cache.keys()) { const u = new URL(r.url); if (!PAGES.includes(u.pathname) && !files.has(u.pathname + u.search)) await cache.delete(r); }
}
self.addEventListener("message", e => { if (e.data === "keep pages") e.waitUntil(keepPages().catch(() => { /* what was kept before stays */ })); });

const OFFLINE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No connection · Cardcaptor Stuart</title>
<style>body{font:1rem/1.6 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;background:#fff8fb;color:#3a1428}a{color:#a3195b;display:block;padding:.6rem 0;font-weight:600}@media(prefers-color-scheme:dark){body{background:#2d111f;color:#fdeef5}a{color:#ff9cc8}}</style>
<h1>No connection</h1><p>This page needs one. These work without it:</p><a href="/collection">Your collection</a><a href="/collection/put-away">Put away</a><a href="/collection/trade">Trade</a><a href="/life">Life counter</a><p><a href="">Try this page again</a></p></html>`;

async function page(request, path) {
  const kept = PAGES.includes(path) ? await caches.match(path, ANY) : undefined;
  try {
    // A connection that hardly works is no better than none, if there is a page to show instead
    return await (kept ? Promise.race([fetch(request), new Promise((_, no) => setTimeout(no, 6000))]) : fetch(request));
  } catch { return kept ?? new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }); }
}
async function file(request, forever) {
  const kept = await caches.match(request, { ignoreVary: true });
  if (kept && forever) return kept;
  try {
    const res = await fetch(request);
    // Parts of a page that load later are kept too, but only where pages are kept at all
    if (forever && res.ok && (await caches.has(CACHE))) { const copy = res.clone(); void caches.open(CACHE).then(c => c.put(request, copy)).catch(() => {}); }
    return res;
  } catch (e) { if (kept) return kept; throw e; }
}
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(file(e.request, true));
  else if (/^\/(brand|icons)\//.test(url.pathname)) e.respondWith(file(e.request, false));
  // Signing in and letting apps in are left alone
  else if (e.request.mode === "navigate" && !/^\/(oauth|auth|login|api|mcp|__|\.well-known)(\/|$)/.test(url.pathname)) e.respondWith(page(e.request, url.pathname));
});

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
