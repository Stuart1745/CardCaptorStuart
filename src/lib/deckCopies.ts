// Which of the owner's cards could go in a deck, and what is missing.

import { addTo, isList, rowKey, type CardPick, type CollectionBinder, type CollectionCard } from "./collection";

/** A card the deck wants. `id` is the printing it was built with. */
export interface Need { name: string; qty: number; id?: string; foil?: boolean }
export interface Options {
  /** Only the deck's own printing and finish will do */
  exact: boolean;
  /** Cards in other decks may be used too */
  otherDecks: boolean;
}
export interface Copies {
  need: Need;
  /** Already in this deck in the collection */
  here: number;
  /** Copies elsewhere that would complete it, best first */
  picks: (CardPick & { binder: string })[];
  missing: number;
}

/** Two-faced cards are sometimes listed by their front face only */
const front = (name: string) => name.split(" // ")[0].trim().toLowerCase();
const BASICS = new Set(["plains", "island", "swamp", "mountain", "forest", "wastes"].flatMap(n => [n, `snow-covered ${n}`]));
export const isBasic = (name: string) => BASICS.has(front(name));

/** The deck in the collection that stands for a deck on the site */
export const deckBinder = (binders: CollectionBinder[], name: string) => binders.find(b => b.kind === "deck" && b.binder.trim().toLowerCase() === name.trim().toLowerCase());

export function findCopies(needs: Need[], binders: CollectionBinder[], deckName: string, { exact, otherDecks }: Options): Copies[] {
  const own = deckBinder(binders, deckName);
  const by = new Map<string, { b: CollectionBinder; c: CollectionCard; left: number }[]>();
  for (const b of binders) {
    if (isList(b) || (b.kind === "deck" && b !== own && !otherDecks)) continue;
    for (const c of addTo(b.cards, [])) {
      if (c.proxy && b !== own) continue;
      by.set(front(c.n), [...(by.get(front(c.n)) ?? []), { b, c, left: c.q }]);
    }
  }
  return needs.map(need => {
    const same = (c: CollectionCard) => (!need.id || c.id === need.id) && !!c.f === !!need.foil;
    const rank = ({ b, c }: { b: CollectionBinder; c: CollectionCard }) => (same(c) ? 0 : c.id === need.id ? 1 : 2) + (b.kind === "deck" ? 4 : 0);
    const all = (by.get(front(need.name)) ?? []).filter(x => x.b === own || !exact || same(x.c));
    let still = need.qty, here = 0;
    for (const x of all) if (x.b === own) { const n = Math.min(still, x.left); x.left -= n; still -= n; here += n; }
    const picks: Copies["picks"] = [];
    for (const x of all.filter(x => x.b !== own).sort((a, b) => rank(a) - rank(b))) {
      const n = Math.min(still, x.left);
      if (!n) continue;
      x.left -= n; still -= n;
      picks.push({ from: x.b.id, key: rowKey(x.c), q: n, binder: x.b.binder });
    }
    return { need, here, picks, missing: still };
  });
}
