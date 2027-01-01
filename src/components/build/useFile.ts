"use client";

import { useEffect, useState } from "react";
import { landColors, readFacts, type CardsFile, type Facts, type LandColors } from "@/lib/deckIdeas";
import { readCycles, type Cycle, type CycleFile } from "@/lib/staples";

/** What was read, kept while the site is open: some are large, and several parts of a page want them */
const kept = new WeakMap<object, Map<string, unknown>>();
/** A file the site serves, read once it is wanted. `read` has to be the same function each time. */
export function useFile<T, R>(url: string, wanted: boolean, read: (file: T) => R): { data: R | null; failed: boolean; again: () => void } {
  const [data, setData] = useState<R | null>(() => (kept.get(read)?.get(url) as R | undefined) ?? null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const asking = wanted && !data;
  useEffect(() => {
    if (!asking) return;
    let gone = false;
    fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T>; }).then(f => {
      if (gone) return;
      const had = kept.get(read) ?? new Map<string, unknown>(), now = (had.get(url) as R | undefined) ?? read(f);
      kept.set(read, had.set(url, now)); setData(now); setFailed(false);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [asking, url, tries, read]);
  return { data, failed, again: () => { setFailed(false); setTries(n => n + 1); } };
}
export const NO_LANDS: LandColors = new Map();
const readLands = (f: CycleFile) => landColors(readCycles(f));
/** What every card does, for guessing what goes with a commander */
export const useFacts = (wanted: boolean) => useFile<CardsFile, Facts>("/build/cards.json", wanted, readFacts);
/** The colors each land is for. Without it, a draft only knows less about lands. */
export const useLands = (wanted: boolean) => useFile<CycleFile, LandColors>("/build/cycles.json", wanted, readLands);
export const useCycles = (wanted: boolean) => useFile<CycleFile, Cycle[]>("/build/cycles.json", wanted, readCycles);
