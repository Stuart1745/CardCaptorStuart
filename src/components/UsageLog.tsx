"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { doc, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { db } from "@/lib/firebase";
import { startUsage, track, type UsageBatch } from "@/lib/usage";

/** Records how the owner uses the site (lib/usage.ts). Does nothing for anyone else. */
export function UsageLog() {
  const { user } = useAuth();
  const uid = isAdminUser(user) ? user!.uid : null;
  if (!db || !uid) return null;
  return <Recorder key={uid} save={({ id, ...batch }) => setDoc(doc(db!, "users", uid, "usage", id), batch)} />;
}

/** Pages that show friends' names, sign-up links or app keys: what is tapped there isn't named */
const quiet = (path: string) => /^\/(events|connect|oauth|auth|login|life|decks\/(games|shared))(\/|$)/.test(path);
const pageName = (path: string) => path.replace(/^\/(events|auth|oauth|trades|decks\/shared)\/.+/, "/$1/…");
const short = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim().slice(0, 60) || undefined;
/* Elsewhere, data-quiet on an element keeps what it says out of the log */
/** What an element is, by its tag and first classes: never what it says */
const named = (n: Node | null) => { const el = n instanceof Element ? n : n?.parentElement; return el ? [el.tagName.toLowerCase(), ...[...el.classList].slice(0, 6)].join(".").slice(0, 120) : "gone"; };
const vital = (m: { name: string; value: number; rating: string; navigationURL?: string }) => track("vital", {
  // A page's numbers are given when it is left, by when the address has changed: they say themselves whose they are
  on: pageName(new URL(m.navigationURL || location.href, location.href).pathname), name: m.name, value: Math.round(m.value * 1000) / 1000, rating: m.rating });

export function Recorder({ save }: { save: (batch: UsageBatch) => Promise<void> }) {
  const path = usePathname(), first = useRef(save);
  useEffect(() => {
    const stop = startUsage(b => first.current(b)), off = new AbortController(), on = { signal: off.signal, capture: true };
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
    track("open", {
      built: process.env.SITE_BUILT, agent: nav.userAgent, cores: nav.hardwareConcurrency, memory: nav.deviceMemory, net: nav.connection?.effectiveType,
      width: innerWidth, height: innerHeight, dpr: devicePixelRatio, app: matchMedia("(display-mode: standalone)").matches, dark: document.documentElement.classList.contains("dark"),
    });
    const where = () => pageName(location.pathname);
    document.addEventListener("click", e => {
      const el = e.target instanceof Element ? e.target.closest("button,a,summary,[role=button]") : null;
      if (el) track("tap", { on: where(), kind: el.tagName.toLowerCase(), label: quiet(location.pathname) || el.closest("[data-quiet]") ? undefined : short(el.getAttribute("aria-label") ?? el.textContent) });
    }, on);
    // Which field was used, never what was typed into it
    document.addEventListener("change", e => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || quiet(location.pathname)) return;
      track("field", { on: where(), label: short(el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? el.getAttribute("placeholder")), to: el instanceof HTMLSelectElement ? short(el.selectedOptions[0]?.textContent) : el.type === "checkbox" ? (el as HTMLInputElement).checked : undefined });
    }, on);
    const wrong = (e: unknown) => track("error", { on: where(), message: (e instanceof Error ? e.message : String(e)).slice(0, 300), stack: e instanceof Error ? e.stack?.slice(0, 1200) : undefined });
    window.addEventListener("error", e => { if (e.error || e.message) wrong(e.error ?? e.message); }, { signal: off.signal });
    window.addEventListener("unhandledrejection", e => wrong(e.reason), { signal: off.signal });
    document.addEventListener("visibilitychange", () => track(document.hidden ? "away" : "back", { on: where() }), { signal: off.signal, capture: true });
    // Requests to the site's own API and to Scryfall's card search: how long, and whether they worked
    const calls = new PerformanceObserver(list => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        const u = new URL(e.name), own = u.origin === location.origin && u.pathname.startsWith("/api/");
        if (own || u.host === "api.scryfall.com") track("request", { on: where(), to: own ? u.pathname.split("/").slice(0, 3).join("/") : `scryfall ${u.pathname.split("/").slice(1, 3).join("/")}`, ms: Math.round(e.duration), status: e.responseStatus || undefined });
      }
    });
    calls.observe({ type: "resource", buffered: true });
    // The page moving by itself (not after a tap), and what moved, topmost first
    type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[] };
    const jumps = new PerformanceObserver(list => {
      for (const e of list.getEntries() as Shift[]) {
        if (e.hadRecentInput || e.value < 0.01) continue;
        const moved = [...(e.sources ?? [])].sort((a, b) => a.previousRect.top - b.previousRect.top);
        track("jump", { on: where(), value: Math.round(e.value * 1000) / 1000, after: Math.round(e.startTime), moved: moved.slice(0, 3).map(s => `${named(s.node)} ${Math.round(s.previousRect.top)}>${Math.round(s.currentRect.top)}`) });
      }
    });
    try { jumps.observe({ type: "layout-shift", buffered: true }); } catch { /* not measured by this browser */ }
    return () => { off.abort(); calls.disconnect(); jumps.disconnect(); stop(); };
  }, []);
  useEffect(() => { track("page", { on: pageName(path) }); }, [path]);
  useReportWebVitals(vital);
  return null;
}
