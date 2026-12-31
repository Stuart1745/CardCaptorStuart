import { cardKey as front } from "@/lib/cardName";
import { scryfallGet } from "@/lib/cardPrices";
import { priceOfPrinting, toPrinting, type Printing, type ScryPrint } from "../collection/PrintingPicker";

export interface Offer { print: Printing; f?: "foil" | "etched"; price?: number }
const known = new Map<string, Offer | null>();

/** The cheapest paper printing of each card by name, a few searches for a whole deck. Kept while the site is open. */
export async function cheapest(names: string[], signal?: AbortSignal): Promise<Map<string, Offer>> {
  const ask = [...new Set(names.map(front))].filter(n => !known.has(n));
  for (let i = 0; i < ask.length; i += 20) {
    const part = ask.slice(i, i + 20), q = `(${part.map(n => (n.includes('"') ? `!'${n}'` : `!"${n}"`)).join(" or ")}) game:paper -st:memorabilia -border:gold -is:oversized prefer:usd-low`;
    const r = await scryfallGet<{ data: ScryPrint[] }>(`/cards/search?unique=cards&q=${encodeURIComponent(q)}`, signal);
    for (const n of part) known.set(n, null);
    for (const c of r?.data ?? []) {
      const print = toPrinting(c), prices = ([undefined, "foil", "etched"] as const).filter(f => print.finishes.includes(f ?? "nonfoil")).map(f => ({ f, price: priceOfPrinting(print, f) }));
      const best = prices.sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9))[0];
      known.set(front(c.name), { print, f: best?.f, price: best?.price });
    }
  }
  return new Map(names.flatMap(n => { const o = known.get(front(n)); return o ? [[n, o] as const] : []; }));
}
