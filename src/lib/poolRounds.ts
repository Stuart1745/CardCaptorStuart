// What the rounds of all pools say together: how it goes with each of your colors, against each of theirs, going
// first or second, and which cards keep beating you. No network here.

import { COLORS, colorsOf, type Pool, type Round } from "./pools";

export type Result = "w" | "l" | "d";
/** One game of a round */
export interface Game {
  /** Left out while it is being played */ r?: Result; /** Whether you went first */ first?: boolean;
  /** Mulligans taken, and lands in the hand that was kept */ mull?: number; lands?: number; /** About that hand */ hand?: string;
}
/** Cards kept after so many mulligans: seven are drawn each time, and one for each mulligan goes to the bottom */
export const handSize = (g: Pick<Game, "mull">) => 7 - (g.mull ?? 0);
/** A game with something changed. Lands never outnumber the hand, and a last game with nothing left to say goes. */
export function putGame(games: Game[], i: number, v: Partial<Game>): Game[] {
  const g: Game = { ...games[i], ...v }; if (g.lands !== undefined) g.lands = Math.min(g.lands, handSize(g));
  const out = [...games.slice(0, i), Object.fromEntries(Object.entries(g).filter(([, x]) => x !== undefined && x !== "")) as Game, ...games.slice(i + 1)];
  while (out.length && !Object.keys(out.at(-1)!).length) out.pop();
  return out;
}
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The hand in a few words. Empty when nothing was noted. */
export const handText = (g: Game) => [g.mull === undefined ? "" : g.mull ? `${some(g.mull, "mulligan")}, kept ${handSize(g)}` : "Kept 7", g.lands === undefined ? "" : `${some(g.lands, "land")} and ${some(handSize(g) - g.lands, "spell")}`].filter(Boolean).join(" with ");
export const scoreOf = (games: Game[]): Pick<Round, "won" | "lost" | "drawn"> => ({ won: games.filter(g => g.r === "w").length, lost: games.filter(g => g.r === "l").length, drawn: games.filter(g => g.r === "d").length });
/** Colors in the order they're always written, splashes aside */
export const main = (letters: string) => COLORS.filter(c => letters.includes(c)).join("");

export interface Tally { /** Rounds */ won: number; lost: number; drawn: number; /** Games */ gw: number; gl: number }
const none = (): Tally => ({ won: 0, lost: 0, drawn: 0, gw: 0, gl: 0 });
function add(t: Tally, r: Round): Tally { t[r.won > r.lost ? "won" : r.won < r.lost ? "lost" : "drawn"]++; t.gw += r.won; t.gl += r.lost; return t; }
export const playedIn = (t: Tally) => t.won + t.lost + t.drawn;
/** Part of the games that were won. null without any. */
export const gameRate = (t: Pick<Tally, "gw" | "gl">) => (t.gw + t.gl ? t.gw / (t.gw + t.gl) : null);

export interface Lessons {
  all: Tally; /** By your colors and by theirs, the most played first */ mine: { colors: string; t: Tally }[]; theirs: { colors: string; t: Tally }[];
  /** By single color of theirs, as pairs take long to add up */ against: { color: string; t: Tally }[];
  first: Pick<Tally, "gw" | "gl">; second: Pick<Tally, "gw" | "gl">;
  /** Cards noted as hard to beat, with the rounds they were in */ hard: { name: string; set: string; times: number; lost: number }[];
  /** Games by the lands kept and by mulligans, where those were noted */ lands: Hands[]; mulls: Hands[];
  /** What was written down, on a round or on the hand of one of its games */ notes: { pool: string; id: string; on: string; n: number; game?: number; text: string; round: Round }[];
}
export interface Hands { label: string; t: Pick<Tally, "gw" | "gl"> }
const LANDS_KEPT: [string, (n: number) => boolean][] = [["0 or 1 land", n => n < 2], ["2 lands", n => n === 2], ["3 lands", n => n === 3], ["4 lands", n => n === 4], ["5 lands or more", n => n > 4]];
const MULLS: [string, (n: number) => boolean][] = [["No mulligan", n => n === 0], ["1 mulligan", n => n === 1], ["2 or more", n => n > 1]];
const tally = (games: Game[]) => ({ gw: games.filter(g => g.r === "w").length, gl: games.filter(g => g.r === "l").length });
type Played = Pick<Pool, "id" | "name" | "on" | "cards" | "rounds" | "picks">;
export function lessons(pools: Played[]): Lessons {
  const all = none(), mine = new Map<string, Tally>(), theirs = new Map<string, Tally>(), against = new Map<string, Tally>(), first = { gw: 0, gl: 0 }, second = { gw: 0, gl: 0 }, hard = new Map<string, Lessons["hard"][number]>(), notes: Lessons["notes"] = [], games = pools.flatMap(p => p.rounds.flatMap(r => r.games ?? []));
  const split = (of: (g: Game) => number | undefined, parts: typeof MULLS): Hands[] => parts.flatMap(([label, is]) => { const t = tally(games.filter(g => { const n = of(g); return n !== undefined && is(n); })); return t.gw + t.gl ? [{ label, t }] : []; });
  const into = (m: Map<string, Tally>, k: string, r: Round) => { if (k) m.set(k, add(m.get(k) ?? none(), r)); };
  for (const p of [...pools].sort((a, b) => b.on.localeCompare(a.on))) { const now = colorsOf(p.cards); p.rounds.forEach((r, i) => {
    // One that was only started has no result to count
    if (r.won + r.lost + r.drawn) { add(all, r); into(mine, main(r.mine ?? now), r); into(theirs, main(r.colors ?? ""), r); for (const c of main(r.colors ?? "")) into(against, c, r); }
    for (const g of r.games ?? []) if (g.first !== undefined && g.r && g.r !== "d") (g.first ? first : second)[g.r === "w" ? "gw" : "gl"]++;
    for (const name of new Set(r.hard ?? [])) { const h = hard.get(name) ?? { name, set: p.picks[0] ?? "", times: 0, lost: 0 }; h.times++; if (r.won < r.lost) h.lost++; hard.set(name, h); }
    const at = { pool: p.name, id: p.id, on: p.on, n: i + 1, round: r };
    if (r.note) notes.push({ ...at, text: r.note });
    r.games?.forEach((g, k) => { if (g.hand) notes.push({ ...at, game: k + 1, text: g.hand }); });
  }); }
  const list = (m: Map<string, Tally>) => [...m].map(([colors, t]) => ({ colors, t })).sort((a, b) => playedIn(b.t) - playedIn(a.t) || a.colors.localeCompare(b.colors));
  return { all, mine: list(mine), theirs: list(theirs), against: COLORS.flatMap(color => { const t = against.get(color); return t ? [{ color, t }] : []; }), first, second, lands: split(g => g.lands, LANDS_KEPT), mulls: split(g => g.mull, MULLS), hard: [...hard.values()].sort((a, b) => b.times - a.times || b.lost - a.lost || a.name.localeCompare(b.name)), notes };
}
/** Fewer games than this say little: even at 20, luck alone moves the share won by 10 points or so */
export const ENOUGH = 20;
/** What stands out, in words, and only when it's more than luck would do now and then */
export function findings(l: Lessons, words: (colors: string) => string): string[] {
  const out: string[] = [], pct = (v: number) => `${Math.round(v * 100)}%`, odd = (a: Pick<Tally, "gw" | "gl">, b: Pick<Tally, "gw" | "gl">) => { const n = a.gw + a.gl, m = b.gw + b.gl; if (n < 8 || m < 8) return 0; const p = (a.gw + b.gw) / (n + m); return (a.gw / n - b.gw / m) / Math.sqrt(Math.max(0.01, p * (1 - p)) * (1 / n + 1 / m)); };
  for (const { color, t } of l.against) { const rest = { gw: l.all.gw - t.gw, gl: l.all.gl - t.gl }, z = odd(t, rest); if (Math.abs(z) >= 1.6) out.push(`You win ${pct(gameRate(t)!)} of games against ${words(color)} decks and ${pct(gameRate(rest)!)} against the others. ${z < 0 ? `Look up what ${words(color)} can do before the next event.` : "Whatever you do there works."}`); }
  const turn = odd(l.first, l.second); if (Math.abs(turn) >= 1.6) out.push(`You win ${pct(gameRate(l.first)!)} of games when you go first and ${pct(gameRate(l.second)!)} when you don't.${turn > 0 ? " Your decks like to be ahead, so a few more cheap plays help on the draw." : " Your decks can wait, so drawing first is worth a thought."}`);
  const sum = (h: Hands[]) => h.reduce((a, { t }) => ({ gw: a.gw + t.gw, gl: a.gl + t.gl }), { gw: 0, gl: 0 });
  for (const [what, few] of [["2 lands or fewer", true], ["5 lands or more", false]] as const) {
    const is = (h: Hands) => (few ? /^(0|2) /.test(h.label) : /^5 /.test(h.label)), a = sum(l.lands.filter(is)), b = sum(l.lands.filter(h => !is(h)));
    if (odd(a, b) <= -1.6) out.push(`You win ${pct(gameRate(a)!)} of games where you keep ${what} and ${pct(gameRate(b)!)} of the others. Look twice before keeping a hand like that.`);
  }
  for (const h of l.hard.filter(h => h.times >= 2).slice(0, 2)) out.push(`${h.name} has given you trouble ${h.times} times. Keep an answer for it.`);
  return out;
}
