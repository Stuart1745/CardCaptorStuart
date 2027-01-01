"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { packCards, unpackCards, type Brew, type BrewCard } from "@/lib/brew";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import type { BrewApi } from "./useBrewApi";

/** A deck as this browser keeps it. `due`: a change that may not have reached the site. */
interface Kept extends Omit<Brew, "cards"> { cards: string; due?: boolean }
const place = (id: string) => `brew-${id}`;
export const keepBrew = (b: Brew, due = false) => keepLast(place(b.id), { ...b, cards: packCards(b.cards), due } satisfies Kept);
const kept = (id: string): (Brew & { due?: boolean }) | null => { const k = lastSeen<Kept>(place(id)); return k?.id === id ? { ...k, cards: unpackCards(k.cards) } : null; };
export const dropBrew = (id: string) => { try { localStorage.removeItem(`ccs-last-${place(id)}`); } catch { /* private mode */ } };

const WAIT = 700, PAST = 40;
/**
 * A deck being built. It opens as this browser last had it, each change shows at once and is saved a moment
 * later, and a change made without a connection is saved the next time the deck is opened with one.
 */
export function useBrew(api: BrewApi, id: string) {
  const [brew, setBrew] = useState<Brew | null>(() => kept(id)), [step, setStep] = useState<"loading" | "ready" | "gone" | "failed">("loading");
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved"), [past, setPast] = useState<{ cards: BrewCard[]; said: string }[]>([]);
  const now = useRef(brew), timer = useRef<ReturnType<typeof setTimeout>>(undefined), due = useRef(false);

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const b = now.current;
    if (!due.current || !b) return;
    setState("saving");
    try { await api.brews.save(b); if (now.current === b) { due.current = false; keepBrew(b); setState("saved"); } }
    catch { setState("failed"); }
  }, [api]);

  const load = useCallback(async () => {
    try {
      const there = await api.brews.one(id), here = kept(id);
      if (due.current) return;
      if (here?.due && (!there || here.at > there.at)) { now.current = here; setBrew(here); due.current = true; setStep("ready"); return void send(); }
      if (!there) { setStep("gone"); return; }
      if (there.at !== now.current?.at) { now.current = there; setBrew(there); setPast([]); keepBrew(there); }
      setStep("ready");
    } catch { setStep(now.current ? "ready" : "failed"); }
  }, [api, id, send]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the answer is in
    void load();
    // Changed on the phone, then opened here again
    const seen = () => { if (document.visibilityState === "visible") { if (due.current) void send(); else void load(); } else void send(); }, back = () => void send();
    document.addEventListener("visibilitychange", seen); window.addEventListener("online", back);
    return () => { document.removeEventListener("visibilitychange", seen); window.removeEventListener("online", back); void send(); };
  }, [load, send]);

  const put = useCallback((b: Brew) => {
    now.current = { ...b, at: new Date().toISOString() }; due.current = true;
    setBrew(now.current); keepBrew(now.current, true);
    clearTimeout(timer.current); timer.current = setTimeout(() => void send(), WAIT);
  }, [send]);
  /** Change the cards. `said` is what Undo would take back. */
  const change = useCallback((cards: BrewCard[], said: string) => {
    const b = now.current;
    if (!b || cards === b.cards) return;
    setPast(p => [...p.slice(1 - PAST), { cards: b.cards, said }]);
    put({ ...b, cards });
  }, [put]);
  const edit = useCallback((e: Partial<Pick<Brew, "name" | "format" | "deckId" | "synced" | "stay" | "skip" | "themes" | "aim">>) => { if (now.current) put({ ...now.current, ...e }); }, [put]);
  const undo = useCallback(() => { const l = past.at(-1); if (l && now.current) { setPast(past.slice(0, -1)); put({ ...now.current, cards: l.cards }); } }, [past, put]);
  return { brew, step, state, change, edit, undo, last: past.at(-1)?.said ?? null, save: send, again: load };
}
export type BrewStore = ReturnType<typeof useBrew>;
