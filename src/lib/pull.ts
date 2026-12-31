// The pull list (/collection/pull): which copies to take out of the binders for a deck, binder by binder.
// Nothing is moved in the collection until the owner says the cards are out.

import { cardKey } from "./cardName";
import { addTo, isList, newBinderId, rowKey, type CollectionBinder, type CollectionCard, type CollectionOp } from "./collection";
import { deckBinder, isBasic } from "./deckCopies";
import { printingOf } from "./deckPlaces";
import { isCommanderDeck, type Deck } from "./decks";

/** Copies to take out of one row of a binder */
export interface PullRow { /** `binder/row` */ at: string; from: string; key: string; q: number; card: CollectionCard }
/** What the owner did with a list so far. Kept in the browser. */
export interface PullState {
  /** Copies that are out, by row */
  got: Record<string, number>;
  /** Copies chosen over the ones that were picked: card to row */
  pick: Record<string, string>;
  /** Rows that weren't in their binder */
  lost: string[];
}
export const NO_PULL: PullState = { got: {}, pick: {}, lost: [] };
export interface PullPlan {
  rows: PullRow[];
  /** Copies in the deck's own place already */
  here: number;
  /** Copies there is no free card for, and the decks that have one */
  missing: { name: string; q: number; decks: string[] }[];
  /** Basic lands, which aren't looked for in binders */
  basics: { name: string; q: number }[];
}

/** A deck's cards that have to be there to play it. The sideboard of a deck of 100 is only a list of ideas. */
export const pullable = (deck: Pick<Deck, "cards" | "format">) => (deck.cards ?? []).filter(c => c.board !== "sideboard" || !isCommanderDeck(deck));

const odd = (c: CollectionCard) => Number(!!(c.f || c.signed || c.altered || c.misprint));
/**
 * Which copies to take. What is out already stays, then come the copies the owner chose, then the printings
 * on the list, then whichever copies mean the fewest binders to open. `last` are binders to leave for last.
 */
export function planPull(cards: Pick<Deck["cards"][number], "name" | "qty" | "printing" | "image" | "foil">[], binders: CollectionBinder[], deckName: string, state: PullState, last: (string | undefined)[] = []): PullPlan {
  type Need = { name: string; left: number; lines: { id?: string; f: boolean; q: number }[] };
  type Copy = { from: string; at: string; key: string; c: CollectionCard; left: number };
  const own = deckBinder(binders, deckName), needs = new Map<string, Need>(), basics = new Map<string, number>();
  for (const c of cards) {
    if (isBasic(c.name)) { basics.set(c.name, (basics.get(c.name) ?? 0) + c.qty); continue; }
    const k = cardKey(c.name), n = needs.get(k) ?? { name: c.name, left: 0, lines: [] };
    n.left += c.qty; n.lines.push({ id: printingOf(c), f: !!c.foil, q: c.qty }); needs.set(k, n);
  }
  const copies = new Map<string, Copy[]>(), decks = new Map<string, Set<string>>(), lost = new Set(state.lost);
  let here = 0;
  for (const b of binders) for (const c of isList(b) ? [] : addTo(b.cards, [])) {
    const k = cardKey(c.n), n = needs.get(k);
    if (!n || !(c.q > 0)) continue;
    if (b === own) { const q = Math.min(n.left, c.q); n.left -= q; here += q; continue; }
    if (c.proxy) continue;
    if (b.kind === "deck") { decks.set(k, (decks.get(k) ?? new Set()).add(b.binder)); continue; }
    const key = rowKey(c), at = `${b.id}/${key}`;
    if (!lost.has(at)) copies.set(k, [...(copies.get(k) ?? []), { from: b.id, at, key, c, left: c.q }]);
  }
  const rows = new Map<string, PullRow>(), used = new Set<string>();
  const take = (k: string, x: Copy | undefined, most = Infinity) => {
    const n = needs.get(k)!, q = x ? Math.min(n.left, x.left, most) : 0;
    if (!x || q <= 0) return;
    n.left -= q; x.left -= q; used.add(x.from);
    const had = rows.get(x.at);
    if (had) had.q += q; else rows.set(x.at, { at: x.at, from: x.from, key: x.key, q, card: x.c });
  };
  for (const [k, l] of copies) {
    for (const x of l) if (state.got[x.at]) take(k, x, state.got[x.at]);
    if (state.pick[k]) take(k, l.find(x => x.at === state.pick[k]));
  }
  for (const foil of [true, false]) for (const [k, l] of copies) for (const w of needs.get(k)!.lines) for (const x of l)
    if (w.id && x.c.id === w.id && (!foil || !!x.c.f === w.f)) take(k, x, w.q);
  // The rest: from binders that are open anyway, then the binder that has the most of what is left
  const wait = (id: string) => Number(last.includes(id));
  for (; ;) {
    const open = [...copies].filter(([k]) => needs.get(k)!.left > 0), n = new Map<string, number>();
    for (const [, l] of open) for (const id of new Set(l.filter(x => x.left > 0).map(x => x.from))) n.set(id, (n.get(id) ?? 0) + 1);
    const id = [...n].sort((a, b) => Number(used.has(b[0])) - Number(used.has(a[0])) || wait(a[0]) - wait(b[0]) || b[1] - a[1])[0]?.[0];
    if (!id) break;
    for (const [k, l] of open) {
      const listed = (x: Copy) => needs.get(k)!.lines.some(w => w.id === x.c.id && w.f === !!x.c.f);
      for (const x of l.filter(x => x.from === id).sort((a, b) => Number(listed(b)) - Number(listed(a)) || odd(a.c) - odd(b.c))) take(k, x);
    }
  }
  return {
    rows: [...rows.values()], here, basics: [...basics].map(([name, q]) => ({ name, q })),
    missing: [...needs].filter(([, n]) => n.left > 0).map(([k, n]) => ({ name: n.name, q: n.left, decks: [...decks.get(k) ?? []] })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Every other copy of a card that could be taken instead */
export const othersOf = (row: PullRow, binders: CollectionBinder[]): { at: string; binder: string; card: CollectionCard }[] =>
  binders.filter(b => !isList(b) && b.kind !== "deck").flatMap(b => addTo(b.cards, []).filter(c => !c.proxy && cardKey(c.n) === cardKey(row.card.n)).map(c => ({ at: `${b.id}/${rowKey(c)}`, binder: b.binder, card: c }))).filter(x => x.at !== row.at);

export interface PullShelf { binder: CollectionBinder; sets: { s: string; rows: PullRow[] }[]; q: number }
/** The rows by binder, most first, and in a binder by set, in the order the cards are filed */
export function byBinder(rows: PullRow[], binders: CollectionBinder[], file: (a: CollectionCard, b: CollectionCard) => number): PullShelf[] {
  const count = (l: PullRow[]) => l.reduce((n, r) => n + r.q, 0);
  return [...Map.groupBy(rows, r => r.from)].flatMap(([id, l]) => {
    const binder = binders.find(b => b.id === id);
    return binder ? [{ binder, q: count(l), sets: [...Map.groupBy(l, r => r.card.s)].map(([s, r]) => ({ s, rows: r.sort((a, b) => file(a.card, b.card)) })).sort((a, b) => count(b.rows) - count(a.rows) || a.s.localeCompare(b.s)) }] : [];
  }).sort((a, b) => b.q - a.q || a.binder.binder.localeCompare(b.binder.binder));
}

/** The rows that are out, as many copies of each as were taken */
export const pulled = (rows: PullRow[], got: PullState["got"]) => rows.flatMap(r => { const q = Math.min(r.q, got[r.at] ?? 0); return q ? [{ ...r, q }] : []; });
/** Put cards that are out where they go now, making that binder or deck if it isn't there */
export function pullOps(rows: PullRow[], to: { id?: string; name: string; kind?: "deck" }, binders: CollectionBinder[]): CollectionOp[] {
  const id = to.id ?? newBinderId(to.name, binders.map(b => b.id));
  return [...(to.id ? [] : [{ op: "create" as const, id, name: to.name, ...(to.kind ? { kind: to.kind } : {}) }]), { op: "move", to: id, picks: rows.map(({ from, key, q }) => ({ from, key, q })) }];
}
