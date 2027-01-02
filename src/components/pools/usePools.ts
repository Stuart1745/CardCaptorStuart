"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { packCards, unpackCards } from "@/lib/brew";
import { db } from "@/lib/firebase";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import type { Pool } from "@/lib/pools";

type Kept = Omit<Pool, "cards"> & { cards: string; due?: boolean };
const pack = (p: Pool): Kept => JSON.parse(JSON.stringify({ ...p, cards: packCards(p.cards) }));
const unpack = (k: Kept): Pool => { const p = { ...k, cards: unpackCards(k.cards) }; delete p.due; return p; };
const place = (id: string) => `pool-${id}`;
export const keepPool = (p: Pool, due = false) => keepLast(place(p.id), { ...pack(p), due });
const kept = (id: string): Kept | null => { const k = lastSeen<Kept>(place(id)); return k?.id === id ? k : null; };
export const dropPool = (id: string) => { try { localStorage.removeItem(`ccs-last-${place(id)}`); } catch { /* private mode */ } };

export interface PoolsApi { load(): Promise<Pool[]>; one(id: string): Promise<Pool | null>; save(p: Pool): Promise<void>; remove(id: string): Promise<void>; /** A photo of a mat with what was read on it, to make the reading better */ photo(jpeg: Uint8Array, about: object): Promise<void> }
/** A document holds a little under 1 MB */
const PART = 900_000;
export function usePoolsApi(): PoolsApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => {
    if (!user || !admin || !db) return null;
    const all = collection(db, "users", user.uid, "pools"), at = (id: string) => doc(db!, "users", user.uid, "pools", id);
    return {
      load: async () => (await getDocs(all)).docs.map(d => unpack({ ...d.data() as Kept, id: d.id })).sort((a, b) => b.on.localeCompare(a.on) || b.made.localeCompare(a.made)),
      one: async id => { const d = await getDoc(at(id)); return d.exists() ? unpack({ ...d.data() as Kept, id }) : null; },
      save: p => setDoc(at(p.id), pack(p)), remove: id => deleteDoc(at(id)),
      photo: async (jpeg, about) => {
        const key = new Date().toISOString().replace(/[:.]/g, "-"), put = (id: string, v: object) => setDoc(doc(db!, "users", user.uid, "matPhotos", id), v), parts = Math.ceil(jpeg.length / PART);
        for (let i = 0; i < parts; i++) await put(`${key}_${i}`, { part: i, of: key, data: Bytes.fromUint8Array(jpeg.slice(i * PART, (i + 1) * PART)) });
        // Last, so that one that is there is whole
        await put(key, { at: new Date().toISOString(), parts, about: JSON.stringify(about) });
      },
    };
  }, [user, admin]);
}

const WAIT = 700, PAST = 60;
/** A pool, as this browser last had it at once. Stores have poor signal, so a change is kept here and sent when it can be. */
export function usePool(api: PoolsApi, id: string) {
  const [pool, setPool] = useState<Pool | null>(() => { const k = kept(id); return k && unpack(k); }), [step, setStep] = useState<"loading" | "ready" | "gone" | "failed">("loading");
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved"), [past, setPast] = useState<{ pool: Pool; said: string }[]>([]);
  const now = useRef(pool), due = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const p = now.current;
    if (!due.current || !p) return;
    setState("saving");
    try { await api.save(p); if (now.current === p) { due.current = false; keepPool(p); setState("saved"); } } catch { setState("failed"); }
  }, [api]);
  const load = useCallback(async () => {
    try {
      const there = await api.one(id), here = kept(id);
      if (due.current) return;
      if (here?.due && (!there || here.at > there.at)) { now.current = unpack(here); setPool(now.current); due.current = true; setStep("ready"); return void send(); }
      if (!there) return setStep("gone");
      if (there.at !== now.current?.at) { now.current = there; setPool(there); setPast([]); keepPool(there); }
      setStep("ready");
    } catch { if (kept(id)?.due) due.current = true; setStep(now.current ? "ready" : "failed"); }
  }, [api, id, send]);
  useEffect(() => {
    void load();
    const seen = () => { if (document.visibilityState === "visible" && !due.current) void load(); else void send(); }, back = () => void send();
    document.addEventListener("visibilitychange", seen); window.addEventListener("online", back);
    return () => { document.removeEventListener("visibilitychange", seen); window.removeEventListener("online", back); void send(); };
  }, [load, send]);
  const put = useCallback((p: Pool) => {
    now.current = { ...p, at: new Date().toISOString() }; due.current = true; setPool(now.current); keepPool(now.current, true);
    clearTimeout(timer.current); timer.current = setTimeout(() => void send(), WAIT);
  }, [send]);
  /** `said`: what Undo takes back. Left out, it can't be undone. */
  const change = useCallback((v: Partial<Pool> | ((p: Pool) => Partial<Pool>), said?: string) => {
    const p = now.current; if (!p) return;
    if (said) setPast(l => [...l.slice(1 - PAST), { pool: p, said }]);
    put({ ...p, ...(typeof v === "function" ? v(p) : v) });
  }, [put]);
  const undo = useCallback(() => { const l = past.at(-1), p = now.current; if (l && p) { setPast(past.slice(0, -1)); put({ ...p, cards: l.pool.cards, basics: l.pool.basics, deck: l.pool.deck, rounds: l.pool.rounds }); } }, [past, put]);
  return { pool, step, state, change, undo, last: past.at(-1)?.said ?? null, save: send, again: load };
}
