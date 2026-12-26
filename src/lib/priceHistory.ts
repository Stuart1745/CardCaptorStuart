// Past prices of the owner's cards, kept in users/{uid}/prices (owner only):
//   index       keys: which printing and finish each row is; weekly: the last weekly date; totals: what
//               the collection was worth and had cost on each day the site recorded
//   days        every day of the last five weeks
//   2026-1, …   one day a week, half a year to a document
// The site adds a day each day (lib/server/priceHistory.ts); scripts/backfill-prices.py filled in the
// time before that. Rows only ever get added, so row 12 is the same card in every document. A price
// takes two bytes, and each document is a grid of them, packed.

import { isList, type CollectionBinder, type CollectionCard } from "./collection";

export const DAILY = 35;
export type Finish = "foil" | "etched" | undefined;
const FINISHES: Finish[] = [undefined, "foil", "etched"];
export const priceKey = (c: { id: string; f?: Finish }) => `${c.id}|${c.f ?? ""}`;

// --- Storage ---

/** A price in two bytes: cents up to $400, whole dollars above. 0 is no price. */
const CENTS = 40_000;
export const packPrice = (usd: number | null | undefined) => (!usd || usd <= 0 ? 0 : usd < 400 ? Math.max(1, Math.round(usd * 100)) : Math.min(65_535, CENTS + Math.round(usd - 400)));
export const unpackPrice = (v: number): number | null => (v === 0 ? null : v < CENTS ? v / 100 : v - CENTS + 400);

const through = async (bytes: Uint8Array, by: GenericTransformStream) => new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(by as ReadableWritablePair<Uint8Array, BufferSource>)).arrayBuffer());

/** A grid of prices, a card to a row. Stored as steps from one date to the next, which pack small. */
export async function packGrid(grid: Uint16Array, dates: number): Promise<Uint8Array> {
  const n = grid.length, out = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) { const v = (grid[i] - (i % dates ? grid[i - 1] : 0)) & 0xffff; out[i] = v & 255; out[n + i] = v >> 8; }
  return through(out, new CompressionStream("deflate"));
}
export async function unpackGrid(bytes: Uint8Array, dates: number): Promise<Uint16Array> {
  const raw = await through(bytes, new DecompressionStream("deflate")), n = raw.length / 2, grid = new Uint16Array(n);
  for (let i = 0; i < n; i++) grid[i] = (raw[i] | (raw[n + i] << 8)) + (i % dates ? grid[i - 1] : 0);
  return grid;
}

/** 17 bytes a card: its Scryfall ID, and its finish */
export function packKeys(keys: string[]): Uint8Array {
  const out = new Uint8Array(keys.length * 17);
  keys.forEach((k, r) => {
    const [id, f] = k.split("|"), hex = id.replace(/-/g, "");
    for (let i = 0; i < 16; i++) out[r * 17 + i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    out[r * 17 + 16] = Math.max(0, FINISHES.indexOf((f || undefined) as Finish));
  });
  return out;
}
export function unpackKeys(bytes: Uint8Array): string[] {
  return Array.from({ length: bytes.length / 17 }, (_, r) => {
    const hex = Array.from(bytes.subarray(r * 17, r * 17 + 16), b => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}|${FINISHES[bytes[r * 17 + 16]] ?? ""}`;
  });
}

/** The half-year document a date belongs in */
export const halfOf = (date: string) => `${date.slice(0, 4)}-${Number(date.slice(5, 7)) <= 6 ? 1 : 2}`;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const dayBefore = (date: string, days: number) => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

/** Worth, paid, and how many cards */
export type Totals = Record<string, [worth: number, paid: number, cards: number]>;
export interface IndexDoc { keys: Uint8Array; weekly: string; /** JSON of Totals */ totals: string }
export interface GridDoc { /** "2026-12-25,2026-12-26" */ dates: string; prices: Uint8Array }

// --- Reading ---

export interface PriceHistory {
  dates: string[];
  /** By priceKey: a price for each date, gaps filled with the price before (or, at the start, the first one known) */
  prices: Map<string, Float32Array>;
  /** By priceKey: the first date with a real price */
  since: Map<string, number>;
  totals: Totals;
}

/** Put the stored documents together, for the cards asked about. */
export async function readHistory(index: IndexDoc, grids: GridDoc[], wanted: Set<string>): Promise<PriceHistory> {
  const keys = unpackKeys(index.keys), at = new Map<string, { g: Uint16Array; n: number; i: number }>();
  // A day that is in two documents is read from the last one
  for (const d of grids) { const dates = d.dates.split(","), g = await unpackGrid(d.prices, dates.length); dates.forEach((date, i) => at.set(date, { g, n: dates.length, i })); }
  const dates = [...at.keys()].sort(), columns = dates.map(d => at.get(d)!), prices = new Map<string, Float32Array>(), since = new Map<string, number>();
  keys.forEach((k, r) => {
    if (!wanted.has(k)) return;
    const row = new Float32Array(dates.length);
    let last: number | null = null;
    columns.forEach(({ g, n, i }, c) => {
      const v = unpackPrice(g[r * n + i] ?? 0);
      if (v !== null && last === null) { row.fill(v, 0, c); since.set(k, c); }
      last = v ?? last;
      row[c] = last ?? 0;
    });
    if (last !== null) prices.set(k, row);
  });
  return { dates, prices, since, totals: JSON.parse(index.totals) as Totals };
}

// --- What it says ---

export interface Point { date: string; worth: number; paid: number }

/** The cards that count: owned and real, the same printing and finish together */
export const ownedCards = (binders: Pick<CollectionBinder, "kind" | "cards">[]) => binders.filter(b => !isList(b)).flatMap(b => b.cards).filter(c => !c.proxy);

/**
 * What cards were worth on each date.
 *   grew: only the cards owned by then, going by the date each was added
 *   same: the cards owned now that had a price by date number `start`, the whole time, so only prices
 *         move the line. Newer cards are left out: their first prices are often from before release, and far too high.
 * `now` prices a card that isn't in the history yet.
 */
export function worthOver(cards: CollectionCard[], h: PriceHistory, how: "grew" | "same", now: (c: CollectionCard) => number | null, start = 0): Point[] {
  const n = h.dates.length, worth = new Float64Array(n), paid = new Float64Array(n);
  for (const c of cards) {
    if (how === "same" && !pricedBy(h, c, start)) continue;
    const row = h.prices.get(priceKey(c)), flat = row ? 0 : now(c) ?? 0;
    let from = 0;
    if (how === "grew") while (from < n && h.dates[from] < c.a) from++;
    // Added since the last recorded day: it belongs at the end
    if (from === n) from = n - 1;
    for (let i = Math.max(0, from); i < n; i++) { worth[i] += (row ? row[i] : flat) * c.q; paid[i] += (c.p ?? 0) * c.q; }
  }
  return h.dates.map((date, i) => ({ date, worth: worth[i], paid: paid[i] }));
}

/** Whether a card had a price by date number `start` */
export const pricedBy = (h: PriceHistory, c: CollectionCard, start: number) => (h.since.get(priceKey(c)) ?? Infinity) <= start;

/** Days the site recorded are what really was there, cards sold or traded since included. Today's cards are known better. */
export const withTotals = (points: Point[], totals: Totals): Point[] =>
  points.map((p, i) => (i < points.length - 1 && totals[p.date] ? { date: p.date, worth: totals[p.date][0], paid: totals[p.date][1] } : p));

export interface Mover { key: string; card: CollectionCard; q: number; from: number; to: number }

/** Cards whose price changed since a date, by what that did to the collection. Bulk moving by pennies is left out. */
export function movers(cards: CollectionCard[], h: PriceHistory, from: string, least = 0.25): { up: Mover[]; down: Mover[] } {
  const start = startIndex(h.dates, from), all = new Map<string, Mover>();
  for (const c of cards) {
    const key = priceKey(c), row = h.prices.get(key), have = all.get(key);
    if (have) { have.q += c.q; continue; }
    if (!row || !pricedBy(h, c, start)) continue;
    all.set(key, { key, card: c, q: c.q, from: row[start], to: row[row.length - 1] });
  }
  const moved = [...all.values()].filter(m => Math.abs(m.to - m.from) >= least), by = (m: Mover) => (m.to - m.from) * m.q;
  return { up: moved.filter(m => by(m) > 0).sort((a, b) => by(b) - by(a)), down: moved.filter(m => by(m) < 0).sort((a, b) => by(a) - by(b)) };
}

/** The last date on or before `from`, or the first there is */
export const startIndex = (dates: string[], from: string) => { let i = dates.length - 1; while (i > 0 && dates[i] > from) i--; return Math.max(0, i); };
