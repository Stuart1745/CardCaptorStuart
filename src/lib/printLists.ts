// Lists to print: a deck list for a tournament, and what the collection is worth for an insurer. No network here.

import { isList, type CollectionBinder, type CollectionCard } from "./collection";
import type { Deck, DeckCardEntry } from "./decks";

// --- Deck lists ---

export interface SheetLine { qty: number; name: string; /** Cards opened, on a sealed list */ pool?: number; set?: string }
export interface DeckSheet { commander: SheetLine[]; main: SheetLine[]; side: SheetLine[]; /** Cards in each, as the organizer counts them */ mainCount: number; sideCount: number }
const isBasic = (c: Pick<DeckCardEntry, "type">) => /\bBasic\b/.test(c.type);
/** Judges look names up from A to Z, so that's the order, with basic lands last. Copies of different printings are one line. */
export function deckSheet(deck: Pick<Deck, "cards">): DeckSheet {
  const lines = (board: DeckCardEntry["board"]) => {
    const by = new Map<string, SheetLine & { basic: boolean }>();
    for (const c of deck.cards ?? []) { if (c.board !== board) continue; const l = by.get(c.name); if (l) l.qty += c.qty; else by.set(c.name, { qty: c.qty, name: c.name, basic: isBasic(c) }); }
    return [...by.values()].sort((a, b) => Number(a.basic) - Number(b.basic) || a.name.localeCompare(b.name)).map(l => ({ qty: l.qty, name: l.name }));
  };
  const n = (l: SheetLine[]) => l.reduce((s, x) => s + x.qty, 0), commander = lines("commander"), main = lines("main"), side = lines("sideboard");
  return { commander, main, side, mainCount: n(main) + n(commander), sideCount: n(side) };
}
/** A sealed or draft pool on one list: how many of each were opened and how many are played. Basics from the land box count as played only. */
export function poolSheet(deck: Pick<Deck, "cards">, basics: string[] = []): { lines: SheetLine[]; played: number; opened: number } {
  const s = deckSheet(deck), by = new Map<string, { name: string; main: number; side: number }>();
  for (const [k, l] of [["main", s.main], ["side", s.side]] as const) for (const x of l) { const had = by.get(x.name) ?? { name: x.name, main: 0, side: 0 }; had[k] += x.qty; by.set(x.name, had); }
  const added = new Set(basics), last = (n: string) => Number(added.has(n));
  const lines = [...by.values()].sort((a, b) => last(a.name) - last(b.name) || a.name.localeCompare(b.name)).map(x => ({ qty: x.main, name: x.name, pool: x.main + x.side }));
  return { lines, played: s.mainCount, opened: lines.reduce((n, l) => n + (l.pool ?? 0), 0) };
}

// --- What the collection is worth ---

export interface ReportRow { card: CollectionCard; qty: number; each: number; total: number; binders: string[]; /** Average paid for the copies with a price noted */ paid?: number }
export interface Report {
  rows: ReportRow[]; /** Cards below the limit, which aren't named one by one */ small: { cards: number; worth: number };
  /** Copies nothing is known about the price of */ unpriced: number;
  binders: { name: string; cards: number; worth: number }[]; cards: number; worth: number; paid: number; /** Copies with a price paid noted */ paidFor: number;
}
/** Everything owned, dearest first. `from`: the least one copy is worth to be named. Wish lists and proxies aren't owned cards, so they're left out. */
export function valueReport(binders: CollectionBinder[], priceOf: (c: CollectionCard) => number | null, from: number): Report {
  const rows = new Map<string, ReportRow & { cost: number; of: number }>(), r: Report = { rows: [], small: { cards: 0, worth: 0 }, unpriced: 0, binders: [], cards: 0, worth: 0, paid: 0, paidFor: 0 };
  for (const b of binders) {
    if (isList(b)) continue;
    const sum = { name: b.binder, cards: 0, worth: 0 };
    for (const c of b.cards) {
      if (c.proxy) continue;
      const each = priceOf(c);
      sum.cards += c.q; if (c.p !== undefined) { r.paid += c.p * c.q; r.paidFor += c.q; }
      if (each === null) { r.unpriced += c.q; continue; }
      sum.worth += each * c.q;
      if (each < from) { r.small.cards += c.q; r.small.worth += each * c.q; continue; }
      const key = [c.id, c.f ?? "", c.c ?? "", c.l ?? ""].join("|"), had = rows.get(key), of = c.p === undefined ? 0 : c.q, cost = (c.p ?? 0) * c.q;
      if (had) { had.qty += c.q; had.total += each * c.q; had.of += of; had.cost += cost; if (!had.binders.includes(b.binder)) had.binders.push(b.binder); }
      else rows.set(key, { card: c, qty: c.q, each, total: each * c.q, binders: [b.binder], of, cost });
    }
    if (sum.cards) { r.binders.push(sum); r.cards += sum.cards; r.worth += sum.worth; }
  }
  r.rows = [...rows.values()].map(({ of, cost, ...x }) => ({ ...x, ...(of ? { paid: cost / of } : {}) })).sort((a, b) => b.each - a.each || a.card.n.localeCompare(b.card.n));
  r.binders.sort((a, b) => b.worth - a.worth);
  return r;
}
