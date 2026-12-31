"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import type { User } from "firebase/auth";
import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { db } from "@/lib/firebase";
import type { KingdomRows, StoreRates } from "@/lib/storePrices";
import type { PastTrade } from "@/lib/trade";
import type { CostGroup } from "@/lib/scan/groups";
import type { GridDoc, IndexDoc } from "@/lib/priceHistory";
import { CollectionError, type CollectionBinder } from "@/lib/collection";
import { OfflineError, keepPages, keeperFor } from "@/lib/offline";
import type { AppChange } from "./AppChanges";
import type { Backup, BinderDiff } from "@/lib/backups";
import type { TradeShare } from "@/lib/tradeBinder";
import type { CollectionApi, CollectionChange } from "./useCollection";

/** The owner's collection over /api/collection */
export function collectionApi(user: User): CollectionApi {
  const call = async <T,>(body?: unknown, url = "/api/collection", method = "POST"): Promise<T> => {
    const out = () => { throw new OfflineError("Couldn't reach the site. Check your connection and try again."); };
    const token = await user.getIdToken().catch((e: { code?: string }) => { if (e?.code === "auth/network-request-failed") return out(); throw e; });
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method, body: JSON.stringify(body) } : {}),
    }).catch(out);
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (res.ok && data) return data;
    const message = data?.error ?? "Something went wrong. Try again in a minute.";
    throw res.status >= 400 && res.status < 500 ? new CollectionError(message) : new Error(message);
  };
  /** What was recorded and may not have reached the site yet, kept in this browser so that closing the page can't lose it */
  const waitingRoom = <T,>(key: string) => ({
    get: (): T[] => { try { return JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { return []; } },
    set: (l: T[]) => { try { if (l.length) localStorage.setItem(key, JSON.stringify(l)); else localStorage.removeItem(key); } catch { /* private mode */ } },
  });
  const { get: heldTrades, set: holdTrades } = waitingRoom<PastTrade>(`ccs-trades-waiting-${user.uid}`);
  const costsWaiting = waitingRoom<CostGroup>(`ccs-costs-waiting-${user.uid}`), costAt = (id: string) => doc(db!, "users", user.uid, "costGroups", id);
  const sendCost = async ({ id, cards, ...g }: CostGroup) => { await setDoc(costAt(id), { ...g, cards: JSON.stringify(cards) }); costsWaiting.set(costsWaiting.get().filter(h => h.id !== id)); };
  const sendTrade = async ({ id, ...t }: PastTrade) => { await setDoc(doc(db!, "users", user.uid, "trades", id), t); holdTrades(heldTrades().filter(h => h.id !== id)); };
  return {
    offline: keeperFor(user.uid),
    load: async () => (await call<{ binders: CollectionBinder[] }>()).binders,
    change: (request, ops) => call<CollectionChange>({ request, ops }),
    kingdom: async ids => (await call<{ rows: KingdomRows }>({ ids }, "/api/card-kingdom")).rows,
    kingdomNames: async ids => (await call<{ names: Record<string, string> }>({ ids, names: true }, "/api/card-kingdom")).names,
    rates: {
      load: async () => ((await getDoc(doc(db!, "users", user.uid, "settings", "store"))).data() as StoreRates | undefined) ?? null,
      save: r => setDoc(doc(db!, "users", user.uid, "settings", "store"), r),
    },
    history: {
      load: async () => {
        const docs = new Map((await getDocs(collection(db!, "users", user.uid, "prices"))).docs.map(d => [d.id, Object.fromEntries(Object.entries(d.data()).map(([k, v]) => [k, v instanceof Bytes ? v.toUint8Array() : v]))]));
        const index = docs.get("index") as unknown as IndexDoc | undefined, days = docs.get("days") as unknown as GridDoc | undefined;
        docs.delete("index"); docs.delete("days");
        return index && days ? { index, grids: [...docs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, d]) => d as unknown as GridDoc).concat(days) } : null;
      },
      start: async () => { await call({}, "/api/prices/record"); },
    },
    appChanges: {
      load: async () => (await call<{ changes: AppChange[] }>(undefined, "/api/collection/changes")).changes,
      undo: id => call({ undo: id }, "/api/collection/changes"),
    },
    backups: {
      load: async () => (await call<{ backups: Backup[] }>(undefined, "/api/collection/backups")).backups,
      now: () => call<{ made: boolean; backups: Backup[] }>({}, "/api/collection/backups"),
      compare: async id => (await call<{ diffs: BinderDiff[] }>(undefined, `/api/collection/backups?id=${encodeURIComponent(id)}`)).diffs,
      putBack: (id, binder) => call({ back: id, ...(binder === undefined ? {} : { binder }) }, "/api/collection/backups"),
    },
    share: {
      load: async () => (await call<{ share: TradeShare | null }>(undefined, "/api/collection/share")).share,
      save: async s => (await call<{ share: TradeShare }>(s, "/api/collection/share")).share,
      stop: async () => { await call({}, "/api/collection/share", "DELETE"); },
    },
    costs: {
      load: async () => {
        const held = costsWaiting.get();
        for (const g of held) void sendCost(g).catch(() => {});
        const kept = (await getDocs(collection(db!, "users", user.uid, "costGroups"))).docs.map(d => { const g = d.data() as Omit<CostGroup, "id" | "cards"> & { cards: string }; return { ...g, id: d.id, cards: JSON.parse(g.cards) } as CostGroup; });
        return [...held, ...kept.filter(k => !held.some(h => h.id === k.id))].sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at));
      },
      save: g => { costsWaiting.set([...costsWaiting.get().filter(h => h.id !== g.id), g]); return sendCost(g); },
      remove: id => { costsWaiting.set(costsWaiting.get().filter(h => h.id !== id)); return deleteDoc(costAt(id)); },
    },
    trades: {
      load: async () => {
        // Recorded without a connection, and the page was closed before they got through
        const held = heldTrades();
        for (const t of held) void sendTrade(t).catch(() => {});
        const kept = (await getDocs(query(collection(db!, "users", user.uid, "trades"), orderBy("at", "desc"), limit(100)))).docs.map(d => ({ ...d.data(), id: d.id }) as PastTrade);
        return [...held.filter(t => !kept.some(k => k.id === t.id)), ...kept].sort((a, b) => b.at.localeCompare(a.at));
      },
      save: t => { holdTrades([...heldTrades(), t]); return sendTrade(t); },
      remove: id => { holdTrades(heldTrades().filter(t => t.id !== id)); return deleteDoc(doc(db!, "users", user.uid, "trades", id)); },
    },
  };
}

/** The owner's collection over /api/collection. Anyone else is sent to the front page; `api` is null until the owner is known. */
export function useCollectionApi(): { api: CollectionApi | null; uid: string | null } {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = isAdminUser(user);
  useEffect(() => { if (!loading && !isAdmin) router.replace("/play-box"); }, [loading, isAdmin, router]);
  useEffect(() => { if (isAdmin) void keepPages(); }, [isAdmin]);
  const api = useMemo(() => (user && isAdmin ? collectionApi(user) : null), [user, isAdmin]);
  return { api, uid: api && user ? user.uid : null };
}
