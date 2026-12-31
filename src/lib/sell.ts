// Selling and trading (/collection/sell): the cards the owner put in the trade binder by hand, and what they
// would bring. Nothing here picks or suggests a card: only the owner says what is for trade.

import { addTo, isList, rowKey, type CollectionBinder, type CollectionCard, type CollectionOp } from "./collection";
import { putAwayOps, tradeBinder, type PileRow, type PutAwayRules } from "./putAway";
import { kingdomBuys, kingdomPays, type KingdomRows } from "./storePrices";

/** A row of a binder. `each`: the market price of one. */
export interface SellRow { /** `binder/row` */ at: string; from: string; key: string; binder: string; card: CollectionCard; q: number; each: number }
const rows = (b: CollectionBinder, price: (c: CollectionCard) => number | null): SellRow[] =>
  addTo(b.cards, []).filter(c => c.q > 0).map(c => { const key = rowKey(c); return { at: `${b.id}/${key}`, from: b.id, key, binder: b.binder, card: c, q: c.q, each: price(c) ?? 0 }; });

/** What is in the trade binder, dearest first */
export function forSale(binders: CollectionBinder[], rules: PutAwayRules, price: (c: CollectionCard) => number | null): SellRow[] {
  const b = tradeBinder(binders, rules);
  return !b ? [] : rows(b, price).filter(x => !x.card.proxy).sort((a, b) => b.each * b.q - a.each * a.q || a.card.n.localeCompare(b.card.n));
}

/** Cards in the other binders with these words in their name, to put up for trade. Names that start that way come first. */
export function findOwn(binders: CollectionBinder[], rules: PutAwayRules, query: string): SellRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), trade = tradeBinder(binders, rules)?.id;
  if (words.join("").length < 2) return [];
  const starts = (x: SellRow) => Number(x.card.n.toLowerCase().startsWith(words.join(" ")));
  return binders.filter(b => !isList(b) && b.kind !== "deck" && b.id !== trade)
    .flatMap(b => rows({ ...b, cards: b.cards.filter(c => { const n = c.n.toLowerCase(); return !c.proxy && words.every(w => n.includes(w)); }) }, () => null))
    .sort((a, b) => starts(b) - starts(a) || a.card.n.localeCompare(b.card.n) || a.card.sn.localeCompare(b.card.sn) || a.card.cn.localeCompare(b.card.cn, "en", { numeric: true }));
}

/** The changes that put cards in the trade binder, making it if there is none */
export function tradeOps(picks: { from: string; key: string; q: number }[], binders: CollectionBinder[], rules: PutAwayRules): { name: string; ops: CollectionOp[] } {
  const b = tradeBinder(binders, rules), to = b ? { id: b.id, name: b.binder } : { name: "Trade" }, cards = picks.filter(p => p.from !== b?.id && p.q > 0).map(p => ({ from: p.from, rk: p.key, q: p.q }) as PileRow);
  return { name: to.name, ops: cards.length ? putAwayOps([{ key: "trade", to, cards, why: "trade" }], binders) : [] };
}

/** What Card Kingdom would take of some cards, and pay for each near mint copy, by row. It wants only so many of a printing. */
export function kingdomTakes(cards: SellRow[], rows: KingdomRows | null): Map<string, { q: number; each: number }> {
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
export function kingdomList(cards: SellRow[], takes: ReturnType<typeof kingdomTakes>, known: Record<string, string>): { text: string; lines: number; cards: number; left: number } {
  const l = cards.flatMap(x => { const t = takes.get(x.at); if (!t) return []; const [name = x.card.n, edition = x.card.sn] = known[x.card.id]?.split("|") ?? []; return [{ line: [cell(name), cell(edition), x.card.f ? 1 : 0, t.q].join(","), q: t.q }]; }), go = l.slice(0, KINGDOM_LINES);
  return { text: ["title,edition,foil,quantity", ...go.map(x => x.line)].join("\n"), lines: go.length, cards: go.reduce((n, x) => n + x.q, 0), left: l.length - go.length };
}
