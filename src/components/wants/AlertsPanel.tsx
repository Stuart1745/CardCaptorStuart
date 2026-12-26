"use client";

import React from "react";
import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { neutralBtn, primaryBtn, quietBtn } from "../formStyles";
import { Problem } from "../collection/ui";
import { usePush, type DevicesApi } from "./usePush";

const SAYS = {
  loading: ["Phone alerts", "Checking this device…"],
  unsupported: ["This browser can't show alerts", "Open this page in Chrome on your phone. On an iPhone, add the site to your home screen first."],
  blocked: ["Alerts are blocked for this site", "Allow notifications for it in your browser's site settings, then reload this page."],
  off: ["Alerts are off on this device", "Turn them on to get a notification the morning a card gets to your price."],
  on: ["Alerts are on for this device", "Prices are checked every morning. You'll get one notification for all the cards that got to your price."],
} as const;

/** Turning price alerts on or off, for this device and the others that have them. */
export function AlertsPanel({ api }: { api: DevicesApi }) {
  const p = usePush(api), [title, text] = SAYS[p.state], others = p.devices.filter(d => d.id !== p.me);
  const Icon = p.state === "on" ? BellRing : p.state === "off" || p.state === "loading" ? Bell : BellOff;
  return (
    <section aria-label="Phone alerts" className="mb-6 p-4 rounded-2xl border border-paper-200 dark:border-paper-800 bg-white dark:bg-paper-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Icon className={`w-5 h-5 shrink-0 ${p.state === "on" ? "text-sakura-700 dark:text-sakura-300" : "text-paper-500 dark:text-paper-400"}`} aria-hidden />
        <div className="flex-1 min-w-0 basis-60" aria-live="polite">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-paper-600 dark:text-paper-300">{p.said ?? text}</p>
        </div>
        {p.state === "off" && <button type="button" onClick={() => void p.turnOn()} disabled={p.busy} className={primaryBtn}>{p.busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Turn on alerts</button>}
        {p.state === "on" && (
          <div className="flex gap-1">
            <button type="button" onClick={() => void p.test()} disabled={p.busy} className={neutralBtn}>{p.busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Send a test</button>
            <button type="button" onClick={() => void p.turnOff(p.me!)} disabled={p.busy} className={quietBtn}>Turn off</button>
          </div>
        )}
      </div>
      {p.error && <div className="mt-3"><Problem>{p.error}</Problem></div>}
      {others.length > 0 && (
        <ul className="mt-3 pt-2 border-t border-paper-100 dark:border-paper-800 text-sm">
          {others.map(d => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4">
              <span>Also on: {d.name}, since {new Date(d.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
              <button type="button" onClick={() => void p.turnOff(d.id)} disabled={p.busy} className={quietBtn}>Turn off there</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
