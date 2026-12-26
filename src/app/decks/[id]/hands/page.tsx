"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { ArrowLeft, Loader2 } from "lucide-react";
import { PracticeHands } from "@/components/hands/PracticeHands";
import { DEFAULT_DECKS, type Deck } from "@/lib/decks";
import { db } from "@/lib/firebase";
import { HAND, libraryOf } from "@/lib/hands";

export default function HandsPage() {
  const id = useParams().id as string;
  const [deck, setDeck] = useState<Deck | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    const builtIn = DEFAULT_DECKS.find(d => d.id === id) ?? null;
    (async () => {
      const snap = db ? await getDoc(doc(db, "decks", id)).catch(() => null) : null;
      if (!gone) setDeck(snap?.exists() ? { id: snap.id, ...snap.data() } as Deck : builtIn);
    })();
    return () => { gone = true; };
  }, [id]);
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <Link href={`/decks/${encodeURIComponent(id)}`} className="inline-flex items-center gap-2 text-sm text-paper-500 dark:text-paper-400 hover:text-sakura-600 dark:hover:text-sakura-400 mb-5"><ArrowLeft className="w-4 h-4" aria-hidden /> Back to {deck?.name ?? "the deck"}</Link>
        <h1 className="text-2xl sm:text-3xl font-brand font-bold mb-6"><span className="washi">Practice hands</span></h1>
        {deck === undefined ? <p role="status" className="flex items-center gap-2 text-paper-600 dark:text-paper-300"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Shuffling…</p>
          : !deck ? <p>This deck doesn&apos;t exist or was deleted.</p>
          : libraryOf(deck).length < HAND ? <p>This deck needs at least seven cards to draw a hand.</p>
          : <PracticeHands deck={deck} />}
      </div>
    </main>
  );
}
