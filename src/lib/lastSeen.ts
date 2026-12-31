"use client";

import { useEffect, useLayoutEffect } from "react";

// What a page showed last time in this browser, so that it opens with everything in its place and is
// brought up to date there, instead of pushing the page about as each piece arrives.

const KEY = "ccs-last-";
/** The Play Box page's own, older than the rest */
export const LAST_BOXES = "ccs-play-box-v1";

export function lastSeen<T>(name: string): T | null {
  try { return JSON.parse(localStorage.getItem(name === LAST_BOXES ? name : KEY + name) ?? "null"); } catch { return null; }
}
export function keepLast(name: string, value: unknown) {
  try { localStorage.setItem(name === LAST_BOXES ? name : KEY + name, JSON.stringify(value)); } catch { /* full or private: it just opens slower */ }
}
/** Signing out: nothing of the owner's stays in this browser. */
export function forgetLast() {
  try { for (const k of Object.keys(localStorage)) if (k === LAST_BOXES || k.startsWith(KEY)) localStorage.removeItem(k); } catch { /* private mode */ }
}

/** Before the browser paints, for what only this browser knows; on the server there is nothing to do */
export const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
