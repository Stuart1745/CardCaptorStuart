"use client";

import React from "react";
import { collection, getDocs } from "firebase/firestore";
import { BuildView } from "@/components/build/BuildView";
import { useCollectionApi } from "@/components/collection/useCollectionApi";
import { db } from "@/lib/firebase";
import type { Deck } from "@/lib/decks";

const loadDecks = async () => (await getDocs(collection(db!, "decks"))).docs.map(d => ({ id: d.id, ...d.data() }) as Deck);

export default function BuildPage() {
  const { api } = useCollectionApi();
  if (!api) return null;
  return <main className="flex-1 bg-transparent p-4 md:p-8"><div className="max-w-7xl mx-auto"><BuildView api={api} loadDecks={loadDecks} /></div></main>;
}
