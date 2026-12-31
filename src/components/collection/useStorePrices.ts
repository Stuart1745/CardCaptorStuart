"use client";

import { useCallback, useEffect, useState } from "react";
import type { CollectionCard } from "@/lib/collection";
import type { PriceRows } from "@/lib/cardPrices";
import { keepLast, lastSeen } from "@/lib/lastSeen";
import { kingdomPrices, priceBy, type KingdomRows, type PriceKind, type StoreRates } from "@/lib/storePrices";
import type { CollectionApi } from "./useCollection";

/** Card Kingdom's prices and the local store's offers, next to the market prices in `market`. */
export function useStorePrices(api: CollectionApi | null, ids: string, market: PriceRows | null) {
  const [kingdom, setKingdom] = useState<KingdomRows | null>(null), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  const [saved, setRates] = useState<StoreRates | null>(() => (api?.rates ? lastSeen<StoreRates>("store-rates") : null)); // as last time, until they have loaded
  /** Saved rates count once there is a percentage to work with */
  const rates = saved?.ranges.length ? saved : null;
  useEffect(() => {
    if (!api?.kingdom || !ids) return;
    let on = true;
    const ask = api.kingdom;
    kingdomPrices(ids.split(","), ask, r => { if (on) { setKingdom(r); setFailed(false); } }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [api, ids, retry]);
  useEffect(() => { let on = true; void api?.rates?.load().then(r => { if (on) { setRates(r); keepLast("store-rates", r); } }).catch(() => {}); return () => { on = false; }; }, [api]);
  const by = useCallback((kind: PriceKind, c: CollectionCard) => priceBy(kind, c, market, kingdom, rates), [market, kingdom, rates]);
  const saveRates = async (r: StoreRates) => { await api!.rates!.save(r); setRates(r); keepLast("store-rates", r); };
  return { kingdom, failed, again: () => { setFailed(false); setRetry(n => n + 1); }, rates, saved, saveRates, by };
}
