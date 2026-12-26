"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { app } from "@/lib/firebase";
import type { Device } from "@/lib/server/push";

// Price alerts on this device: asks for permission, gets the browser's push address from Firebase
// Cloud Messaging and keeps it with the owner's data, where the daily check finds it.

export type DeviceDoc = Device & { id: string };
export interface DevicesApi {
  load(): Promise<DeviceDoc[]>;
  save(d: DeviceDoc): Promise<void>;
  remove(id: string): Promise<void>;
  test(id: string): Promise<void>;
}
/** "blocked": notifications are turned off for the site in the browser, which only the person can undo */
export type PushState = "loading" | "unsupported" | "blocked" | "off" | "on";

const KEY = "ccs-alerts-device";
const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const remember = (id: string | null) => { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

const hash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
/** "Chrome on Android" */
function deviceName() {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux|CrOS/.test(ua) ? "Linux" : "a device";
  return `${/SamsungBrowser/.test(ua) ? "Samsung Internet" : /Edg/.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "A browser"} on ${os}`;
}

async function messaging() {
  const m = await import("firebase/messaging");
  if (!app || !(await m.isSupported())) return null;
  return { ...m, it: m.getMessaging(app) };
}
async function address() {
  const m = await messaging();
  if (!m) throw new Error("unsupported");
  await navigator.serviceWorker.register(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/sw.js`, { updateViaCache: "none" });
  return m.getToken(m.it, { serviceWorkerRegistration: await navigator.serviceWorker.ready });
}

export function usePush(api: DevicesApi | null) {
  const [state, setState] = useState<PushState>("loading"), [devices, setDevices] = useState<DeviceDoc[]>([]), [me, setMe] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null);
  const known = useRef<DeviceDoc[]>([]);
  const keep = (l: DeviceDoc[]) => { known.current = l; setDevices(l); };

  /** Save this browser's address. It can change over time, so the one kept before goes. */
  const register = useCallback(async () => {
    const token = await address(), id = await hash(token), was = remembered();
    const have = known.current.find(d => d.id === id), d = have ?? { id, token, name: deviceName(), at: new Date().toISOString() };
    if (!have) await api!.save(d);
    if (was && was !== id && known.current.some(x => x.id === was)) await api!.remove(was);
    remember(id); setMe(id);
    keep([...known.current.filter(x => x.id !== id && x.id !== was), d]);
    setState("on");
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let gone = false;
    void (async () => {
      const list = await api.load().catch(() => null);
      if (gone) return;
      if (list) keep(list);
      if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) || !(await messaging().catch(() => null))) { if (!gone) setState("unsupported"); return; }
      if (gone) return;
      if (Notification.permission === "denied") return setState("blocked");
      const id = remembered();
      if (Notification.permission !== "granted" || !id || !list?.some(d => d.id === id)) return setState("off");
      setMe(id); setState("on");
      await register().catch(() => { /* the address kept before still counts */ });
    })();
    return () => { gone = true; };
  }, [api, register]);

  const run = async (job: () => Promise<void>, wrong: string) => {
    setBusy(true); setError(null); setSaid(null);
    try { await job(); } catch (e) { setError(e instanceof Error && e.name === "Error" && e.message.endsWith(".") ? e.message : wrong); }
    setBusy(false);
  };
  const turnOn = () => run(async () => {
    const p = await Notification.requestPermission();
    if (p !== "granted") { setState(p === "denied" ? "blocked" : "off"); return; }
    await register();
  }, "Alerts couldn't be turned on. Check your connection and try again.");
  /** Turn alerts off here, or on another device */
  const turnOff = (id: string) => run(async () => {
    await api!.remove(id);
    keep(known.current.filter(d => d.id !== id));
    if (id !== me) return;
    remember(null); setMe(null); setState("off");
    const m = await messaging();
    if (m) await m.deleteToken(m.it).catch(() => { /* nothing is sent to it anymore anyway */ });
  }, "Alerts couldn't be turned off. Try again.");
  const test = () => run(async () => { await api!.test(me!); setSaid("Sent. It should show up within a few seconds."); }, "The test alert couldn't be sent. Try again in a minute.");

  return { state, devices, me, busy, error, said, turnOn, turnOff, test };
}
