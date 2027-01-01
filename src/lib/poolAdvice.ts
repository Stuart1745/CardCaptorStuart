// Which 40 cards of a sealed or draft pool to play. No network here.
//
// The weights come from 285,000 sealed decks in 17Lands' public data (19 sets, 1.1 million games; the player's own
// skill taken out): how good the cards are decides most of it, every color past two costs real wins, 16 or 17
// lands do equally well, and the curve hardly matters until it is odd. See HANDOFF.md, "Deck suggestions".

import type { BrewCard } from "./brew";
import { COLORS, DECK_SIZE, LANDS, basicsIn, castable, intoPool, move, suggestBasics, type Basics } from "./pools";

/** How a set's cards did. `from`: sealed games, draft games, or a guess from what the cards say. */
export interface Ratings {
  set: string; from: "sealed" | "draft" | "guess"; /** Games behind it */ games: number;
  /** By card name (the front, for cards with two): points of win rate above or below the set's average card, and how often it was seen */
  cards: Record<string, [points: number, seen: number]>;
}
type Spell = Pick<BrewCard, "name" | "cost" | "cmc" | "type" | "ci" | "qty">;
export interface Advice<T extends Spell = BrewCard> {
  /** The main colors, and the one splashed */ colors: string; splash?: string;
  /** Points of win rate against an average deck of the set. Only good for comparing builds of one pool. */ score: number;
  deck: { card: T; qty: number }[]; basics: Basics;
  creatures: number; cheap: number; average: number; /** Spells short of a full deck */ short: number;
  /** The strongest cards in it; the weakest ones in, and the best that were left out in these colors */
  best: T[]; edge: T[]; out: T[]; /** What the splash is for */ splashed: T[];
}
/** One rating point on one of the deck's 23 cards is this much win rate for the deck */
const WORTH = 0.13, SPLASH = 1.6, THIRD = 2.1, SHORT = 1.5;
const SPLASH_MIN = 2, SPLASH_MAX = 3, SPELLS = DECK_SIZE - LANDS;
const isLand = (c: Spell) => /\bLand\b/.test(c.type), isCreature = (c: Spell) => /\bCreature\b/.test(c.type);
const front = (n: string) => n.split(" // ")[0];
export const ratingOf = (r: Ratings | null | undefined, c: Pick<BrewCard, "name">) => r?.cards[front(c.name)] ?? null;

interface Shape { two: number; early: number; creatures: number; top: number }
/** What an odd curve costs. Nothing at all for most decks. */
const odd = (s: Shape) => 0.4 * Math.max(0, 3 - s.two) + 0.3 * Math.max(0, 6 - s.early) + 0.3 * Math.max(0, 9 - s.creatures) + 0.5 * Math.max(0, s.creatures - 18) + 0.25 * Math.max(0, s.top - 7);
const shapeOf = (l: Spell[]): Shape => l.reduce((s, c) => ({ two: s.two + Number(isCreature(c) && c.cmc <= 2), early: s.early + Number(c.cmc <= 2), creatures: s.creatures + Number(isCreature(c)), top: s.top + Number(c.cmc >= 5) }), { two: 0, early: 0, creatures: 0, top: 0 });
/** Mana symbols these colors can't pay */
const foreign = (c: Spell, only: string[]) => ((c.cost ?? "").split(" // ")[0].match(/\{[^}]+\}/g) ?? []).filter(s => { const l = COLORS.filter(x => s.includes(x)); return l.length && !l.some(x => only.includes(x)) && !/2|P/.test(s); }).length;

/** Ratings from 17Lands' numbers: the win rate with a card in hand, against that of all cards together. Cards seen little are drawn to the middle. */
const MIX = 400;
export function ratingsFrom(cards: Record<string, [won: number, seen: number]>): Ratings["cards"] {
  let all = 0, won = 0; for (const [w, n] of Object.values(cards)) { all += n; won += w * n; }
  const mean = won / (all || 1);
  return Object.fromEntries(Object.entries(cards).map(([name, [w, n]]) => [front(name), [Math.round((1000 * (w - mean) * n) / (n + MIX)) / 10, n]]));
}

/** Builds worth considering, best first, one for each pair of colors. `keep`: how many of a card have to be in. */
export function adviseDecks<T extends Spell>(pool: T[], ratings: Ratings | null, keep: Map<T, number> = new Map()): Advice<T>[] {
  const of = new Map<T, number>(pool.map(c => [c, ratingOf(ratings, c)?.[0] ?? -1]));
  const copies = (l: T[]) => l.flatMap(c => Array.from({ length: c.qty }, () => c));
  const spells = copies(pool.filter(c => !isLand(c))).sort((a, b) => of.get(b)! - of.get(a)!), lands = copies(pool.filter(c => isLand(c) && !/\bBasic\b/.test(c.type)));
  const must = [...keep].flatMap(([c, n]) => (isLand(c) ? [] : Array.from({ length: n }, () => c))), out: Advice<T>[] = [];
  const build = (main: string[], splash?: string): Advice<T> | null => {
    const all = splash ? [...main, splash] : main, fits = (c: T) => castable(c, main);
    if (must.some(c => !castable(c, all))) return null;
    const own: T[] = [], extra: T[] = [];
    for (const c of spells) if (fits(c)) own.push(c); else if (splash && foreign(c, main) === 1 && castable(c, all) && of.get(c)! >= SPLASH_MIN && extra.length < SPLASH_MAX) extra.push(c);
    if ((splash && !extra.length && must.every(fits)) || own.length + extra.length < SPELLS - 5) return null;
    // The best cards first, then trade one at a time while that helps the deck as a whole
    const line = [...own, ...extra].sort((a, b) => of.get(b)! - of.get(a)!), deck: T[] = [...must], rest: T[] = [], left = new Map<T, number>();
    for (const c of must) left.set(c, (left.get(c) ?? 0) + 1);
    for (const c of line) { const m = left.get(c) ?? 0; if (m) left.set(c, m - 1); else if (deck.length < SPELLS) deck.push(c); else rest.push(c); }
    const worth = (l: T[]) => WORTH * l.reduce((n, c) => n + of.get(c)!, 0) - odd(shapeOf(l));
    let now = worth(deck);
    for (let turn = 0; turn < 12; turn++) {
      let best = now + 0.01, swap: [number, number] | null = null;
      for (let i = must.length; i < deck.length; i++) for (let j = 0; j < rest.length; j++) {
        if (WORTH * (of.get(deck[i])! - of.get(rest[j])!) > 2 || rest.indexOf(rest[j]) !== j) continue;
        const was = deck[i]; deck[i] = rest[j]; const w = worth(deck); deck[i] = was;
        if (w > best) { best = w; swap = [i, j]; }
      }
      if (!swap) break;
      [deck[swap[0]], rest[swap[1]]] = [rest[swap[1]], deck[swap[0]]]; now = best;
    }
    const splashed = [...new Set(deck.filter(c => !fits(c)))], short = SPELLS - deck.length;
    if (splash && !splashed.length) return null;
    // Lands that make two of the deck's colors, or that win games by themselves
    const good = lands.filter(c => (c.ci.length > 1 && [...c.ci].filter(x => all.includes(x)).length > 1) || ([...c.ci].every(x => all.includes(x)) && of.get(c)! >= 1)).slice(0, 6);
    const qty = new Map<T, number>(); for (const c of [...deck, ...good]) qty.set(c, (qty.get(c) ?? 0) + 1);
    const list = [...qty].map(([card, n]) => ({ card, qty: n })), s = shapeOf(deck), ranked = [...new Set(deck)].sort((a, b) => of.get(b)! - of.get(a)!);
    const basics = suggestBasics(list.map(x => ({ ...x.card, qty: x.qty, board: "main" }) as unknown as BrewCard), DECK_SIZE, all);
    // A splash wants three lands that make it, more than its few symbols would get
    if (splash) { const has = (basics[splash as keyof Basics] ?? 0) + good.filter(c => c.ci.includes(splash)).length; for (let i = has; i < 3; i++) { const most = main.reduce((a, b) => ((basics[a as keyof Basics] ?? 0) >= (basics[b as keyof Basics] ?? 0) ? a : b)) as keyof Basics; if ((basics[most] ?? 0) < 6) break; basics[most]!--; basics[splash as keyof Basics] = (basics[splash as keyof Basics] ?? 0) + 1; } }
    return {
      colors: main.join(""), ...(splash ? { splash } : {}), score: now - (splash ? SPLASH : 0) - (main.length > 2 ? THIRD : 0) - SHORT * short, deck: list, basics,
      creatures: s.creatures, cheap: s.early, average: deck.reduce((n, c) => n + c.cmc, 0) / (deck.length || 1), short,
      best: ranked.slice(0, 5), edge: ranked.slice(-3).reverse(), out: [...new Set(rest)].filter(c => !qty.has(c)).sort((a, b) => of.get(b)! - of.get(a)!).slice(0, 3), splashed,
    };
  };
  const top = (l: (Advice<T> | null)[]) => l.filter(x => !!x).sort((a, b) => b.score - a.score)[0];
  const sets = COLORS.flatMap((a, i) => [[a], ...COLORS.slice(i + 1).flatMap((b, j) => [[a, b], ...COLORS.slice(i + j + 2).map(c => [a, b, c])])]) as string[][];
  for (const main of sets) {
    // Three full colors only with the lands for it
    if (main.length === 3 && lands.filter(c => [...c.ci].filter(x => main.includes(x)).length > 1).length < 4) continue;
    const a = top([build(main), ...(main.length === 2 ? COLORS.filter(c => !main.includes(c)).map(c => build(main, c)) : [])]);
    if (a) out.push(a);
  }
  return out.sort((a, b) => b.score - a.score);
}
/** Lands in all, for a build */
export const landsOf = (a: Advice) => basicsIn(a.basics) + a.deck.reduce((n, x) => n + (isLand(x.card) ? x.qty : 0), 0);

/** Advice on a pool as it's kept. `held`: what is in the deck now stays in. */
export function adviseOn(cards: BrewCard[], ratings: Ratings | null, held: boolean): Advice[] {
  const pool = intoPool([], cards), keep = new Map<BrewCard, number>();
  if (held) for (const c of cards) if (c.board === "main") { const p = pool.find(x => x.printing === c.printing && !!x.foil === !!c.foil); if (p) keep.set(p, (keep.get(p) ?? 0) + c.qty); }
  return adviseDecks(pool, ratings, keep);
}
/** The pool with that deck built */
export const withAdvice = (cards: BrewCard[], a: Advice): BrewCard[] => a.deck.reduce((l, x) => move(l, { ...x.card, board: "sideboard" }, x.qty), intoPool([], cards));
