// How many games a limited deck should win, from its cards alone. Checked on decks whose results are known, in
// 17Lands' public data: 47,500 sealed decks of 19 sets and 114,000 drafted ones of two sets, with the player's own
// skill taken out (2027-01-02). Over ten steps from weak to strong, what was forecast and what was won differ by
// 0.8 points of win rate at most; a set's own average can be 2 points off the usual. See HANDOFF.md, "The forecast". No network here.

import type { BrewCard } from "./brew";
import { adviseOn, gradeDeck, type Ratings } from "./poolAdvice";
import type { Pool, Round } from "./pools";
import { fixesMana, removes, type Texts } from "./poolWhy";

/** What people's decks are graded on average, and how much of a grade shows in games won */
const SCALE = { sealed: { usual: -0.4, worth: 0.83 }, draft: { usual: 1.3, worth: 0.95 }, guess: { usual: -2.5, worth: 1.25 } };
/** Past this the grades say more than they know */
export const MOST = 8;
export interface Forecast { /** Share of games, 0 to 1, for a player as good as the others */ game: number; /** Points above or below an average deck */ edge: number; rough: boolean }
export function forecast(deck: BrewCard[], ratings: Ratings | null, texts: Texts | null, kind: Pool["kind"]): Forecast | null {
  if (!ratings || !texts) return null;
  const g = gradeDeck(deck, ratings, c => fixesMana(texts.get(c.printing)), c => removes(texts.get(c.printing))); if (!g) return null;
  const s = SCALE[ratings.from === "guess" ? "guess" : kind === "Draft" ? "draft" : "sealed"], edge = Math.max(-MOST, Math.min(MOST, (g.score - s.usual) * s.worth));
  return { game: 0.5 + edge / 100, edge, rough: ratings.from === "guess" };
}
/** The best build this site finds in the pool, on the same scale */
export function bestOf(cards: BrewCard[], ratings: Ratings | null, texts: Texts | null, kind: Pool["kind"]): Forecast | null {
  if (!ratings || !texts) return null;
  const a = adviseOn(cards, ratings, false, c => fixesMana(texts.get(c.printing)), c => removes(texts.get(c.printing)))[0];
  return a && !a.short ? forecast(a.deck.map(d => ({ ...d.card, qty: d.qty })), ratings, texts, kind) : null;
}
/** Winning two games before they do */
export const matchOdds = (game: number) => game * game * (3 - 2 * game);

export interface Against { /** Games someone won, in rounds with a forecast */ games: number; won: number; expected: number; /** How far off luck alone often is, in games: about 2 times in 3 it's within this */ luck: number }
/** Games won against what the forecasts said. null without any. */
export function against(rounds: Pick<Round, "won" | "lost" | "odds">[]): Against | null {
  const a = { games: 0, won: 0, expected: 0, luck: 0 };
  for (const r of rounds) if (r.odds !== undefined) { const n = r.won + r.lost; a.games += n; a.won += r.won; a.expected += n * r.odds; a.luck += n * r.odds * (1 - r.odds); }
  return a.games ? { ...a, luck: Math.sqrt(a.luck) } : null;
}
/** What to make of that: nothing until luck is an unlikely reason */
export function verdict(a: Against): string {
  const off = a.won - a.expected, much = Math.abs(off) / (a.luck || 1);
  if (a.games < 8) return "Too few games yet to say more than luck.";
  if (much < 1.6) return Math.abs(off) < 0.75 ? "Right on what was expected." : `A little ${off > 0 ? "better" : "worse"} than expected, but luck alone does that often.`;
  return off > 0 ? "Clearly better than your decks alone explain, so you're playing well." : "Clearly worse than your decks alone explain. Look at the notes and the cards that were hard to deal with.";
}
