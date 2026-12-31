"use client";

import { useEffect, useState } from "react";
import { readCycles, readStaples, type Cycle, type CycleFile, type Staple, type StapleFile } from "@/lib/staples";
import { cheapest, type Offer } from "../build/cheapest";

type Lists = { all: Staple[]; cycles: Cycle[] };
const get = async <T,>(path: string): Promise<T> => { const r = await fetch(path); if (!r.ok) throw new Error(String(r.status)); return await r.json() as T; };
let asked: Promise<Lists> | null = null;
const ask = () => (asked ??= Promise.all([get<StapleFile>("/build/staples.json"), get<CycleFile>("/build/cycles.json")]).then(([s, c]) => ({ all: readStaples(s), cycles: readCycles(c) })).catch(e => { asked = null; throw e; }));

/** The most-played Commander cards and the land and mana rock cycles, once `on` */
export function useStaples(on: boolean): { all: Staple[] | null; cycles: Cycle[] | null; failed: boolean } {
  const [lists, setLists] = useState<Lists | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    ask().then(l => { if (live) setLists(l); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [on]);
  return { all: lists?.all ?? null, cycles: lists?.cycles ?? null, failed };
}

/** What cards cost at their cheapest, twenty at a time. `names` is joined with "|", so the same cards aren't asked for twice. */
export function useOffers(names: string): { offers: ReadonlyMap<string, Offer>; priced: boolean; unpriced: boolean } {
  const [offers, setOffers] = useState<ReadonlyMap<string, Offer>>(new Map()), [priced, setPriced] = useState(false), [unpriced, setUnpriced] = useState(false);
  useEffect(() => {
    if (!names) return;
    const stop = new AbortController(), all = names.split("|");
    void (async () => {
      setPriced(false); setUnpriced(false);
      for (let i = 0; i < all.length; i += 20) {
        const got = await cheapest(all.slice(i, i + 20), stop.signal);
        if (stop.signal.aborted) return;
        setOffers(o => new Map([...o, ...got]));
      }
      setPriced(true);
    })().catch(() => { if (!stop.signal.aborted) setUnpriced(true); });
    return () => stop.abort();
  }, [names]);
  return { offers, priced, unpriced };
}
