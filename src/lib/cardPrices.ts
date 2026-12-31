// Card prices for decks and the collection, by the exact printing. Client-side.
//
// Each deck card stores the Scryfall ID of its printing (`printing`; older entries carry it in
// their image URL) and whether the copy is foil. Scryfall's /cards/collection takes 75 IDs per
// request and returns TCGplayer market prices, updated once a day. Prices are kept in the
// visitor's browser: asked for again after 12 hours, with the last known price shown meanwhile.

import { askName } from "@/lib/cardName";
import type { DeckCardEntry } from "@/lib/decks";

type Ident = { id: string } | { set: string; collector_number: string } | { name: string };
interface ScryfallPriced {
  id: string; name: string; set: string; collector_number: string;
  prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null };
  colors?: string[]; type_line?: string;
  card_faces?: { name: string; colors?: string[] }[];
}
/** Dollars for non-foil, foil and etched; colors ("WU"); main card type; and the minute it was asked for */
export type PriceRow = [usd: number | null, foil: number | null, etched: number | null, colors: string, type: string, at: number];
type Row = PriceRow;

const CACHE_KEY = "ccs-card-prices-v2";
const TTL_MIN = 12 * 60, FORGET_MIN = 14 * 24 * 60;
const minute = () => Math.floor(Date.now() / 60_000);

export const CARD_TYPES = ["Creature", "Planeswalker", "Instant", "Sorcery", "Artifact", "Enchantment", "Battle", "Land"] as const;
/** The type a card is filed under: an artifact creature is a creature, a creature land a land. */
const mainType = (line = "") => { const front = line.split("//")[0]; return front.includes("Land") ? "Land" : CARD_TYPES.find(t => front.includes(t)) ?? "Other"; };

const ID_IN_IMAGE = /\/front\/[0-9a-f]\/[0-9a-f]\/([0-9a-f-]{36})\.jpg/;
const PRINT_IN_URI = /scryfall\.com\/card\/([^/]+)\/([^/]+)\//;

/** How to look a card up: its exact printing when known, by name only as a last resort. */
export function cardIdent(card: Pick<DeckCardEntry, "name" | "printing" | "image" | "scryfallUri">): Ident {
  const id = card.printing ?? card.image?.match(ID_IN_IMAGE)?.[1];
  if (id) return { id };
  const p = card.scryfallUri?.match(PRINT_IN_URI);
  if (p) return { set: p[1], collector_number: decodeURIComponent(p[2]) };
  return { name: card.name };
}
const identKey = (i: Ident) => ("id" in i ? `id:${i.id}` : "set" in i ? `p:${i.set}/${i.collector_number}` : `n:${i.name.toLowerCase()}`);

function readCache(): Record<string, Row> {
  try {
    localStorage.removeItem("ccs-card-prices-v1");
    const rows = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") as Record<string, Row>, old = minute() - FORGET_MIN;
    for (const k in rows) if (rows[k][5] < old) delete rows[k];
    return rows;
  } catch { return {}; }
}
function writeCache(rows: Record<string, Row>) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(rows)); } catch { /* private mode or full storage: prices just aren't remembered */ }
}

const num = (s?: string | null) => (s ? parseFloat(s) : null);

/** Scryfall's /cards/collection allows about two requests a second; faster bursts are refused. */
const GAP_MS = 550;
let lastCall = 0;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

/** One /cards/collection call, spaced from the last one and retried after a refusal. */
export async function collectionCall<T = ScryfallPriced>(identifiers: Ident[]): Promise<T[]> {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + GAP_MS - Date.now();
    if (wait > 0) await pause(wait);
    lastCall = Date.now();
    try {
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: identifiers.map(i => ("name" in i ? { ...i, name: askName(i.name) } : i)) }),
      });
      if (res.ok) return ((await res.json()) as { data: T[] }).data;
      if (res.status !== 429 && res.status < 500) throw new Error(`Scryfall answered ${res.status}`);
    } catch (e) {
      // A rate-limit refusal arrives without CORS headers, so the browser reports a network error
      if (attempt >= 2 || navigator?.onLine === false) throw e;
    }
    if (attempt >= 2) throw new Error("Scryfall kept refusing");
    // The second time it says to stay away for a minute
    await pause(attempt ? 60_000 : 5000);
  }
}

/** A Scryfall read for searches and printings: null when nothing matches. Up to eight a second. */
let lastGet = 0;
export async function scryfallGet<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  const at = Math.max(Date.now(), lastGet + 125);
  lastGet = at;
  await pause(at - Date.now());
  signal?.throwIfAborted();
  const res = await fetch(`https://api.scryfall.com${path}`, { headers: { Accept: "application/json" }, signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Scryfall answered ${res.status}`);
  return await res.json() as T;
}

/**
 * Price rows for many cards at once (deduplicated), keyed by identKey. If Scryfall stops
 * answering partway, it returns what it has (kept in the cache) with complete: false.
 */
async function fetchRows(idents: Ident[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ rows: Record<string, Row>; complete: boolean }> {
  const rows = readCache();
  const missing = [...new Map(idents.map(i => [identKey(i), i])).values()].filter(i => !(rows[identKey(i)]?.[5] > minute() - TTL_MIN));
  onProgress?.(0, missing.length);
  let complete = true;
  for (let i = 0; i < missing.length; i += 75) {
    if (signal?.aborted) { complete = false; break; }
    const chunk = missing.slice(i, i + 75);
    let found: ScryfallPriced[];
    try {
      found = await collectionCall(chunk);
    } catch {
      complete = false;
      break;
    }
    // Store each card under the key it was asked for (by printing or name), plus its ID
    const asked = new Set(chunk.map(identKey));
    for (const c of found) {
      const row: Row = [num(c.prices?.usd), num(c.prices?.usd_foil), num(c.prices?.usd_etched),
        (c.colors ?? c.card_faces?.[0]?.colors ?? []).join(""), mainType(c.type_line), minute()];
      rows[`id:${c.id}`] = row;
      const printing = `p:${c.set}/${c.collector_number}`;
      if (asked.has(printing)) rows[printing] = row;
      for (const n of [c.name, ...(c.card_faces ?? []).map(f => f.name)]) {
        if (asked.has(`n:${n.toLowerCase()}`)) rows[`n:${n.toLowerCase()}`] = row;
      }
    }
    // Cards Scryfall couldn't find get an empty row, so they aren't asked for again
    for (const m of chunk) rows[identKey(m)] ??= [null, null, null, "", "Other", minute()];
    onProgress?.(Math.min(i + 75, missing.length), missing.length);
    if ((i / 75) % 10 === 9) writeCache(rows); // a long run survives leaving the page
  }
  if (missing.length) writeCache(rows);
  return { rows, complete };
}

/** The price of one copy: the foil price for a foil copy, falling back to whatever finish exists. */
function pick(row: Row | undefined, foil: boolean): number | null {
  if (!row) return null;
  const [usd, usdFoil, etched] = row;
  return foil ? usdFoil ?? etched ?? usd : usd ?? usdFoil ?? etched;
}

export interface DeckValue {
  /** Market value of the commander(s) and main deck */
  total: number;
  /** Price of one copy of each card, by `${board}|${name}`; null = no price */
  each: Map<string, number | null>;
  /** Cards with no price (counted as $0) */
  unpriced: number;
}

export const valueKey = (c: Pick<DeckCardEntry, "board" | "name">) => `${c.board}|${c.name}`;

/** Values for several decks with one shared, deduplicated lookup. */
export async function deckValues(decks: { id: string; cards?: DeckCardEntry[] }[]): Promise<Record<string, DeckValue>> {
  const all = decks.flatMap(d => d.cards ?? []);
  const { rows } = await fetchRows(all.map(cardIdent));
  const out: Record<string, DeckValue> = {};
  for (const d of decks) {
    const each = new Map<string, number | null>();
    let total = 0, unpriced = 0;
    for (const c of d.cards ?? []) {
      const price = pick(rows[identKey(cardIdent(c))], !!c.foil);
      each.set(valueKey(c), price);
      if (c.board === "sideboard") continue;
      if (price == null) unpriced += c.qty;
      else total += price * c.qty;
    }
    out[d.id] = { total, each, unpriced };
  }
  return out;
}

/** Price rows by Scryfall ID */
export type PriceRows = Record<string, Row>;

/** What this browser last heard about every printing, however old, to show while newer prices load. */
export const knownPrintings = (): PriceRows => byId(readCache());
const byId = (rows: Record<string, Row>): PriceRows => Object.fromEntries(Object.entries(rows).flatMap(([k, r]) => (k.startsWith("id:") ? [[k.slice(3), r]] : [])));

/**
 * Today's prices for printings (Scryfall IDs). The collection can run to thousands, so
 * onProgress reports how many are done and `signal` stops asking.
 */
export async function pricePrintings(ids: string[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ rows: PriceRows; complete: boolean }> {
  const { rows, complete } = await fetchRows(ids.map(id => ({ id })), onProgress, signal);
  return { rows: byId(rows), complete };
}

/** The price of one copy of a printing in a finish; null when there is none. */
export const printingPrice = (row: Row | undefined, finish?: "foil" | "etched"): number | null =>
  !row ? null : finish === "etched" ? row[2] ?? row[1] ?? row[0] : pick(row, finish === "foil");

/** What a card in the collection is worth, one copy. A proxy is worth nothing. */
export const cardPrice = (rows: PriceRows | null, c: { id: string; f?: "foil" | "etched"; proxy?: boolean }): number | null => (c.proxy ? 0 : printingPrice(rows?.[c.id], c.f));

export const formatPrice = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
