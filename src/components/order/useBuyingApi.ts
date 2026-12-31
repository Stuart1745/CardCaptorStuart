"use client";

import { useMemo } from "react";
import type { User } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import type { Deck } from "@/lib/decks";
import { db } from "@/lib/firebase";
import { readRules, type BuyRules, type KingdomShelf, type Order } from "@/lib/shopping";
import type { Listing } from "@/lib/storeStock";

/** Orders, the rules for buying, and what the stores have */
export interface BuyingApi {
  orders: { load(): Promise<Order[]>; save(o: Order): Promise<void> };
  rules: { load(): Promise<BuyRules>; save(r: BuyRules): Promise<void> };
  decks(): Promise<Deck[]>;
  /** What Card Kingdom has of these printings, and when it said so */
  kingdom(ids: string[]): Promise<{ made: string; shelf: KingdomShelf }>;
  /** The local store's own search, once it has given this site a key */
  store: { ready(): Promise<boolean>; search(names: string[]): Promise<Record<string, Listing[]>> };
}

function buyingApi(user: User): BuyingApi {
  const mine = (...path: [string, ...string[]]) => doc(db!, "users", user.uid, ...path);
  const call = async <T,>(url: string, body?: object): Promise<T> => {
    const res = await fetch(url, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const said = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (!res.ok || !said) throw new Error(said?.error ?? "The site didn't answer. Try again in a minute.");
    return said;
  };
  // The database refuses undefined, so what isn't there is left out
  const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    orders: {
      load: async () => (await getDocs(collection(db!, "users", user.uid, "orders"))).docs.map(d => ({ ...d.data(), id: d.id }) as Order).sort((a, b) => b.on.localeCompare(a.on)),
      save: ({ id, ...o }) => setDoc(mine("orders", id), plain(o)),
    },
    rules: { load: async () => readRules((await getDoc(mine("settings", "buying"))).data()), save: r => setDoc(mine("settings", "buying"), plain(r)) },
    decks: async () => (await getDocs(collection(db!, "decks"))).docs.map(d => ({ ...d.data(), id: d.id }) as Deck).sort((a, b) => a.name.localeCompare(b.name)),
    kingdom: ids => call("/api/card-kingdom/stock", { ids }),
    store: {
      ready: async () => (await call<{ ready: boolean }>("/api/store-search")).ready,
      search: async names => {
        const all = [...new Set(names)], found: Record<string, Listing[]> = {};
        for (let i = 0; i < all.length; i += 100) Object.assign(found, (await call<{ found: Record<string, Listing[]> }>("/api/store-search", { names: all.slice(i, i + 100) })).found);
        return found;
      },
    },
  };
}

export function useBuyingApi(): BuyingApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => (user && admin && db ? buyingApi(user) : null), [user, admin]);
}
