"use client";

import { useMemo } from "react";
import type { User } from "firebase/auth";
import { collection, doc, getDocs, increment, writeBatch } from "firebase/firestore";
import type { MarketPrice } from "@/app/api/market-price/route";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import type { BoxEv } from "@/lib/boxEv";
import { fromDoc, toDoc, type Opening, type OpeningDoc } from "@/lib/boxResults";
import { BOX_COSTS, isReusableBox } from "@/lib/boxTypes";
import { db } from "@/lib/firebase";

export interface ResultBox { id: string; name: string; type: string; setCode: string; remaining: number; total: number; cost?: number; /** Entered by hand */ marketPrice?: number }

/** Where box results are kept. `packs` is added to the box's count of packs left, in the same save. */
export interface ResultsApi {
  load(): Promise<{ boxes: ResultBox[]; openings: Opening[] }>;
  save(o: Opening, packs: number): Promise<void>;
  remove(o: Opening, packs: number): Promise<void>;
  /** What an average pack holds, and the sealed price today; null when not known */
  ev(b: ResultBox): Promise<BoxEv | null>;
  market(b: ResultBox): Promise<number | null>;
}

function resultsApi(user: User): ResultsApi {
  const commit = async (o: Opening, packs: number, gone: boolean) => {
    const b = writeBatch(db!), at = doc(db!, "users", user.uid, "openings", o.id);
    if (gone) b.delete(at); else b.set(at, toDoc(o));
    if (packs) b.update(doc(db!, "playBoxes", o.boxId), { remaining: increment(packs) });
    await b.commit();
  };
  const ask = async <T,>(path: string, b: ResultBox): Promise<T | null> => {
    const res = await fetch(`${path}?set=${encodeURIComponent(b.setCode)}&type=${encodeURIComponent(b.type)}`).catch(() => null);
    return res?.ok ? await res.json() as T : null;
  };
  return {
    load: async () => {
      const [boxes, costs, openings] = await Promise.all([getDocs(collection(db!, "playBoxes")), getDocs(collection(db!, BOX_COSTS)), getDocs(collection(db!, "users", user.uid, "openings"))]);
      const paid = new Map(costs.docs.map(d => [d.id, Number(d.data().cost) || undefined]));
      return {
        boxes: boxes.docs.map(d => {
          const b = d.data();
          return { id: d.id, name: String(b.name ?? "").trim(), type: b.type || "Play Booster Box", setCode: String(b.setCode ?? "").split(",")[0].trim().toUpperCase(), remaining: Number(b.remaining) || 0, total: Number(b.total) || 0, cost: paid.get(d.id), marketPrice: Number(b.marketPrice) || undefined };
        }).filter(b => b.setCode && !isReusableBox(b.type)).sort((a, b) => a.name.localeCompare(b.name)),
        openings: openings.docs.map(d => fromDoc(d.id, d.data() as OpeningDoc)),
      };
    },
    save: (o, packs) => commit(o, packs, false),
    remove: (o, packs) => commit(o, packs, true),
    ev: b => ask<BoxEv>("/api/box-ev", b),
    market: async b => (await ask<MarketPrice>("/api/market-price", b))?.marketPrice ?? null,
  };
}

/** The owner's box results, or null for anyone else */
export function useResultsApi(): ResultsApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => (user && admin && db ? resultsApi(user) : null), [user, admin]);
}
