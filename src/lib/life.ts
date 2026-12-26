// A game being played: life totals, commander damage and other counters, and whose turn it is. Kept in
// the browser only (components/life). When it ends, `toGame` turns it into an entry for the game log.

import type { Game } from "@/lib/games";

export const COUNTERS = { poison: "Poison", energy: "Energy", experience: "Experience", tax: "Commander tax" } as const;
export type Counter = keyof typeof COUNTERS;
export const MARKERS = { monarch: "Monarch", initiative: "Initiative" } as const;
export type Marker = keyof typeof MARKERS;

export interface Who { name: string; deck: string; deckId?: string; /** Art behind the total */ art?: string; /** Two commanders, whose damage counts apart */ two?: boolean }
export interface Seat extends Who {
  life: number;
  counters: Record<Counter, number>;
  /** Commander damage taken: by whose commander, then which of their two */
  hits: [number, number][];
  /** Out though the numbers don't say so (conceded, decked), or in though they do (Platinum Angel) */
  say?: "out" | "in";
}
export interface Life {
  start: number;
  /** Players sit along the long sides of the phone, instead of at its ends */
  sides: boolean;
  /** In turn order, clockwise */
  seats: Seat[];
  /** Whose turn, once someone has gone first */
  turn?: number;
  first?: number;
  /** Turns each player has had, counting this one */
  round: number;
  /** When it began (ISO) */
  began: string;
  holds: Partial<Record<Marker, number>>;
}
export const MOST = 6;
export const STARTS = [20, 25, 30, 40];

export const newLife = (who: Who[], start: number, sides: boolean, began: string): Life => ({
  start, sides, began, round: 1, holds: {},
  seats: who.map(w => ({ ...w, life: start, counters: { poison: 0, energy: 0, experience: 0, tax: 0 }, hits: who.map(() => [0, 0]) })),
});

const seat = (l: Life, i: number, to: (s: Seat) => Seat): Life => ({ ...l, seats: l.seats.map((s, k) => (k === i ? to(s) : s)) });
export const addLife = (l: Life, i: number, by: number) => seat(l, i, s => ({ ...s, life: s.life + by }));
export const addCounter = (l: Life, i: number, c: Counter, by: number) => seat(l, i, s => ({ ...s, counters: { ...s.counters, [c]: Math.max(0, s.counters[c] + by) } }));
/** Commander damage is damage: it comes off the life total too, and goes back when taken off */
export const addHit = (l: Life, i: number, from: number, which: 0 | 1, by: number) => {
  const now = l.seats[i].hits[from][which], next = Math.max(0, now + by);
  return seat(l, i, s => ({ ...s, life: s.life - (next - now), hits: s.hits.map((h, k) => (k === from ? (which ? [h[0], next] : [next, h[1]]) : h)) }));
};
/** Give a marker to someone, or put it away if they have it */
export const hold = (l: Life, m: Marker, i: number): Life => ({ ...l, holds: { ...l.holds, [m]: l.holds[m] === i ? undefined : i } });

/** Why someone is out of the game, or null while they're in it */
export function outBecause(s: Seat): string | null {
  if (s.say === "in") return null;
  if (s.life <= 0) return `${s.life} life`;
  if (s.hits.some(h => h[0] >= 21 || h[1] >= 21)) return "21 commander damage";
  if (s.counters.poison >= 10) return "10 poison";
  return s.say === "out" ? "Out of the game" : null;
}
export const say = (l: Life, i: number): Life => seat(l, i, s => {
  const out = outBecause(s) !== null, plain: Seat = { ...s, say: undefined };
  // Back to what the numbers say, if that already is the other way
  return (outBecause(plain) !== null) !== out ? plain : { ...s, say: out ? "in" : "out" };
});
export const alive = (l: Life) => l.seats.flatMap((s, i) => (outBecause(s) ? [] : [i]));
/** The last one standing, if there is just one */
export const lastOne = (l: Life): number | null => { const a = alive(l); return a.length === 1 && l.seats.length > 1 ? a[0] : null; };

export const goFirst = (l: Life, i: number): Life => ({ ...l, first: i, turn: i, round: 1 });
/** On to the next player who is still in. Another round starts when it comes past whoever went first. */
export function passTurn(l: Life): Life {
  if (l.turn === undefined || !alive(l).length) return l;
  let at = l.turn, round = l.round;
  do { at = (at + 1) % l.seats.length; if (at === l.first) round++; } while (outBecause(l.seats[at]));
  return { ...l, turn: at, round };
}

/** For the game log: what it can fill in. `winner` null is a draw. */
export const toGame = (l: Life, winner: number | null, now: Date, on: string): Pick<Game, "on" | "players" | "winner" | "first" | "turns" | "minutes"> => {
  const minutes = Math.round((now.getTime() - Date.parse(l.began)) / 60_000);
  return {
    on, winner, first: l.first, turns: l.turn === undefined ? undefined : l.round,
    // Left running overnight, the clock says nothing
    minutes: minutes >= 1 && minutes < 600 ? minutes : undefined,
    players: l.seats.map(s => ({ name: s.name, deck: s.deck, ...(s.deckId ? { deckId: s.deckId } : {}) })),
  };
};

/** Where each player's part of the screen is, clockwise from the top left: column, row, how many columns, and which way it faces */
export type Place = { col: number; row: number; wide?: boolean; turn: 0 | 90 | 180 | -90 };
export function places(n: number, sides: boolean): Place[] {
  if (n <= 2) return [{ col: 1, row: 1, wide: true, turn: 180 }, { col: 1, row: 2, wide: true, turn: 0 }].slice(-n) as Place[];
  const left = (row: number, turn: Place["turn"] = 90): Place => ({ col: 1, row, turn }), right = (row: number, turn: Place["turn"] = -90): Place => ({ col: 2, row, turn }), end = (row: number, turn: Place["turn"]): Place => ({ col: 1, row, wide: true, turn });
  if (n === 3) return sides ? [left(1), right(1), end(2, 0)] : [end(1, 180), right(2, 0), left(2, 0)];
  if (n === 4) return sides ? [left(1), right(1), right(2), left(2)] : [left(1, 180), right(1, 180), right(2, 0), left(2, 0)];
  if (n === 5) return [left(1), right(1), right(2), end(3, 0), left(2)];
  return [left(1), right(1), right(2), right(3), left(3), left(2)];
}
/** Whether players can be told to sit along the sides or at the ends */
export const canTurn = (n: number) => n === 3 || n === 4;

/** Where the finished game waits for the log to open */
export const FINISHED = "ccs-life-finished";
