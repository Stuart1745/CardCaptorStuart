// Card Kingdom's public price list, for the owner's collection. It is one file with every card
// (about 10 MB packed, 70 MB open), too much for a phone, so the server reads it piece by piece and
// keeps only the numbers, in memory, for 12 hours.

import type { KingdomRow, KingdomRows } from "@/lib/storePrices";

const LIST = "https://api.cardkingdom.com/api/v2/pricelist", HOURS = 12;
interface Entry { scryfall_id: string | null; variation: string; edition: string; is_foil: string; price_retail: string; price_buy: string; qty_buying: number }

let list: { at: number; rows: Map<string, KingdomRow> } | null = null, loading: Promise<Map<string, KingdomRow>> | null = null;

/** Every printing's numbers from the list, whatever pieces it arrives in. */
export async function readPriceList(pieces: AsyncIterable<string>): Promise<Map<string, KingdomRow>> {
  const rows = new Map<string, KingdomRow>(), reprint = new Set<string>();
  const add = (json: string) => {
    const e = JSON.parse(json) as Entry, id = e.scryfall_id;
    if (!id) return;
    const at = /etched/i.test(e.variation) ? 2 : e.is_foil === "true" ? 1 : 0, row = rows.get(id) ?? [null, null, null, null, null, null], key = `${id}${at}`;
    // The List's copies sometimes carry the ID of the card they reprint: that card's own price wins
    const theList = e.edition === "Mystery Booster/The List";
    if (row[at] !== null && (theList || !reprint.has(key))) return;
    if (theList) reprint.add(key); else reprint.delete(key);
    // It keeps showing what it paid for cards it isn't buying now
    row[at] = Number(e.price_retail); row[at + 3] = e.qty_buying > 0 ? Number(e.price_buy) : 0;
    rows.set(id, row);
  };
  const START = '{"id":';
  let text = "", open = false;
  for await (const p of pieces) {
    text += p;
    if (!open) {
      const i = text.indexOf(`"data":[${START}`);
      if (i < 0) continue;
      text = text.slice(i + 8); open = true;
    }
    for (let i; (i = text.indexOf(`},${START}`)) >= 0;) { add(text.slice(0, i + 1)); text = text.slice(i + 2); }
  }
  const end = text.lastIndexOf("}]");
  if (!open || end < 0) throw new Error("Card Kingdom's price list wasn't complete.");
  add(text.slice(0, end + 1));
  return rows;
}

async function load() {
  const res = await fetch(LIST, { headers: { "User-Agent": "CardBrowser/1.0", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(50_000) });
  if (!res.ok || !res.body) throw new Error(`Card Kingdom answered ${res.status}`);
  const rows = await readPriceList(res.body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>) as unknown as AsyncIterable<string>);
  list = { at: Date.now(), rows };
  return rows;
}

export async function kingdomRows(ids: string[]): Promise<KingdomRows> {
  let rows = list?.rows;
  if (!list || Date.now() - list.at > HOURS * 3_600_000) {
    loading ??= load().finally(() => { loading = null; });
    try { rows = await loading; } catch (e) { if (!rows) throw e; } // yesterday's list will do
  }
  return Object.fromEntries(ids.flatMap(i => { const r = rows!.get(i); return r ? [[i, r]] : []; }));
}
