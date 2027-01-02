// The mix of a limited deck: bombs, removal, evasion, aggression and duds (BREAD), against what decks usually
// run, and its curve split into what you play on your turn and what you hold. No network here.

import type { BrewCard } from "./brew";
import { ratingOf, type Ratings } from "./poolAdvice";
import { evades, removes, type Texts } from "./poolWhy";

export interface Slot { card: BrewCard; qty: number }
/** What most decks run, and what it was worth: from 285,000 sealed decks of 19 sets in 17Lands' public data (2027-01-01), at the same
 *  skill. A bomb: 2 points of win rate each up to three. Removal: 2 or fewer 0.7 to 1.4 below, 8 or more 0.8 to 1.2 above, also with cards of the
 *  same strength. Evasion: no difference at any number. Duds: none 2.8 above, 4 even, 8 2.5 below. Creatures: no difference from 9 to 18. */
export type Letter = "B" | "R" | "E" | "A" | "D";
export interface Part { letter: Letter; label: string; n: number; cards: BrewCard[]; /** What most decks have */ usual: [number, number] | null; how: "good" | "fine" | "bad"; say: string }
const isLand = (t: string) => /\bLand\b/.test(t);
/** The best and the weakest cards of a set. Guesses lie closer together than results. */
const LIMITS = { guess: [3, -1.7], real: [4, -2] };

export function mixOf(deck: Slot[], ratings: Ratings | null, texts: Texts): Part[] {
  const mine = deck.filter(d => !isLand(d.card.type)), of = (c: BrewCard) => ratingOf(ratings, c)?.[0] ?? null, [top, low] = LIMITS[ratings?.from === "guess" ? "guess" : "real"];
  const sort = (l: Slot[]) => [...l].sort((a, b) => (of(b.card) ?? -1) - (of(a.card) ?? -1)), n = (l: Slot[]) => l.reduce((s, d) => s + d.qty, 0), says = (d: Slot) => texts.get(d.card.printing);
  const b = mine.filter(d => (of(d.card) ?? 0) >= top), r = mine.filter(d => removes(says(d))), e = mine.filter(d => evades(says(d))), d = mine.filter(x => (of(x.card) ?? 0) <= low), a = mine.filter(x => ![b, r, e, d].some(l => l.includes(x)));
  const part = (letter: Letter, label: string, l: Slot[], usual: Part["usual"], how: Part["how"], say: string): Part => ({ letter, label, n: n(l), cards: sort(l).map(x => x.card), usual, how, say });
  const B = n(b), R = n(r), E = n(e), D = n(d);
  return [
    ...(ratings ? [part("B", "Bombs", b, [0, 2], B >= 2 ? "good" : "fine", B >= 3 ? "More than most decks get. Each one is worth about 2 points of win rate." : B === 2 ? "Two in three decks have fewer. Each one is worth about 2 points of win rate." : B ? "As many as most decks have." : "A third of decks have none. Lean on removal and a smooth curve.")] : []),
    ...(texts.size ? [part("R", "Removal", r, [3, 7], R >= 7 ? "good" : R <= 2 ? "bad" : "fine", R >= 7 ? "Plenty. Decks with this much win more than their cards alone would say." : R <= 2 ? "Short. Decks with this little win about a point less often. A playable removal spell in your pool deserves the spot." : "A normal amount. One more is better than one more average creature."),
      part("E", "Evasion", e, [1, 4], "fine", E ? "Flyers and the like end games that stall on the ground. How many you have didn't change how often decks won." : "None, so plan to win on the ground. Decks without did as well as others.")] : []),
    part("A", "Aggression and the rest", a, null, "fine", "Creatures and support that carry their weight. They fill the curve."),
    ...(ratings ? [part("D", "Duds", d, [1, 5], D <= 1 ? "good" : D >= 6 ? "bad" : "fine", D <= 1 ? "Hardly any weak cards. That is worth 2 to 3 points of win rate." : D >= 6 ? "Many weak cards. Swap what you can: each one costs more than half a point." : "As many as most decks have. These are the first to take out.")] : []),
  ];
}

/** The curve in two: what goes on the table in your own turn, and the instants and sorceries kept for the right moment. 7 stands for 7 and more. */
export function twoCurves(cards: Pick<BrewCard, "type" | "cmc" | "qty">[]): { play: number[]; hold: number[]; plays: number; holds: number } {
  const play = Array.from({ length: 8 }, () => 0), hold = [...play]; let plays = 0, holds = 0;
  for (const c of cards) {
    if (isLand(c.type.split(" // ")[0])) continue;
    const i = Math.min(7, Math.floor(c.cmc));
    // A creature with a spell on it is a creature
    if (/\b(Instant|Sorcery)\b/.test(c.type.split(" // ")[0])) { hold[i] += c.qty; holds += c.qty; } else { play[i] += c.qty; plays += c.qty; }
  }
  return { play, hold, plays, holds };
}
