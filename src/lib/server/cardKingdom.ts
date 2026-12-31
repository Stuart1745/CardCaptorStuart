// Card Kingdom's public price list: what it asks and pays, and what it has in each condition. It is one file with every card
// (about 10 MB packed, 70 MB open), too much for a phone, so the server reads it piece by piece and
// keeps only the numbers, in memory, for 12 hours.

import type { KingdomShelf, KingdomStock } from "@/lib/shopping";
import type { KingdomRow, KingdomRows } from "@/lib/storePrices";

const LIST = "https://api.cardkingdom.com/api/v2/pricelist", HOURS = 12;
interface Entry { scryfall_id: string | null; name: string; variation: string; edition: string; is_foil: string; price_retail: string; price_buy: string; qty_buying: number; url?: string; condition_values?: Record<string, string | number> }

/** What it has of a printing, a line for each finish, kept as text: as objects it would take several times the memory */
type Shelf = Map<string, string>;
let list: { at: number; /** When Card Kingdom made it */ made: string; rows: Map<string, KingdomRow>; shelf: Shelf; names: Map<string, string> } | null = null, loading: Promise<void> | null = null;

/** Every printing's numbers from the list, whatever pieces it arrives in. */
export async function readPriceList(pieces: AsyncIterable<string>, shelf: Shelf = new Map(), about: { made?: string; /** "name|edition" by printing, as Card Kingdom writes them */ names?: Map<string, string> } = {}): Promise<Map<string, KingdomRow>> {
  const rows = new Map<string, KingdomRow>(), reprint = new Set<string>();
  const add = (json: string) => {
    const e = JSON.parse(json) as Entry, id = e.scryfall_id;
    if (!id) return;
    const at = /etched/i.test(e.variation) ? 2 : e.is_foil === "true" ? 1 : 0, row = rows.get(id) ?? [null, null, null, null, null, null, 0, 0, 0], key = `${id}${at}`;
    // The List's copies sometimes carry the ID of the card they reprint: that card's own price wins
    const theList = e.edition === "Mystery Booster/The List";
    if (row[at] !== null && (theList || !reprint.has(key))) return;
    if (theList) reprint.add(key); else reprint.delete(key);
    // It keeps showing what it paid for cards it isn't buying now
    row[at] = Number(e.price_retail); row[at + 3] = e.qty_buying > 0 ? Number(e.price_buy) : 0; row[at + 6] = Math.max(0, Number(e.qty_buying) || 0);
    about.names?.set(id, `${e.name}|${e.edition}`);
    rows.set(id, row);
    const v = e.condition_values, k = ["nm", "ex", "vg", "g"].flatMap(c => [Number(v?.[`${c}_price`] ?? 0), Number(v?.[`${c}_qty`] ?? 0)]);
    if (e.url && k.some((n, i) => i % 2 && n > 0)) shelf.set(`${id}${at}`, [e.url, ...k].join("|")); else shelf.delete(`${id}${at}`);
  };
  const START = '{"id":', NEXT = `},${START}`;
  let text = "", open = false;
  for await (const p of pieces) {
    text += p;
    if (!open) {
      const i = text.indexOf(`"data":[${START}`);
      if (i < 0) continue;
      about.made = /"created_at":"([^"]+)"/.exec(text.slice(0, i))?.[1];
      text = text.slice(i + 8); open = true;
    }
    // Keeps its place and cuts the text once a piece: cutting it after every card made this a third slower
    let from = 0;
    for (let i; (i = text.indexOf(NEXT, from)) >= 0; from = i + 2) add(text.slice(from, i + 1));
    text = text.slice(from);
  }
  const end = text.lastIndexOf("}]");
  if (!open || end < 0) throw new Error("Card Kingdom's price list wasn't complete.");
  add(text.slice(0, end + 1));
  return rows;
}

async function load() {
  const res = await fetch(LIST, { headers: { "User-Agent": "CardBrowser/1.0", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(50_000) });
  if (!res.ok || !res.body) throw new Error(`Card Kingdom answered ${res.status}`);
  const shelf: Shelf = new Map(), about: { made?: string; names: Map<string, string> } = { names: new Map() };
  const rows = await readPriceList(res.body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>) as unknown as AsyncIterable<string>, shelf, about);
  list = { at: Date.now(), made: about.made ?? "", rows, shelf, names: about.names };
}

async function fresh(hours: number) {
  if (!list || Date.now() - list.at > hours * 3_600_000) {
    loading ??= load().finally(() => { loading = null; });
    try { await loading; } catch (e) { if (!list) throw e; } // the list from before will do
  }
  return list!;
}

export async function kingdomRows(ids: string[]): Promise<KingdomRows> {
  const { rows } = await fresh(HOURS);
  return Object.fromEntries(ids.flatMap(i => { const r = rows.get(i); return r ? [[i, r]] : []; }));
}

/** What it calls these printings: "name|edition" */
export async function kingdomNames(ids: string[]): Promise<Record<string, string>> {
  const { names } = await fresh(HOURS);
  return Object.fromEntries(ids.flatMap(i => { const n = names.get(i); return n ? [[i, n]] : []; }));
}

/** A line of the shelf as the page reads it */
export const readShelf = (line: string): KingdomStock => { const [url, ...n] = line.split("|"); return [url, ...n.map(Number)]; };

/** What it has of these printings, by finish and condition, and when it said so. Asked for again after three hours, since cards sell. */
export async function kingdomShelf(ids: string[]): Promise<{ made: string; shelf: KingdomShelf }> {
  const { made, shelf } = await fresh(3);
  return { made, shelf: Object.fromEntries(ids.flatMap(i => { const l = [0, 1, 2].map(f => { const s = shelf.get(`${i}${f}`); return s ? readShelf(s) : null; }); return l.some(Boolean) ? [[i, l]] : []; })) };
}
