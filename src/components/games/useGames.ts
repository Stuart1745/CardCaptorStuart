"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, getDocs, setDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { db } from "@/lib/firebase";
import type { Deck } from "@/lib/decks";
import type { Game } from "@/lib/games";

/** Where the game log is kept. */
export interface GamesApi {
  load(): Promise<Game[]>;
  save(g: Game): Promise<void>;
  remove(id: string): Promise<void>;
  decks(): Promise<Deck[]>;
}

/** The owner's game log. `api` is null for anyone else, and until it is known who is asking. */
export function useGamesApi(): { api: GamesApi | null; loading: boolean } {
  const { user, loading } = useAuth(), uid = isAdminUser(user) ? user!.uid : null;
  const api = useMemo<GamesApi | null>(() => {
    if (!uid || !db) return null;
    const at = (id: string) => doc(db!, "users", uid, "games", id);
    return {
      load: async () => (await getDocs(collection(db!, "users", uid, "games"))).docs.map(d => ({ ...d.data(), id: d.id }) as Game),
      // The database refuses undefined, so what wasn't filled in is left out
      save: ({ id, ...g }) => setDoc(at(id), JSON.parse(JSON.stringify(g))),
      remove: id => deleteDoc(at(id)),
      decks: async () => (await getDocs(collection(db!, "decks"))).docs.map(d => ({ id: d.id, ...d.data() }) as Deck).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [uid]);
  return { api, loading };
}

/** The games, for showing a deck's record. Empty until loaded, and for anyone but the owner. */
export function useGames(): Game[] | null {
  const { api } = useGamesApi(), [games, setGames] = useState<Game[] | null>(null);
  useEffect(() => {
    let gone = false;
    api?.load().then(g => { if (!gone) setGames(g); }).catch(() => { /* the deck shows without its record */ });
    return () => { gone = true; };
  }, [api]);
  return games;
}
