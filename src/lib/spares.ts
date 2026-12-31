// Spare copies (/collection/spares): what is past the copies the owner keeps of a card and in no deck, and
// what it would bring. Only ever a suggestion: nothing is sold or moved from here by itself.

import { cardKey } from "./cardName";
import { addTo, isList, rowKey, type CollectionBinder, type CollectionCard } from "./collection";
import { isBasic } from "./deckCopies";
import { stapleBinder, tradeBinder, type PutAwayRules } from "./putAway";
import { kingdomBuys, kingdomPays, type KingdomRows } from "./storePrices";

/** Kept with the choices for putting away, in users/{uid}/settings/putaway */
export interface SpareRules {
  /** Copies to keep of each card, on top of those in decks */
  keep: number;
  /** Show spares worth at least this much each */
  over: number;
  /** Keep the dearest copies and let go of the cheapest. Left out: the other way round. */
  nice?: boolean;
  /** Cards never to offer, by front name */
  hide?: string[];
}
export const START_SPARES: SpareRules = { keep: 4, over: 1 };

export interface Spare { at: string; from: string; key: string; binder: string; card: CollectionCard; /** Copies that can go */ q: number; /** Market price of one */ each: number; /** Copies outside decks, of any printing */ loose: number }
export interface Spares { list: Spare[]; /** Spares worth less than the owner looks at */ small: { q: number; usd: number }; /** Spares without a price */ unpriced: number; hidden: string[] }

/**
 * What could go, dearest first. `binders` should have every deck in its place (lib/deckPlaces.ts), so
 * the copies a deck uses aren't counted. The trade binder is left out: those were picked before.
 */
export function sparesOf(binders: CollectionBinder[], rules: PutAwayRules, price: (c: CollectionCard) => number | null): Spares {
  const { keep, over, nice, hide = [] } = { ...START_SPARES, ...rules.spares }, trade = tradeBinder(binders, rules)?.id, staples = stapleBinder(binders, rules.staples)?.id, no = new Set(hide);
  const by = new Map<string, Spare[]>(), out: Spares = { list: [], small: { q: 0, usd: 0 }, unpriced: 0, hidden: hide };
  for (const b of binders) {
    if (isList(b) || b.kind === "deck" || b.id === trade) continue;
    for (const c of addTo(b.cards, [])) {
      if (c.proxy || !(c.q > 0) || isBasic(c.n)) continue;
      const k = cardKey(c.n), l = by.get(k) ?? [], key = rowKey(c);
      l.push({ at: `${b.id}/${key}`, from: b.id, key, binder: b.binder, card: c, q: c.q, each: price(c) ?? -1, loose: 0 });
      by.set(k, l);
    }
  }
  for (const [k, l] of by) {
    if (no.has(k)) continue;
    const loose = l.reduce((n, x) => n + x.q, 0);
    let spare = loose - keep;
    // The staples binder is what new decks are made from, so its copies are the last to go
    l.sort((a, b) => Number(a.from === staples) - Number(b.from === staples) || (nice ? a.each - b.each : b.each - a.each));
    for (const x of l) {
      const q = Math.min(spare, x.q);
      if (q <= 0) break;
      spare -= q;
      if (x.each < 0) out.unpriced += q;
      else if (x.each < over) { out.small.q += q; out.small.usd += q * x.each; }
      else out.list.push({ ...x, q, loose });
    }
  }
  out.list.sort((a, b) => b.each * b.q - a.each * a.q || a.card.n.localeCompare(b.card.n));
  return out;
}

/** The cards that were put aside already, in the trade binder */
export function asideOf(binders: CollectionBinder[], rules: PutAwayRules, price: (c: CollectionCard) => number | null): Spare[] {
  const b = tradeBinder(binders, rules);
  return !b ? [] : addTo(b.cards, []).filter(c => !c.proxy && c.q > 0).map(c => { const key = rowKey(c); return { at: `${b.id}/${key}`, from: b.id, key, binder: b.binder, card: c, q: c.q, each: price(c) ?? 0, loose: c.q }; })
    .sort((a, b) => b.each * b.q - a.each * a.q || a.card.n.localeCompare(b.card.n));
}

/** What Card Kingdom would take of some cards, and pay for each near mint copy, by row. It wants only so many of a printing. */
export function kingdomTakes(cards: Spare[], rows: KingdomRows | null): Map<string, { q: number; each: number }> {
  const left = new Map<string, number>(), out = new Map<string, { q: number; each: number }>();
  for (const x of cards) {
    const c = x.card, each = kingdomPays(rows, c) ?? 0;
    // It buys English cards as they were printed
    if (!(each > 0) || c.l || c.signed || c.altered || c.misprint) continue;
    const k = `${c.id}|${c.f ?? ""}`, had = left.get(k) ?? kingdomBuys(rows, c), q = Math.min(x.q, had);
    left.set(k, had - q);
    if (q > 0) out.set(x.at, { q, each });
  }
  return out;
}

const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
/** Its import takes this many lines at a time */
export const KINGDOM_LINES = 500;
/** A list for Card Kingdom's sell cart: name, edition as it calls it, whether foil, and how many. `known`: "name|edition" by printing. */
export function kingdomList(cards: Spare[], takes: ReturnType<typeof kingdomTakes>, known: Record<string, string>): { text: string; lines: number; cards: number; left: number } {
  const l = cards.flatMap(x => { const t = takes.get(x.at); if (!t) return []; const [name = x.card.n, edition = x.card.sn] = known[x.card.id]?.split("|") ?? []; return [{ line: [cell(name), cell(edition), x.card.f ? 1 : 0, t.q].join(","), q: t.q }]; }), go = l.slice(0, KINGDOM_LINES);
  return { text: ["title,edition,foil,quantity", ...go.map(x => x.line)].join("\n"), lines: go.length, cards: go.reduce((n, x) => n + x.q, 0), left: l.length - go.length };
}
