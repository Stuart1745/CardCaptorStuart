// Taking a deck apart: where its cards go in the collection.

import type { CollectionBinder } from "./collection";
import { homes, isPile, pilesOf, rowsOf, type Dest, type Pile, type PutAwayRules, type SetFacts } from "./putAway";

/**
 * A deck's cards sorted by where they go: each to the binder of its set, all to the pile that waits to be
 * put away, or all to one binder. A set without a binder goes to the pile, which is made if there is none.
 */
export function apartPiles(own: CollectionBinder, binders: CollectionBinder[], to: "pile" | { id: string } | { sets: SetFacts; rules: PutAwayRules }): Pile[] {
  const name = (id: string) => binders.find(b => b.id === id)?.binder ?? "", there = binders.find(isPile), pile: Dest = there ? { id: there.id, name: there.binder } : { name: "Unsorted" };
  const home = typeof to === "object" && "sets" in to ? homes(binders, to.sets, to.rules, [own.id]) : null;
  return pilesOf(rowsOf(own), c => {
    if (to === "pile") return pile;
    const id = "id" in to ? to.id : home!(c.s, c.sn);
    return id ? { id, name: name(id) } : pile;
  }, []);
}
