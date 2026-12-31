"use client";

import { useEffect, useMemo, useState } from "react";
import type { CollectionBinder } from "@/lib/collection";
import { inDecks } from "@/lib/deckPlaces";
import type { Deck } from "@/lib/decks";

/** The collection with every deck that is together in its place, so what is in one isn't taken to be free. Null until both are in. */
export function useInDecks(load: () => Promise<Deck[]>, binders: CollectionBinder[] | null, but?: string): { binders: CollectionBinder[] | null; decks: Deck[] | null; failed: boolean } {
  const [decks, setDecks] = useState<Deck[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; load().then(l => { if (live) setDecks(l); }, () => { if (live) setFailed(true); }); return () => { live = false; }; }, [load]);
  const placed = useMemo(() => (!binders ? null : decks ? inDecks(binders, decks, but) : failed ? binders : null), [binders, decks, failed, but]);
  return { binders: placed, decks, failed };
}
export const DECKS_FAILED = "Your Deck Hub couldn't be loaded, so cards that are in a deck may show as free. Reload to try again.";
