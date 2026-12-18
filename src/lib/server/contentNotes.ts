// Content warnings for a play box or a deck, from the index scripts/build_content_notes.py makes.
// Server-only: the index is read from disk, so a page gets just its own cards.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDoc } from "./firestore";
import { jumpstartProduct } from "@/lib/boxTypes";
import type { ContentNotes } from "@/lib/contentNotes";
import type { Deck } from "@/lib/decks";

interface Index {
  topics: { id: string; label: string }[];
  /** Set code -> topic number -> names of the cards its packs can hold */
  sets: Record<string, Record<string, string[]>>;
  /** Fixed product (Jumpstart, Beginner Box) -> topic number -> names of its own cards */
  products: Record<string, Record<string, string[]>>;
  /** Scryfall ID of a printing -> its name and topic numbers */
  cards: Record<string, [string, number[]]>;
}

let loading: Promise<Index> | null = null;
// The path is spelled out so the build bundles only this file. Never read public/ here: a traced
// public/ file made App Hosting skip copying the rest of public/, and every image went missing.
const index = () => (loading ??= readFile(path.join(process.cwd(), "data", "content-notes.json"), "utf8").then(s => JSON.parse(s) as Index).catch(e => { loading = null; throw e; }));

function list(topics: Index["topics"], found: Map<number, Set<string>>): ContentNotes {
  return { checked: true, warnings: topics.flatMap((t, i) => {
    const cards = found.get(i);
    return cards ? [{ ...t, cards: [...cards].sort((a, b) => a.localeCompare(b)) }] : [];
  }) };
}

function add(found: Map<number, Set<string>>, topic: number, names: string[]) {
  const cards = found.get(topic) ?? new Set<string>();
  for (const n of names) cards.add(n);
  found.set(topic, cards);
}

/** For exact printings, by Scryfall ID: the same card can have harmless art in another set. */
export async function notesForCards(ids: Iterable<string>): Promise<ContentNotes> {
  const { topics, cards } = await index(), found = new Map<number, Set<string>>();
  for (const id of ids) {
    const [name, about] = cards[id] ?? ["", []];
    for (const t of about) add(found, t, [name]);
  }
  return list(topics, found);
}

/** For everything that can come out of a box's packs, or the exact cards of a fixed product. */
export async function notesForBox(box: { type?: string; setCode?: string }): Promise<ContentNotes> {
  const { topics, sets, products } = await index(), found = new Map<number, Set<string>>();
  const product = jumpstartProduct(box.type, box.setCode);
  if (product) {
    if (!Object.hasOwn(products, product)) return { checked: false, warnings: [] };
    for (const [t, names] of Object.entries(products[product])) add(found, Number(t), names);
    return list(topics, found);
  }
  const codes = (box.setCode ?? "").split(",").map(s => s.trim().toUpperCase()).filter(s => Object.hasOwn(sets, s));
  if (!codes.length) return { checked: false, warnings: [] };
  for (const code of codes) for (const [t, names] of Object.entries(sets[code])) add(found, Number(t), names);
  return list(topics, found);
}

/** A deck card's printing: saved with it, or read from the picture it shows. */
const printingOf = (c: Deck["cards"][number]) => c.image?.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?.[0] ?? c.printing;

/** For a deck's own printings. */
export const notesForDeck = (cards: Deck["cards"]) => notesForCards(cards.flatMap(c => printingOf(c) ?? []));

/** Null when there is no such box or deck. */
export async function contentNotes(kind: "box" | "deck", id: string): Promise<ContentNotes | null> {
  if (kind === "box") {
    const box = await getDoc<{ type?: string; setCode?: string }>(`playBoxes/${id}`);
    return box && notesForBox(box.data);
  }
  const deck = await getDoc<Deck>(`decks/${id}`);
  return deck && notesForDeck(deck.data.cards ?? []);
}
