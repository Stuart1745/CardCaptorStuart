"use client";

import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { scryfallGet } from "@/lib/cardPrices";
import { db } from "@/lib/firebase";
import { START_RULES, type PutAwayRules, type SetFacts } from "@/lib/putAway";

const RULES = "ccs-putaway-rules", SETS = "ccs-sets-1", DAY = 86_400_000;
const read = <T,>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* full, or private mode */ } };

/** The owner's choices as this browser last heard them */
export const knownRules = (): PutAwayRules => ({ ...START_RULES, ...read<PutAwayRules>(RULES) });

export interface PutAwayApi {
  rules(): Promise<PutAwayRules>;
  save(r: PutAwayRules): Promise<void>;
  /** Names of the cards on the want list */
  wanted(): Promise<string[]>;
}
export function putAwayApi(uid: string): PutAwayApi {
  const at = doc(db!, "users", uid, "settings", "putaway");
  return {
    rules: async () => { const r = { ...START_RULES, ...((await getDoc(at)).data() as PutAwayRules | undefined) }; write(RULES, r); return r; },
    // The database refuses undefined, so what isn't there is left out
    save: async r => { write(RULES, r); await setDoc(at, JSON.parse(JSON.stringify(r))); },
    wanted: async () => (await getDocs(collection(db!, "users", uid, "wants"))).docs.map(d => String(d.data().n ?? "")),
  };
}

let asked: Promise<SetFacts> | null = null;
/** Every set's name, family and symbol: from this browser if it is less than a day old, else from Scryfall */
const askSets = () => (asked ??= (async () => {
  const had = read<{ at: number; sets: SetFacts }>(SETS);
  if (had && Date.now() - had.at < DAY) return had.sets;
  try {
    const r = await scryfallGet<{ data: { code: string; name: string; parent_set_code?: string; icon_svg_uri?: string }[] }>("/sets");
    const sets: SetFacts = Object.fromEntries((r?.data ?? []).map(s => [s.code, { n: s.name, p: s.parent_set_code, i: s.icon_svg_uri?.split("?")[0].match(/^https:\/\/svgs\.scryfall\.io\/sets\/(\w+)\.svg$/)?.[1] }]));
    if (!r?.data.length) throw new Error("no sets");
    write(SETS, { at: Date.now(), sets });
    return sets;
  } catch { asked = null; return had?.sets ?? {}; }
})());
/** Null until known. Empty when Scryfall didn't answer and nothing was kept. */
export function useSets(): SetFacts | null {
  const [sets, setSets] = useState<SetFacts | null>(null);
  useEffect(() => { let live = true; void askSets().then(s => { if (live) setSets(s); }); return () => { live = false; }; }, []);
  return sets;
}
