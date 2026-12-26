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
import type { GridDoc, IndexDoc } from "@/lib/priceHistory";
import { CollectionError, type CollectionBinder } from "@/lib/collection";
import type { AppChange } from "./AppChanges";
import type { TradeShare } from "@/lib/tradeBinder";
import type { CollectionApi, CollectionChange } from "./useCollection";

/** The owner's collection over /api/collection */
export function collectionApi(user: User): CollectionApi {
  const call = async <T,>(body?: unknown, url = "/api/collection", method = "POST"): Promise<T> => {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method, body: JSON.stringify(body) } : {}),
    }).catch(() => { throw new Error("Couldn't reach the site. Check your connection and try again."); });
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (res.ok && data) return data;
    const message = data?.error ?? "Something went wrong. Try again in a minute.";
    throw res.status >= 400 && res.status < 500 ? new CollectionError(message) : new Error(message);
  };
  return {
    load: async () => (await call<{ binders: CollectionBinder[] }>()).binders,
    change: (request, ops) => call<CollectionChange>({ request, ops }),
    kingdom: async ids => (await call<{ rows: KingdomRows }>({ ids }, "/api/card-kingdom")).rows,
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
    share: {
      load: async () => (await call<{ share: TradeShare | null }>(undefined, "/api/collection/share")).share,
      save: async s => (await call<{ share: TradeShare }>(s, "/api/collection/share")).share,
      stop: async () => { await call({}, "/api/collection/share", "DELETE"); },
    },
    trades: {
      load: async () => (await getDocs(query(collection(db!, "users", user.uid, "trades"), orderBy("at", "desc"), limit(100)))).docs.map(d => ({ ...d.data(), id: d.id }) as PastTrade),
      save: ({ id, ...t }) => setDoc(doc(db!, "users", user.uid, "trades", id), t),
      remove: id => deleteDoc(doc(db!, "users", user.uid, "trades", id)),
    },
  };
}

/** The owner's collection over /api/collection. Anyone else is sent to the front page; `api` is null until the owner is known. */
export function useCollectionApi(): { api: CollectionApi | null; uid: string | null } {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = isAdminUser(user);
  useEffect(() => { if (!loading && !isAdmin) router.replace("/play-box"); }, [loading, isAdmin, router]);
  const api = useMemo(() => (user && isAdmin ? collectionApi(user) : null), [user, isAdmin]);
  return { api, uid: api && user ? user.uid : null };
}
