// TCGplayer's lowest, middle and highest asking prices for single printings. Client-side.
// Scryfall says which TCGplayer product a printing is; /api/tcg-prices has the numbers, a set at a time.

import { collectionCall } from "@/lib/cardPrices";
import type { CollectionCard } from "@/lib/collection";
import type { TcgRanges } from "@/lib/tcgcsv";

export const RANGES = ["low", "mid", "high"] as const;
export type RangeKind = (typeof RANGES)[number];
/** Non-foil, foil, etched; each [low, mid, high] */
export type RangeRows = Record<string, ((number | null)[] | null)[]>;

const sets = new Map<string, Promise<TcgRanges>>();
const pricesOf = (set: string) => {
  const p = sets.get(set) ?? fetch(`/api/tcg-prices?set=${encodeURIComponent(set)}`).then(async r => { if (!r.ok) throw new Error(); return ((await r.json()) as { prices: TcgRanges }).prices; });
  sets.set(set, p);
  p.catch(() => sets.delete(set));
  return p;
};

export async function tcgRangesOf(cards: { id: string; s: string }[]): Promise<RangeRows> {
  const out: RangeRows = {}, list = [...new Map(cards.map(c => [c.id, c])).values()];
  for (let i = 0; i < list.length; i += 75) {
    const chunk = list.slice(i, i + 75);
    const found = await collectionCall<{ id: string; tcgplayer_id?: number; tcgplayer_etched_id?: number }>(chunk.map(c => ({ id: c.id })));
    await Promise.all(chunk.map(async c => {
      const f = found.find(x => x.id === c.id), prices = await pricesOf(c.s), at = f?.tcgplayer_id ? prices[f.tcgplayer_id] : undefined, etched = f?.tcgplayer_etched_id ? prices[f.tcgplayer_etched_id] : undefined;
      out[c.id] = [at?.[0] ?? null, at?.[1] ?? null, etched?.[1] ?? etched?.[0] ?? null];
    }));
  }
  return out;
}

export const rangePrice = (rows: RangeRows, kind: RangeKind, c: Pick<CollectionCard, "id" | "f" | "proxy">): number | null =>
  c.proxy ? 0 : rows[c.id]?.[c.f === "etched" ? 2 : c.f ? 1 : 0]?.[RANGES.indexOf(kind)] ?? null;
