// What cards bring somewhere other than TCGplayer: Card Kingdom's prices, and what a local store
// pays in cash or credit.
//
// The store's offer is worked out from its rates the way buylist software does it (SortSwift, for one:
// https://sortswift.com/docs/buylist/buylist-price-calculation): market price, times the condition's
// percentage, then the cash and credit percentages of the range that lands in. Bulk is apart from
// that: a flat amount a card. The rates are the owner's to fill in, kept in their own data.

import { cardPrice, type PriceRows } from "@/lib/cardPrices";
import type { CollectionCard } from "@/lib/collection";

// --- Card Kingdom ---

/** Near mint, in dollars: what it sells for (non-foil, foil, etched), what it pays in cash (0: not buying), and how many it wants */
export type KingdomRow = (number | null)[];
export type KingdomRows = Record<string, KingdomRow>;

type Copy = Pick<CollectionCard, "id" | "f" | "c" | "l" | "r" | "proxy">;
const finishAt = (c: Copy) => (c.f === "etched" ? 2 : c.f === "foil" ? 1 : 0);
export const kingdomPrice = (rows: KingdomRows | null, c: Copy): number | null => (c.proxy ? 0 : rows?.[c.id]?.[finishAt(c)] ?? null);
export const kingdomPays = (rows: KingdomRows | null, c: Copy): number | null => (c.proxy ? 0 : rows?.[c.id]?.[finishAt(c) + 3] ?? null);
/** How many it wants. Any number when a browser remembers the prices from before this was kept. */
export const kingdomBuys = (rows: KingdomRows | null, c: Copy): number => { const r = rows?.[c.id]; return !r || c.proxy ? 0 : r.length < 9 ? Infinity : r[finishAt(c) + 6] ?? 0; };
/** What its store credit is worth over cash (cardkingdom.com/purchasing/how_to_sell, seen 2026-12-31) */
export const KINGDOM_CREDIT = 1.3;

const CACHE = "ccs-card-kingdom-v1", HOURS = 12, /** The server takes 30,000 at a time */ MOST = 30_000;
/**
 * Card Kingdom's prices for these printings. `show` gets what this browser remembers at once, however old,
 * and again once the site has answered; it is asked when something is missing or over 12 hours old.
 */
export async function kingdomPrices(ids: string[], ask: (ids: string[]) => Promise<KingdomRows>, show: (rows: KingdomRows) => void): Promise<void> {
  let kept: { at: number; rows: KingdomRows } = { at: 0, rows: {} };
  try { const c = JSON.parse(localStorage.getItem(CACHE) ?? "null"); if (c?.rows) kept = c; } catch { /* private mode */ }
  const old = Date.now() - kept.at > HOURS * 3_600_000, missing = old ? [...new Set([...ids, ...Object.keys(kept.rows)])].slice(0, MOST) : ids.filter(i => !(i in kept.rows));
  if (ids.some(i => i in kept.rows)) show(kept.rows);
  if (!missing.length) return;
  // Old prices are all asked for again together, so a page that needs a few doesn't leave the next one without
  const got = await ask(missing), rows = old ? {} : { ...kept.rows };
  for (const i of missing) rows[i] = got[i] ?? [];
  try { localStorage.setItem(CACHE, JSON.stringify({ at: old ? Date.now() : kept.at, rows })); } catch { /* full or private: not remembered */ }
  show(rows);
}

// --- The local store ---

export const GRADES = ["NM", "LP", "MP", "HP", "DM"] as const;
export type Grade = (typeof GRADES)[number];
export const GRADE_LABEL: Record<Grade, string> = { NM: "Near mint", LP: "Lightly played", MP: "Moderately played", HP: "Heavily played", DM: "Damaged" };
/** The collection's conditions (ManaBox's names) as US stores grade them */
const GRADE_OF: Record<string, Grade> = { mint: "NM", near_mint: "NM", excellent: "LP", light_played: "LP", good: "MP", played: "HP", poor: "DM" };

export interface Offer { cash: number; credit: number }
export interface StoreRates {
  name: string;
  /** Percentages of the market price for cards worth `from` dollars or more; lowest first */
  ranges: (Offer & { from: number })[];
  /** Percentages of the near mint price */
  grades: Record<Grade, number>;
  /** Cards worth less than this are bulk, and bring a flat amount */
  bulkUnder: number;
  bulk: { thousand: Offer; rare: Offer; foil: Offer };
  /** Languages it buys; empty for all */
  languages: string[];
}
export const NO_RATES: StoreRates = {
  name: "", ranges: [], grades: { NM: 100, LP: 90, MP: 80, HP: 40, DM: 30 }, bulkUnder: 0,
  bulk: { thousand: { cash: 0, credit: 0 }, rare: { cash: 0, credit: 0 }, foil: { cash: 0, credit: 0 } }, languages: [],
};

/** What the store pays for one copy, and whether as bulk. Null without a market price. */
export function storeOffer(rates: StoreRates, c: Copy, market: number | null): (Offer & { bulk: boolean }) | null {
  const nothing = { cash: 0, credit: 0, bulk: false };
  if (c.proxy || (rates.languages.length && !rates.languages.includes(c.l ?? "en"))) return nothing;
  if (market === null) return null;
  if (market < rates.bulkUnder) {
    const { thousand, rare, foil } = rates.bulk;
    if (c.f) return { ...foil, bulk: true };
    return c.r === "R" || c.r === "M" ? { ...rare, bulk: true } : { cash: thousand.cash / 1000, credit: thousand.credit / 1000, bulk: true };
  }
  const value = (market * rates.grades[GRADE_OF[c.c ?? "near_mint"] ?? "NM"]) / 100;
  const range = rates.ranges.filter(r => r.from <= value).sort((a, b) => b.from - a.from)[0];
  return range ? { cash: (value * range.cash) / 100, credit: (value * range.credit) / 100, bulk: false } : nothing;
}

// --- Any of them ---

export const PRICES = ["market", "kingdom", "kingdomPays", "cash", "credit"] as const;
export type PriceKind = (typeof PRICES)[number];
/** What one copy is worth, by any of the prices; null when it isn't known. */
export function priceBy(kind: PriceKind, c: Copy, market: PriceRows | null, kingdom: KingdomRows | null, rates: StoreRates | null): number | null {
  if (kind === "market") return cardPrice(market, c);
  if (kind === "kingdom") return kingdomPrice(kingdom, c);
  if (kind === "kingdomPays") return kingdomPays(kingdom, c);
  return rates && (storeOffer(rates, c, cardPrice(market, c))?.[kind] ?? null);
}
