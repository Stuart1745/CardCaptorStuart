"use client";

import React, { useMemo } from "react";
import { useBrewApi } from "@/components/brew/useBrewApi";
import { SparesView } from "@/components/collection/SparesView";
import { putAwayApi } from "@/components/collection/putAwayApi";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { heldBy } from "@/lib/deckPlaces";
import { db } from "@/lib/firebase";

export default function Page() {
  const { api, uid } = useCollectionApi(), brews = useBrewApi();
  const own = useMemo(() => (uid && db ? putAwayApi(uid) : null), [uid]);
  // The decks that are together, and the ones being built: their cards aren't spare
  const decks = useMemo(() => brews && (async () => heldBy(...await Promise.all([brews.hub.load(), brews.brews.load()]))), [brews]);
  if (!api || !decks) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-5xl mx-auto"><SparesView api={api} own={own} decks={decks} /></div></main>;
}
