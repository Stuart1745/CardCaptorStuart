"use client";

import { brewCard, stockOf, type BrewCard, type Shelf } from "@/lib/brew";
import { cardKey } from "@/lib/cardName";
import { cardIdent, collectionCall, scryfallGet } from "@/lib/cardPrices";
import type { Card } from "@/lib/cardSearch";
import type { Deck, ParsedLine } from "@/lib/decks";

const known = new Map<string, Card | null>();
/** What was found earlier, without asking */
export const knownCard = (name: string) => known.get(cardKey(name)) ?? undefined;
/** Whether a card was looked for, found or not */
export const askedFor = (name: string) => known.has(cardKey(name));
export const learn = (cards: Card[]) => { for (const c of cards) known.set(cardKey(c.name), c); };
/** The least a card costs, of the printing it was found as (searches ask for the cheapest) */
export const priceOf = (c: Pick<Card, "prices"> | undefined): number | undefined => {
  const l = [c?.prices.usd, c?.prices.usd_foil, c?.prices.usd_etched].flatMap(p => (p ? [parseFloat(p)] : []));
  return l.length ? Math.min(...l) : undefined;
};

/** Cards by name, each as its cheapest printing that can be played. Twenty a search, kept while the site is open. */
export async function cardsByName(names: string[], signal?: AbortSignal): Promise<Map<string, Card>> {
  const ask = [...new Set(names.map(cardKey))].filter(n => !known.has(n));
  for (let i = 0; i < ask.length; i += 20) {
    const part = ask.slice(i, i + 20), q = `(${part.map(n => (n.includes('"') ? `!'${n}'` : `!"${n}"`)).join(" or ")}) game:paper -st:memorabilia -border:gold -is:oversized prefer:usd-low`;
    const r = await scryfallGet<{ data: Card[] }>(`/cards/search?unique=cards&q=${encodeURIComponent(q)}`, signal);
    for (const n of part) known.set(n, null);
    learn(r?.data ?? []);
  }
  return new Map(names.flatMap(n => { const c = knownCard(n); return c ? [[cardKey(n), c] as const] : []; }));
}

/** Lines of a list as cards for a deck. A printing that is named is kept; otherwise it is one the owner has, or the cheapest. */
export async function fromLines(lines: ParsedLine[], shelf: Shelf | null): Promise<{ cards: BrewCard[]; missed: string[] }> {
  const exact = lines.filter(l => l.set && l.number), found = new Map<ParsedLine, Card>();
  for (let i = 0; i < exact.length; i += 75) {
    const part = exact.slice(i, i + 75), got = await collectionCall<Card>(part.map(l => ({ set: l.set!, collector_number: l.number! })));
    for (const l of part) { const c = got.find(c => c.set === l.set && c.collector_number.toLowerCase() === l.number!.toLowerCase() && cardKey(c.name) === cardKey(l.name)); if (c) found.set(l, c); }
  }
  const rest = lines.filter(l => !found.has(l)), byName = rest.length ? await cardsByName(rest.map(l => l.name)) : new Map<string, Card>();
  const cards = lines.flatMap(l => {
    const own = found.get(l), c = own ?? byName.get(cardKey(l.name));
    return c ? [{ ...brewCard(c, { qty: l.qty, board: l.board, tags: l.tags, foil: l.foil, copy: own ? undefined : stockOf(shelf, c.name)?.copy }), ...(l.key ? { key: true } : {}) }] : [];
  });
  return { cards, missed: rest.filter(l => !byName.has(cardKey(l.name))).map(l => l.name) };
}

/** A deck of the Deck Hub as the builder has it */
export async function fromHub(deck: Deck): Promise<{ cards: BrewCard[]; missed: string[] }> {
  const l = deck.cards ?? [], got: Card[] = [], ids = l.map(cardIdent);
  for (let i = 0; i < ids.length; i += 75) got.push(...await collectionCall<Card>(ids.slice(i, i + 75)));
  const lost = l.filter((c, i) => { const id = ids[i]; return !got.some(g => ("id" in id ? g.id === id.id : cardKey(g.name) === cardKey(c.name))); }), more = lost.length ? await cardsByName(lost.map(c => c.name)) : new Map<string, Card>();
  const cards = l.flatMap((c, i) => {
    const id = ids[i], g = got.find(g => ("id" in id ? g.id === id.id : cardKey(g.name) === cardKey(c.name))) ?? more.get(cardKey(c.name));
    return g ? [{ ...brewCard(g, { qty: c.qty, board: c.board, tags: c.tags, foil: c.foil }), ...(c.key ? { key: true } : {}) }] : [];
  });
  return { cards, missed: l.filter(c => !cards.some(x => cardKey(x.name) === cardKey(c.name))).map(c => c.name) };
}
