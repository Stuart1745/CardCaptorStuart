// Practice hands: a deck's opening hand, mulligans and draws, and the odds behind them.

import { isCommanderDeck, type Deck, type DeckCardEntry } from "@/lib/decks";

/** One card of the deck; `n` tells copies apart */
export interface HandCard { n: number; card: DeckCardEntry }
export interface Practice {
  library: HandCard[];
  hand: HandCard[];
  table: HandCard[];
  /** How many times the hand was sent back */
  mulligans: number;
  /** "bottom" while picking the cards a mulligan costs */
  step: "opening" | "bottom" | "playing";
  /** Turns drawn for since the hand was kept */
  turn: number;
}
type Random = () => number;
export const HAND = 7;

/** The cards that are shuffled up: not the commander, not the sideboard. */
export const libraryOf = (deck: Pick<Deck, "cards">): HandCard[] =>
  deck.cards.filter(c => c.board === "main").flatMap(card => Array.from({ length: card.qty }, () => card)).map((card, n) => ({ n, card }));

export function shuffle<T>(list: T[], random: Random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export const isLand = (c: DeckCardEntry) => c.type.includes("Land");
/** Lands first, then by cost, the way a hand is held */
const inOrder = (h: HandCard[]) => [...h].sort((a, b) => Number(isLand(b.card)) - Number(isLand(a.card)) || a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name));

const deal = (cards: HandCard[], mulligans: number, random: Random): Practice => {
  const all = shuffle(cards, random);
  return { library: all.slice(HAND), hand: inOrder(all.slice(0, HAND)), table: [], mulligans, step: "opening", turn: 0 };
};
export const newHand = (deck: Pick<Deck, "cards">, random: Random = Math.random) => deal(libraryOf(deck), 0, random);
export const mulligan = (p: Practice, random: Random = Math.random) => deal([...p.library, ...p.hand], p.mulligans + 1, random);

/** Cards to put on the bottom after so many mulligans. In Commander the first one is free. */
export const toBottom = (mulligans: number, deck: Pick<Deck, "format">) => Math.min(HAND, Math.max(0, mulligans - (isCommanderDeck(deck) ? 1 : 0)));

/** Keep the hand. `bottom` are the cards (by `n`) that go under the library. */
export const keep = (p: Practice, bottom: number[] = []): Practice =>
  ({ ...p, library: [...p.library, ...p.hand.filter(c => bottom.includes(c.n))], hand: p.hand.filter(c => !bottom.includes(c.n)), step: "playing" });

export const draw = (p: Practice, forTurn: boolean): Practice =>
  ({ ...p, turn: p.turn + (forTurn ? 1 : 0), library: p.library.slice(1), hand: [...p.hand, ...p.library.slice(0, 1)] });
export const play = (p: Practice, n: number): Practice => ({ ...p, hand: p.hand.filter(c => c.n !== n), table: [...p.table, ...p.hand.filter(c => c.n === n)] });
export const takeBack = (p: Practice, n: number): Practice => ({ ...p, table: p.table.filter(c => c.n !== n), hand: [...p.hand, ...p.table.filter(c => c.n === n)] });

/** The chance of drawing from `min` to `max` of the `good` cards when `seen` cards are drawn from `size`. */
export function chance(size: number, good: number, seen: number, min: number, max = Infinity): number {
  seen = Math.min(seen, size);
  // ln(n!) keeps big binomials from overflowing
  const ln = [0]; for (let i = 1; i <= size; i++) ln[i] = ln[i - 1] + Math.log(i);
  const choose = (n: number, k: number) => (k < 0 || k > n ? -Infinity : ln[n] - ln[k] - ln[n - k]);
  let p = 0;
  for (let k = Math.max(0, min); k <= Math.min(max, good, seen); k++) p += Math.exp(choose(good, k) + choose(size - good, seen - k) - choose(size, seen));
  return Math.min(1, p);
}

/** What the deck's cards do, with how many do it: the most common first. */
export function jobsOf(deck: Pick<Deck, "cards">): { job: string; cards: number }[] {
  const n = new Map<string, number>();
  for (const c of deck.cards) if (c.board === "main") for (const t of new Set(c.tags ?? [])) if (t !== "Land") n.set(t, (n.get(t) ?? 0) + c.qty);
  return [...n].map(([job, cards]) => ({ job, cards })).sort((a, b) => b.cards - a.cards || a.job.localeCompare(b.job));
}
