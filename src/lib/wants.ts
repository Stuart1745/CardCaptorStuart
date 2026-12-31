// The want list: cards to buy, each with the price it should drop to. Kept in users/{uid}/wants, one
// document a card. The page (components/wants) writes what is wanted; the daily check
// (lib/server/wants.ts) writes what it costs and says when a price is met. Both price a card here.

import type { Grade } from "@/lib/storePrices";
import type { Shelf } from "@/lib/storeStock";

/** A printing as Scryfall's search gives it */
export interface WantPrint {
  id: string; name: string; oracle_id?: string; set: string; set_name: string; set_type?: string; collector_number: string; rarity: string; released_at: string;
  lang?: string; oversized?: boolean; border_color?: string; finishes: string[]; tcgplayer_id?: number; tcgplayer_etched_id?: number;
  card_faces?: { oracle_id?: string }[];
  prices: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
}

/** The cheapest way to get a card */
export interface WantPrice { usd: number; /** Scryfall ID */ id: string; s: string; sn: string; cn: string; f?: "foil" | "etched"; /** TCGplayer product */ t?: number }

/** A printing, as much of it as a store needs to be asked for it */
export interface PrintRef { id: string; s: string; sn: string; cn: string }
/** Which printings of a card will do: one, any of some, or any but some. None of them: any that can be played. */
export interface Which { only?: PrintRef; some?: PrintRef[]; not?: PrintRef[] }

export interface Want extends Which {
  id: string;
  /** Name */
  n: string;
  /** Scryfall's oracle ID: the same for every printing of a card */
  o: string;
  /** Only this finish (foil includes etched). Left out when either will do. */
  f?: "normal" | "foil";
  q: number;
  /** The worst condition that will do. Left out: as set for all orders (lib/shopping.ts). */
  c?: Grade;
  /** Say so when it costs this or less */
  target?: number;
  /** Date added */
  a: string;
  /** The printing pictured while there is no price */
  img: string;
  /** Day it was last priced (UTC) */
  on?: string;
  /** What it cost then. Left out when nothing had a price. */
  now?: WantPrice;
  /** The least it has cost while on the list */
  low?: { usd: number; on: string };
  /** Day the target was met and said so. Goes again once the price is clearly above it. */
  hit?: string;
  /** What the watched store has of it (lib/server/storeWatch.ts) */
  shop?: Shelf;
}

export const MAX_WANTS = 400;
export const utcDay = () => new Date().toISOString().slice(0, 10);
export const oracleOf = (p: Pick<WantPrint, "oracle_id" | "card_faces">) => p.oracle_id ?? p.card_faces?.[0]?.oracle_id ?? "";
export const atTarget = (w: Pick<Want, "now" | "target">) => w.target !== undefined && w.now !== undefined && w.now.usd <= w.target;

const FOREIGN = new Set(["ja", "fr", "de", "es", "it", "ko", "pt", "ru", "zhs", "zht"]);
/** Whether a printing counts for "any printing". World Championship decks and Collectors' Editions are cheap but can't be played. */
export const ordinary = (p: WantPrint) => p.set_type !== "memorabilia" && p.border_color !== "gold" && !p.oversized && !FOREIGN.has(p.lang ?? "en");

export const takes = (w: Which, p: WantPrint) => (w.only ? p.id === w.only.id : w.some?.length ? w.some.some(x => x.id === p.id) : ordinary(p) && !w.not?.some(x => x.id === p.id));
export const asWhich = (mode: "any" | "only" | "not", l: PrintRef[]): Which => ({ only: mode === "only" && l.length === 1 ? l[0] : undefined, some: mode === "only" && l.length > 1 ? l : undefined, not: mode === "not" && l.length ? l : undefined });
/** Two choices of printings that come to the same */
export const sameWhich = (a: Which, b: Which) => { const k = (w: Which) => `${w.only?.id ?? ""}|${(w.some ?? []).map(p => p.id).sort().join()}|${(w.not ?? []).map(p => p.id).sort().join()}`; return k(a) === k(b); };
const setsOf = (l: PrintRef[]) => { const s = [...new Set(l.map(p => p.s.toUpperCase()))]; return s.length > 3 ? `${l.length} printings` : s.join(", "); };
/** "CMM #703", "CMM or C21", "any printing but SLD" */
export const whichSays = (w: Which) => (w.only ? `${w.only.s.toUpperCase()} #${w.only.cn}` : w.some?.length ? `one of ${w.some.length}: ${setsOf(w.some)}` : w.not?.length ? `any printing but ${setsOf(w.not)}` : "any printing");
/** What a printing costs in each finish that would do */
export const finishesOf = (p: WantPrint, f?: Want["f"]): { f?: "foil" | "etched"; usd?: number }[] =>
  ([[undefined, "nonfoil", p.prices.usd], ["foil", "foil", p.prices.usd_foil], ["etched", "etched", p.prices.usd_etched]] as const)
    .filter(([x, has]) => (!f || (f === "foil") === !!x) && p.finishes.includes(has)).map(([x, , usd]) => ({ ...(x ? { f: x } : {}), ...(usd ? { usd: parseFloat(usd) } : {}) }));

/** The cheapest printing and finish that would do, or nothing when none has a price. */
export function cheapest(want: Which & Pick<Want, "f">, prints: WantPrint[]): WantPrice | undefined {
  let best: WantPrice | undefined;
  for (const p of prints) {
    if (!takes(want, p)) continue;
    for (const [price, f] of [[want.f === "foil" ? null : p.prices.usd, undefined], [want.f === "normal" ? null : p.prices.usd_foil, "foil"], [want.f === "normal" ? null : p.prices.usd_etched, "etched"]] as const) {
      const usd = price ? parseFloat(price) : 0, t = f === "etched" ? p.tcgplayer_etched_id ?? p.tcgplayer_id : p.tcgplayer_id;
      if (usd > 0 && (!best || usd < best.usd)) best = { usd, id: p.id, s: p.set, sn: p.set_name, cn: p.collector_number, ...(f ? { f } : {}), ...(t ? { t } : {}) };
    }
  }
  return best;
}

/** Sixteen cards fit in one search (Scryfall takes 1,000 characters) */
const BATCH = 16;
export type Search = (path: string) => Promise<{ data: WantPrint[]; has_more: boolean } | null>;

/** Every paper printing of some cards, by oracle ID. `get` asks Scryfall, and throws when it doesn't answer. */
export async function printsOf(oracles: string[], get: Search, onProgress?: (done: number, total: number) => void): Promise<Map<string, WantPrint[]>> {
  const out = new Map<string, WantPrint[]>(), all = [...new Set(oracles)].filter(o => /^[0-9a-f-]{36}$/.test(o));
  for (let i = 0; i < all.length; i += BATCH) {
    onProgress?.(i, all.length);
    const q = encodeURIComponent(`(${all.slice(i, i + BATCH).map(o => `oracleid:${o}`).join(" or ")}) game:paper`);
    for (let page = 1; ; page++) {
      const r = await get(`/cards/search?unique=prints&order=released&include_extras=true&page=${page}&q=${q}`);
      for (const p of r?.data ?? []) { const o = oracleOf(p), l = out.get(o); if (l) l.push(p); else out.set(o, [p]); }
      if (!r?.has_more) break;
    }
  }
  return out;
}

/** A want with today's price on it. `met` is true the day it gets to its target, and not again until it has been 5% above. */
export function priced(want: Want, prints: WantPrint[], day: string): { want: Want; met: boolean } {
  const now = cheapest(want, prints), next: Want = { ...want, on: day, now };
  if (now && (!want.low || now.usd < want.low.usd)) next.low = { usd: now.usd, on: day };
  const there = atTarget(next), met = there && !want.hit;
  if (met) next.hit = day;
  else if (want.hit && now && (want.target === undefined || now.usd > want.target * 1.05)) delete next.hit;
  return { want: next, met };
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What an alert is about */
export interface Met { n: string; usd: number; target: number; sn: string }
export const metOf = (w: Want): Met => ({ n: w.n, usd: w.now!.usd, target: w.target!, sn: w.now!.sn });

/** The notification for cards that got to their price */
export function alertFor(met: Met[]): { title: string; body: string } {
  if (met.length === 1) { const [m] = met; return { title: `${m.n} is ${money(m.usd)}`, body: `Your price was ${money(m.target)}. Cheapest: ${m.sn}.` }; }
  const more = met.length - 3;
  return { title: `${met.length} cards are at your price`, body: `${met.slice(0, 3).map(m => `${m.n} ${money(m.usd)}`).join(", ")}${more > 0 ? `, and ${more} more` : ""}` };
}

/** At their price first, then the closest to it, then those without one */
export const byCloseness = (a: Want, b: Want) => {
  const far = (w: Want) => (w.target === undefined ? 1e9 : !w.now ? 1e8 : w.now.usd / Math.max(w.target, 0.01));
  return Number(atTarget(b)) - Number(atTarget(a)) || far(a) - far(b) || a.n.localeCompare(b.n);
};
