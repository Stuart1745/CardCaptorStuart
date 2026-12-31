// Which cards are in decks that are together, when the collection doesn't say so: a precon's cards are often
// kept with their set, and only the deck's own list tells that they are in a deck.

import type { Brew } from "./brew";
import { cardKey } from "./cardName";
import { isList, type CollectionBinder, type CollectionCard } from "./collection";
import { deckBinder, isBasic } from "./deckCopies";
import type { Deck } from "./decks";

const low = (s: string) => s.trim().toLowerCase();
/** The printing on a deck's list. Older lists only have it in the picture's address. */
export const printingOf = (c: Pick<Deck["cards"][number], "printing" | "image">) => c.printing ?? c.image?.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?.[0];

/** Every deck whose cards are spoken for: those on the hub, and those being built that aren't one of them, or are one that was taken apart. */
export const heldBy = (hub: Deck[], brews: Brew[]): Deck[] =>
  [...hub, ...brews.filter(b => !hub.some(d => d.id === b.deckId && !d.apart)).map(b => ({ id: b.id, name: b.name, format: b.format, cards: b.cards, thumbnail: "", colors: [] }))];

/**
 * The collection with a place for every deck on the hub that is together and has none of its own. Its cards are
 * taken out of the binders for it: the printings on its list first, then any other copy. Only for working out
 * what is free; nothing is moved. `but` is a deck to leave alone, the one that is being worked on.
 */
export function inDecks(binders: CollectionBinder[], decks: Pick<Deck, "id" | "name" | "cards" | "apart">[], but?: string): CollectionBinder[] {
  const built = decks.filter(d => !d.apart && d.id !== but && d.cards?.length && !deckBinder(binders, d.name));
  if (!built.length) return binders;
  type Copy = { c: CollectionCard; left: number };
  const byId = new Map<string, Copy[]>(), byName = new Map<string, Copy[]>(), copies = new Map<CollectionCard, Copy>(), put = <K,>(m: Map<K, Copy[]>, k: K, x: Copy) => { const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); };
  // Decks in the collection that go by another name than any on the hub: a card that is in one needn't be looked for in a binder
  const named = new Set(decks.map(d => low(d.name))), other = new Map<string, number>();
  for (const b of binders) for (const c of isList(b) ? [] : b.cards) {
    if (c.proxy || !(c.q > 0)) continue;
    if (b.kind === "deck") { if (!named.has(low(b.binder))) other.set(cardKey(c.n), (other.get(cardKey(c.n)) ?? 0) + c.q); continue; }
    const x = { c, left: c.q };
    copies.set(c, x); put(byId, c.id, x); put(byName, cardKey(c.n), x);
  }
  const needs = built.flatMap(d => d.cards.filter(c => c.board !== "sideboard" && !isBasic(c.name)).map(c => ({ d, c, q: c.qty, id: printingOf(c) }))), places = new Map(built.map(d => [d.id, [] as CollectionCard[]]));
  const take = (n: (typeof needs)[number], from: Copy[] | undefined, ok: (c: CollectionCard) => boolean = () => true) => {
    for (const x of from ?? []) {
      const q = Math.min(n.q, x.left);
      if (q > 0 && ok(x.c)) { x.left -= q; n.q -= q; places.get(n.d.id)!.push({ ...x.c, q }); }
    }
  };
  // Every deck gets its own printings before any of them takes just any copy
  for (const n of needs) if (n.id) take(n, byId.get(n.id), c => !!c.f === !!n.c.foil);
  for (const n of needs) if (n.id) take(n, byId.get(n.id));
  for (const n of needs) { const k = cardKey(n.c.name), q = Math.min(n.q, other.get(k) ?? 0); if (q > 0) { n.q -= q; other.set(k, other.get(k)! - q); } }
  for (const n of needs) take(n, byName.get(cardKey(n.c.name)));
  return [
    ...binders.map(b => ({ ...b, cards: b.cards.flatMap(c => { const x = copies.get(c); return !x || x.left === c.q ? [c] : x.left ? [{ ...c, q: x.left }] : []; }) })),
    ...built.map((d): CollectionBinder => ({ id: `hub:${d.id}`, binder: d.name.trim(), kind: "deck", rev: 0, cards: places.get(d.id)! })),
  ];
}
