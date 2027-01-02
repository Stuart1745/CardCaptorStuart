// Which 40 cards of a sealed or draft pool to play. No network here.
//
// The weights come from 285,000 sealed decks in 17Lands' public data (19 sets, 1.1 million games; the player's own
// skill taken out): how good the cards are decides most of it, every color past two costs real wins unless the deck
// has the lands for it, 16 or 17 lands do equally well, and the curve hardly matters until it is odd. See
// HANDOFF.md, "Deck suggestions". Why a build is good is put in words in poolWhy.ts.

import type { BrewCard } from "./brew";
import { COLORS, DECK_SIZE, LANDS, basicsIn, castable, intoPool, move, suggestBasics, type Basics } from "./pools";

/** How a set's cards did. `from`: sealed games, draft games, or a guess from what the cards say. */
export interface Ratings {
  set: string; from: "sealed" | "draft" | "guess"; /** Games behind it */ games: number;
  /** By card name (the front, for cards with two): points of win rate above or below the set's average card, and how often it was seen */
  cards: Record<string, [points: number, seen: number]>;
  /** By pair of colors, as in "WR": points of win rate its decks do better or worse than their cards say, and the games behind it */
  pairs?: Record<string, [points: number, games: number]>;
  /** How many games decks of each pair of colors played */
  met?: Record<string, number>;
}
type Spell = Pick<BrewCard, "name" | "cost" | "cmc" | "type" | "ci" | "qty">;
export interface Advice<T extends Spell = BrewCard> {
  /** The main colors, and the one or two splashed */ colors: string; splash?: string;
  /** Points of win rate against an average deck of the set. Only good for comparing builds of one pool. */ score: number;
  deck: { card: T; qty: number }[]; basics: Basics;
  creatures: number; cheap: number; average: number; /** Spells short of a full deck */ short: number;
  /** The strongest cards in it; the weakest ones in, and the best that were left out in these colors */
  best: T[]; edge: T[]; out: T[]; /** What the splash is for */ splashed: T[];
  /** What its colors cost in points of win rate, after the lands and cards that fix its mana */ mana: number; fixers: number;
  /** What its pair of colors does beyond its cards, in this set */ lift: number;
}
/** One rating point on one of the deck's 23 cards is this much win rate for the deck */
const WORTH = 0.13, SHORT = 1.5;
const SPLASH_MIN = 2, SPLASH_MAX = 3, SPELLS = DECK_SIZE - LANDS;
/** More than two full colors comes first only when it is this much ahead, after what its colors cost: the owner wants two colors unless a pool pulls hard the other way (2027-01-01). About 1 pool in 50 does, 1 in 15 in a set made for three. */
export const PULL = 0.75;
/** What a deck's colors cost, measured against two colors with cards as good. Each way to fix mana past the third takes some of it off. */
export function manaCost(main: number, splash: number, fixers: number): number {
  const full = main <= 2 ? [0, 1.9, 2.8][splash] : main === 3 ? (splash ? 4 : 2.5) : main === 4 ? 6.1 : 7.5;
  return full - (splash > 1 || !full ? 0 : 0.25 * Math.min(5, Math.max(0, fixers - 3)));
}
const isLand = (c: Spell) => /\bLand\b/.test(c.type), isCreature = (c: Spell) => /\bCreature\b/.test(c.type);
const front = (n: string) => n.split(" // ")[0];
export const ratingOf = (r: Ratings | null | undefined, c: Pick<BrewCard, "name">) => r?.cards[front(c.name)] ?? null;

interface Shape { two: number; early: number; creatures: number; top: number }
/** What an odd curve costs. Nothing at all for most decks. */
const odd = (s: Shape) => 0.4 * Math.max(0, 3 - s.two) + 0.3 * Math.max(0, 6 - s.early) + 0.3 * Math.max(0, 9 - s.creatures) + 0.5 * Math.max(0, s.creatures - 18) + 0.25 * Math.max(0, s.top - 7);
const shapeOf = (l: Spell[]): Shape => l.reduce((s, c) => ({ two: s.two + Number(isCreature(c) && c.cmc <= 2), early: s.early + Number(c.cmc <= 2), creatures: s.creatures + Number(isCreature(c)), top: s.top + Number(c.cmc >= 5) }), { two: 0, early: 0, creatures: 0, top: 0 });
/** Decks with more removal win more than their cards alone would say: about 0.2 points of win rate for each, over 285,000 sealed decks (2027-01-01).
 *  Half of that counts here, as better players may also be the ones who play it. In rating points. */
const REMOVAL = 0.8;
/** Mana symbols these colors can't pay */
const foreign = (c: Spell, only: string[]) => ((c.cost ?? "").split(" // ")[0].match(/\{[^}]+\}/g) ?? []).filter(s => { const l = COLORS.filter(x => s.includes(x)); return l.length && !l.some(x => only.includes(x)) && !/2|P/.test(s); }).length;

/** Ratings from 17Lands' numbers: the win rate with a card in hand, against that of all cards together. Cards seen little are drawn to the middle. */
const MIX = 400;
export function ratingsFrom(cards: Record<string, [won: number, seen: number]>): Ratings["cards"] {
  let all = 0, won = 0; for (const [w, n] of Object.values(cards)) { all += n; won += w * n; }
  const mean = won / (all || 1);
  return Object.fromEntries(Object.entries(cards).map(([name, [w, n]]) => [front(name), [Math.round((1000 * (w - mean) * n) / (n + MIX)) / 10, n]]));
}

/** Cards with two of one symbol did fine in three-color decks, where players picked which. In four or five they are kept back; that is caution, not measured. */
const DOUBLE = 1.5, doubled = (c: Spell) => COLORS.some(x => ((c.cost ?? "").split(" // ")[0].match(new RegExp(`\\{${x}\\}`, "g")) ?? []).length > 1);

/**
 * Builds worth considering, best first: one for each pair of colors, each single color, and what three to five
 * colors could do. `keep`: how many of a card have to be in. `fixes`: whether a card that isn't a land makes
 * mana of other colors, or a land makes any.
 */
export function adviseDecks<T extends Spell>(pool: T[], ratings: Ratings | null, keep: Map<T, number> = new Map(), fixes: (c: T) => boolean = () => false, kills: (c: T) => boolean = () => false): Advice<T>[] {
  const of = new Map<T, number>(pool.map(c => [c, (ratingOf(ratings, c)?.[0] ?? -1) + (kills(c) ? REMOVAL : 0)]));
  const copies = (l: T[]) => l.flatMap(c => Array.from({ length: c.qty }, () => c));
  const spells = copies(pool.filter(c => !isLand(c))).sort((a, b) => of.get(b)! - of.get(a)!), lands = copies(pool.filter(c => isLand(c) && !/\bBasic\b/.test(c.type)));
  const must = [...keep].flatMap(([c, n]) => (isLand(c) ? [] : Array.from({ length: n }, () => c))), out: Advice<T>[] = [];
  const build = (main: string[], splash: string[] = []): Advice<T> | null => {
    const all = [...main, ...splash], many = main.length - 2, fits = (c: T) => castable(c, main);
    if (must.some(c => !castable(c, all))) return null;
    const own: T[] = [], extra: T[] = [], most = splash.length > 1 ? 2 : SPLASH_MAX, had: Record<string, number> = {}, worths = many > 1 ? new Map(pool.map(c => [c, of.get(c)! - (doubled(c) ? DOUBLE * many : 0)])) : of, value = (c: T) => worths.get(c)!;
    for (const c of spells) if (fits(c)) own.push(c); else if (foreign(c, main) === 1 && of.get(c)! >= SPLASH_MIN) { const s = splash.find(x => castable(c, [...main, x])); if (s && (had[s] ?? 0) < most) { had[s] = (had[s] ?? 0) + 1; extra.push(c); } }
    if ((splash.some(s => !had[s]) && must.every(fits)) || own.length + extra.length < SPELLS - (many > 0 ? 0 : 5)) return null;
    // The best cards first, then trade one at a time while that helps the deck as a whole
    const line = [...own, ...extra].sort((a, b) => value(b) - value(a)), deck: T[] = [...must], rest: T[] = [], left = new Map<T, number>();
    for (const c of must) left.set(c, (left.get(c) ?? 0) + 1);
    for (const c of line) { const m = left.get(c) ?? 0; if (m) left.set(c, m - 1); else if (deck.length < SPELLS) deck.push(c); else rest.push(c); }
    let now = WORTH * deck.reduce((n, c) => n + value(c), 0) - odd(shapeOf(deck));
    for (let turn = 0; turn < 12; turn++) {
      let best = now + 0.01, swap: [number, number] | null = null;
      const shape = shapeOf(deck), cards = now + odd(shape), others = rest.map((c, j) => (rest.indexOf(c) === j ? shapeOf([c]) : null));
      for (let i = must.length; i < deck.length; i++) { const a = shapeOf([deck[i]]), v = value(deck[i]); for (let j = 0; j < rest.length; j++) {
        const b = others[j], more = WORTH * (value(rest[j]) - v); if (!b || more < -2) continue;
        const w = cards + more - odd({ two: shape.two - a.two + b.two, early: shape.early - a.early + b.early, creatures: shape.creatures - a.creatures + b.creatures, top: shape.top - a.top + b.top });
        if (w > best) { best = w; swap = [i, j]; }
      } }
      if (!swap) break;
      [deck[swap[0]], rest[swap[1]]] = [rest[swap[1]], deck[swap[0]]]; now = best;
    }
    const splashed = [...new Set(deck.filter(c => !fits(c)))], short = SPELLS - deck.length;
    if (splash.some(s => !splashed.some(c => castable(c, [...main, s])))) return null;
    // Lands that make two of the deck's colors, or that win games by themselves
    const two = (c: T) => [...c.ci].filter(x => all.includes(x)).length > 1 || (all.length > 2 && !c.ci && fixes(c));
    const good = lands.filter(c => two(c) || ([...c.ci].every(x => all.includes(x)) && of.get(c)! >= 1)).sort((a, b) => Number(two(b)) - Number(two(a))).slice(0, all.length > 2 ? 8 : 6);
    const helpers = deck.filter(fixes).length, fixers = good.filter(two).length + helpers;
    const qty = new Map<T, number>(); for (const c of [...deck, ...good]) qty.set(c, (qty.get(c) ?? 0) + 1);
    const list = [...qty].map(([card, n]) => ({ card, qty: n })), s = shapeOf(deck), ranked = [...new Set(deck)].sort((a, b) => of.get(b)! - of.get(a)!);
    const basics = suggestBasics(list.map(x => ({ ...x.card, qty: x.qty, board: "main" }) as unknown as BrewCard), DECK_SIZE, all);
    // A splash wants three ways to pay for it, more than its few symbols would get. With two of them, cards that fix mana count too.
    for (const s of splash as (keyof Basics)[]) {
      const ways = () => (basics[s] ?? 0) + good.filter(c => c.ci.includes(s) || (!c.ci && two(c))).length + (splash.length > 1 ? helpers : 0);
      while (ways() < 3) { const most = main.reduce((a, b) => ((basics[a as keyof Basics] ?? 0) >= (basics[b as keyof Basics] ?? 0) ? a : b)) as keyof Basics; if ((basics[most] ?? 0) < 6) break; basics[most]!--; basics[s] = (basics[s] ?? 0) + 1; }
      if (splash.length > 1 && ways() < 3) return null;
    }
    const mana = manaCost(main.length, splash.length, fixers), pairs = main.flatMap((x, i) => main.slice(i + 1).map(y => ratings?.pairs?.[x + y]?.[0] ?? 0)), lift = pairs.length ? pairs.reduce((a, b) => a + b, 0) / pairs.length : 0;
    return {
      colors: main.join(""), ...(splash.length ? { splash: splash.join("") } : {}), score: now + lift - mana - SHORT * short, mana, fixers, lift, deck: list, basics,
      creatures: s.creatures, cheap: s.early, average: deck.reduce((n, c) => n + c.cmc, 0) / (deck.length || 1), short,
      best: ranked.slice(0, 5), edge: ranked.slice(-3).reverse(), out: [...new Set(rest)].filter(c => !qty.has(c)).sort((a, b) => of.get(b)! - of.get(a)!).slice(0, 3), splashed,
    };
  };
  const top = (l: (Advice<T> | null)[]) => l.filter(x => !!x).sort((a, b) => b.score - a.score)[0];
  // Every set of one to five colors
  for (let bits = 1; bits < 32; bits++) {
    const main = COLORS.filter((_, i) => bits & (1 << i)) as string[], rest = COLORS.filter(c => !main.includes(c));
    const twos = main.length === 2 ? rest.flatMap((x, i) => rest.slice(i + 1).map(y => [x, y])) : [];
    const a = top([build(main), ...(main.length === 2 || main.length === 3 ? rest.map(c => build(main, [c])) : []), ...twos.map(s => build(main, s))]);
    if (a) out.push(a);
  }
  const place = (a: Advice<T>) => a.score - (a.colors.length > 2 ? PULL : 0);
  return out.sort((a, b) => place(b) - place(a));
}
/** A deck as it was built, by hand or not, on the same scale as `Advice.score`. null with fewer than 15 spells. */
export function gradeDeck<T extends Spell>(deck: T[], ratings: Ratings, fixes: (c: T) => boolean = () => false, kills: (c: T) => boolean = () => false): { score: number; colors: string; splash: string } | null {
  const spells = deck.filter(c => !isLand(c)), size = spells.reduce((n, c) => n + c.qty, 0); if (size < 15) return null;
  const needs: Record<string, number> = {};
  for (const c of spells) for (const x of COLORS) if (((c.cost ?? "").split(" // ")[0].match(/\{[^}]+\}/g) ?? []).some(s => s.includes(x) && COLORS.filter(y => s.includes(y)).length === 1)) needs[x] = (needs[x] ?? 0) + c.qty;
  const own = COLORS.filter(c => needs[c]).sort((a, b) => needs[b] - needs[a]), main = own.filter((c, i) => i < 2 || needs[c] > SPLASH_MAX), splash = own.filter(c => !main.includes(c)).slice(0, 2);
  const all = [...main, ...splash], fixers = deck.reduce((n, c) => n + (fixes(c) && (!isLand(c) || !c.ci) || (isLand(c) && [...c.ci].filter(x => (all as string[]).includes(x)).length > 1) ? c.qty : 0), 0);
  // A deck with more or fewer spells than usual is judged as if it had the usual number, as good as these
  const worth = spells.reduce((n, c) => n + c.qty * ((ratingOf(ratings, c)?.[0] ?? -1) + (kills(c) ? REMOVAL : 0)), 0) * SPELLS / size;
  const pairs = main.flatMap((x, i) => main.slice(i + 1).map(y => ratings.pairs?.[COLORS.filter(c => c === x || c === y).join("")]?.[0] ?? 0)), lift = pairs.length ? pairs.reduce((a, b) => a + b, 0) / pairs.length : 0;
  return { score: WORTH * worth - odd(shapeOf(spells.flatMap(c => Array.from({ length: c.qty }, () => c)))) + lift - (main.length ? manaCost(Math.max(1, main.length), splash.length, fixers) : 0), colors: main.join(""), splash: splash.join("") };
}
/** What to say about going past two colors: the best such deck, how far it is ahead of the best of two (or behind, below zero), and whether that is enough */
export function wider<T extends Spell>(list: Advice<T>[]): { deck: Advice<T>; ahead: number; worth: boolean } | null {
  const deck = list.find(a => a.colors.length > 2), two = list.find(a => a.colors.length < 3);
  return deck ? { deck, ahead: two ? deck.score - two.score : Infinity, worth: list[0] === deck } : null;
}
/** Lands in all, for a build */
export const landsOf = (a: Advice) => basicsIn(a.basics) + a.deck.reduce((n, x) => n + (isLand(x.card) ? x.qty : 0), 0);

/** Advice on a pool as it's kept. `held`: what is in the deck now stays in. */
export function adviseOn(cards: BrewCard[], ratings: Ratings | null, held: boolean, fixes?: (c: BrewCard) => boolean, kills?: (c: BrewCard) => boolean): Advice[] {
  const pool = intoPool([], cards), keep = new Map<BrewCard, number>();
  if (held) for (const c of cards) if (c.board === "main") { const p = pool.find(x => x.printing === c.printing && !!x.foil === !!c.foil); if (p) keep.set(p, (keep.get(p) ?? 0) + c.qty); }
  return adviseDecks(pool, ratings, keep, fixes, kills);
}
/** The pool with that deck built */
export const withAdvice = (cards: BrewCard[], a: Advice): BrewCard[] => a.deck.reduce((l, x) => move(l, { ...x.card, board: "sideboard" }, x.qty), intoPool([], cards));
