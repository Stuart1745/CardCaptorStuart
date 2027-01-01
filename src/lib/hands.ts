// Practice: a deck's opening hand and mulligans, playing it out alone, and the odds behind the draws.
// Every move gives a new game and leaves the old one as it was, so undo is going back to it.

import { isCommanderDeck, type Deck, type DeckCardEntry } from "@/lib/decks";

/** One card of the deck; `n` tells copies apart. The rest is only for a card on the table. */
export interface HandCard { n: number; card: DeckCardEntry; tapped?: boolean; counters?: number; token?: boolean; /** Showing its back */ turned?: boolean }
export const ZONES = ["library", "hand", "table", "graveyard", "exile", "command"] as const;
export type Zone = (typeof ZONES)[number];
export interface Practice extends Record<Zone, HandCard[]> {
  /** How many times the hand was sent back */
  mulligans: number;
  /** "bottom" while picking the cards a mulligan costs */
  step: "opening" | "bottom" | "playing";
  /** Turns drawn for since the hand was kept */
  turn: number;
  /** How often each commander (by `n`) was cast from the command zone: it costs 2 more every time */
  casts: Record<number, number>;
  life: number;
  /** The opponent's life, to see how fast the deck wins */
  foe: number;
}
type Random = () => number;
export const HAND = 7;

/** The cards that are shuffled up: not the commander, not the sideboard. */
export const libraryOf = (deck: Pick<Deck, "cards">): HandCard[] =>
  deck.cards.filter(c => c.board === "main").flatMap(card => Array.from({ length: card.qty }, () => card)).map((card, n) => ({ n, card }));

/** The commander, or both. Numbered after the library, and kept apart from it. */
const leadersOf = (deck: Pick<Deck, "cards">): HandCard[] => deck.cards.filter(c => c.board === "commander").map((card, i) => ({ n: LEADERS + i, card }));
const LEADERS = 10_000, TOKENS = 20_000;
export const isLeader = (c: HandCard) => c.n >= LEADERS && c.n < TOKENS;
export const startLife = (deck: Pick<Deck, "format">) => (deck.format === "Commander" ? 40 : deck.format === "Brawl" ? 25 : 20);

export function shuffle<T>(list: T[], random: Random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export const isLand = (c: DeckCardEntry) => c.type.includes("Land");
/** Lands first, then by cost, the way a hand is held */
const inOrder = (h: HandCard[]) => [...h].sort((a, b) => Number(isLand(b.card)) - Number(isLand(a.card)) || a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name));

const deal = (cards: HandCard[], random: Random) => { const all = shuffle(cards, random); return { library: all.slice(HAND), hand: inOrder(all.slice(0, HAND)) }; };
export const newHand = (deck: Pick<Deck, "cards" | "format">, random: Random = Math.random): Practice =>
  ({ ...deal(libraryOf(deck), random), table: [], graveyard: [], exile: [], command: leadersOf(deck), mulligans: 0, step: "opening", turn: 0, casts: {}, life: startLife(deck), foe: startLife(deck) });
export const mulligan = (p: Practice, random: Random = Math.random): Practice => ({ ...p, ...deal([...p.library, ...p.hand], random), mulligans: p.mulligans + 1 });

/** Cards to put on the bottom after so many mulligans. In Commander the first one is free. */
export const toBottom = (mulligans: number, deck: Pick<Deck, "format">) => Math.min(HAND, Math.max(0, mulligans - (isCommanderDeck(deck) ? 1 : 0)));

/** Keep the hand. `bottom` are the cards (by `n`) that go under the library. */
export const keep = (p: Practice, bottom: number[] = []): Practice =>
  ({ ...p, library: [...p.library, ...p.hand.filter(c => bottom.includes(c.n))], hand: p.hand.filter(c => !bottom.includes(c.n)), step: "playing" });

export const draw = (p: Practice, forTurn: boolean): Practice =>
  ({ ...p, turn: p.turn + (forTurn ? 1 : 0), library: p.library.slice(1), hand: [...p.hand, ...p.library.slice(0, 1)] });
/** Untap everything and draw. */
export const nextTurn = (p: Practice): Practice => draw({ ...p, table: p.table.map(c => (c.tapped ? { ...c, tapped: false } : c)) }, true);

export const zoneOf = (p: Practice, n: number): Zone | null => ZONES.find(z => p[z].some(c => c.n === n)) ?? null;
/** Move a card, whatever zone it is in. It arrives untapped and bare; a token that leaves the table is gone. */
export function move(p: Practice, n: number, to: Zone, top = false): Practice {
  const from = zoneOf(p, n), c = from && p[from].find(x => x.n === n);
  if (!from || !c || (from === to && to !== "library")) return p;
  const left = { ...p, [from]: p[from].filter(x => x.n !== n) };
  if (c.token && to !== "table") return left;
  const bare: HandCard = { n: c.n, card: c.card, ...(c.token ? { token: true } : {}) };
  return { ...left, [to]: top ? [bare, ...left[to]] : [...left[to], bare] };
}
/** An instant or sorcery does its thing and goes to the graveyard; anything else stays on the table. */
const passes = (c: DeckCardEntry) => /\b(Instant|Sorcery)\b/.test(c.type);
/** What a card costs now, with a commander's tax. An X counts as nothing. */
export const costOf = (p: Practice, c: HandCard) => (isLand(c.card) ? 0 : c.card.cmc + (zoneOf(p, c.n) === "command" ? 2 * (p.casts[c.n] ?? 0) : 0));
/** Lands that could still pay for something */
export const openLands = (p: Practice) => p.table.filter(c => isLand(c.card) && !c.tapped);
/** Play a card from the hand or the command zone, tapping `pay` lands for it. */
export function play(p: Practice, n: number, pay = 0): Practice {
  const from = zoneOf(p, n), c = from && p[from].find(x => x.n === n);
  if (!c) return p;
  const basic = (x: HandCard) => Number(x.card.type.startsWith("Basic")), spent = new Set([...openLands(p)].sort((a, b) => basic(b) - basic(a)).slice(0, pay).map(x => x.n));
  const paid = { ...p, table: p.table.map(x => (spent.has(x.n) ? { ...x, tapped: true } : x)), casts: from === "command" ? { ...p.casts, [n]: (p.casts[n] ?? 0) + 1 } : p.casts };
  return move(paid, n, passes(c.card) ? "graveyard" : "table");
}
export const takeBack = (p: Practice, n: number) => move(p, n, "hand");
/** Change a card on the table: tap it, count on it, turn it over. */
export const mark = (p: Practice, n: number, to: (c: HandCard) => Partial<HandCard>): Practice => ({ ...p, table: p.table.map(c => (c.n === n ? { ...c, ...to(c) } : c)) });
export const tap = (p: Practice, n: number) => mark(p, n, c => ({ tapped: !c.tapped }));
/** Put tokens on the table: made up by name, or copies of a card. */
export function addTokens(p: Practice, card: DeckCardEntry, many = 1): Practice {
  const from = Math.max(TOKENS, ...p.table.map(c => c.n + 1));
  return { ...p, table: [...p.table, ...Array.from({ length: many }, (_, i) => ({ n: from + i, card, token: true }))] };
}
export const tokenNamed = (name: string): DeckCardEntry => ({ qty: 1, name, board: "main", type: "Token", cmc: 0 });
export const reshuffle = (p: Practice, random: Random = Math.random): Practice => ({ ...p, library: shuffle(p.library, random) });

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
