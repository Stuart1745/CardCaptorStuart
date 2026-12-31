"use client";

import { useMemo } from "react";
import type { User } from "firebase/auth";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { packCards, unpackCards, type Brew, type Package } from "@/lib/brew";
import type { Deck } from "@/lib/decks";
import { db } from "@/lib/firebase";
import { keepDeck } from "../decks/historyApi";

type Kept<T> = Omit<T, "cards" | "id"> & { cards: string };
/** The owner's decks in the making and their packages, and the Deck Hub they end up in */
export interface BrewApi {
  brews: { load(): Promise<Brew[]>; one(id: string): Promise<Brew | null>; save(b: Brew): Promise<void>; remove(id: string): Promise<void> };
  packages: { load(): Promise<Package[]>; save(p: Package): Promise<void>; remove(id: string): Promise<void> };
  hub: {
    load(): Promise<Deck[]>; one(id: string): Promise<Deck | null>;
    /** Leaves what isn't given as it is on the deck. New cards: the deck as it was goes to its history first. `drop` takes fields off it. */
    save(id: string, deck: Partial<Deck>, drop?: (keyof Deck)[]): Promise<void>;
  };
}

export function brewApi(user: User): BrewApi {
  const at = (what: "brews" | "packages", id: string) => doc(db!, "users", user.uid, what, id);
  // The database refuses undefined, so what isn't there is left out
  const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const all = async <T extends Brew | Package>(what: "brews" | "packages") => (await getDocs(collection(db!, "users", user.uid, what))).docs.map(d => { const k = d.data() as Kept<T>; return { ...k, id: d.id, cards: unpackCards(k.cards) } as unknown as T; });
  const save = (what: "brews" | "packages", { id, cards, ...rest }: Brew | Package) => setDoc(at(what, id), plain({ ...rest, cards: packCards(cards) }));
  return {
    brews: {
      load: async () => (await all<Brew>("brews")).sort((a, b) => b.at.localeCompare(a.at)),
      one: async id => { const d = await getDoc(at("brews", id)); if (!d.exists()) return null; const k = d.data() as Kept<Brew>; return { ...k, id, cards: unpackCards(k.cards) }; },
      save: b => save("brews", b), remove: id => deleteDoc(at("brews", id)),
    },
    packages: { load: async () => (await all<Package>("packages")).sort((a, b) => a.name.localeCompare(b.name)), save: p => save("packages", p), remove: id => deleteDoc(at("packages", id)) },
    hub: {
      load: async () => (await getDocs(collection(db!, "decks"))).docs.map(d => ({ ...d.data(), id: d.id }) as Deck).sort((a, b) => a.name.localeCompare(b.name)),
      one: async id => { const d = await getDoc(doc(db!, "decks", id)); return d.exists() ? { ...d.data(), id: d.id } as Deck : null; },
      save: async (id, deck, drop) => {
        const at = doc(db!, "decks", id), data = plain(deck);
        if (deck.cards) await keepDeck(user, id, "builder");
        await setDoc(at, data, { merge: true });
        if (drop?.length) await updateDoc(at, Object.fromEntries(drop.map(k => [k, deleteField()])));
      },
    },
  };
}

export function useBrewApi(): BrewApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => (user && admin && db ? brewApi(user) : null), [user, admin]);
}
