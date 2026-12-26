"use client";

import { useCallback, useEffect, useState } from "react";
import { collectionCall } from "@/lib/cardPrices";
import { checkDeck, factsFor, type DeckCheck, type FactCard, type Facts } from "@/lib/deckCheck";
import type { Deck } from "@/lib/decks";

/** Kept while the site is open, so going back to a deck doesn't ask again */
const known: Facts = new Map();
async function look(ids: string[]): Promise<Facts> {
  const missing = ids.filter(i => !known.has(i));
  for (let i = 0; i < missing.length; i += 75) for (const c of await collectionCall<FactCard>(missing.slice(i, i + 75).map(id => ({ id })))) known.set(c.id, c);
  return new Map(ids.flatMap(i => { const c = known.get(i); return c ? [[i, c] as const] : []; }));
}

export type CheckState = { step: "checking" } | { step: "failed"; again: () => void } | { step: "done"; check: DeckCheck };

/** Checks a deck once it has loaded. `deck` is null until then. */
export function useDeckCheck(deck: Deck | null): CheckState {
  const [state, setState] = useState<CheckState>({ step: "checking" }), [tries, setTries] = useState(0);
  const again = useCallback(() => { setState({ step: "checking" }); setTries(n => n + 1); }, []);
  useEffect(() => {
    if (!deck?.cards?.length) return;
    let gone = false;
    factsFor(deck.cards, look).then(
      f => { if (!gone) setState({ step: "done", check: checkDeck(deck, f, new Date().toLocaleDateString("en-CA")) }); },
      () => { if (!gone) setState({ step: "failed", again }); });
    return () => { gone = true; };
  }, [deck, tries, again]);
  return state;
}
