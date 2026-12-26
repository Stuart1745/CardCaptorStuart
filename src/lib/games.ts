// The game log: who played, with which deck, and who won. Kept in users/{uid}/games, for the owner only,
// because it holds friends' names.

export interface GamePlayer {
  name: string;
  /** A deck on the site, or only what it was called; both empty when it wasn't noted */
  deckId?: string;
  deck: string;
}
export interface Game {
  id: string;
  /** The day it was played, YYYY-MM-DD */
  on: string;
  /** When it was logged (ISO), which puts a night's games in order */
  at: string;
  players: GamePlayer[];
  /** Which player won; null for a draw */
  winner: number | null;
  /** Which player went first */
  first?: number;
  turns?: number;
  minutes?: number;
  notes?: string;
}
type SiteDeck = { id: string; name: string; pods?: string[] };

const same = (s: string) => s.trim().toLowerCase();

/** What is wrong with a game as filled in, or null. Rows without a name or deck are left out by `tidy` first. */
export function problemWith(g: Pick<Game, "players" | "winner" | "on">): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.on)) return "Pick the day it was played.";
  if (g.players.length < 2) return "Add at least two players.";
  if (g.players.some(p => !p.name.trim())) return "Give every player a name.";
  if (new Set(g.players.map(p => same(p.name))).size < g.players.length) return "Two players have the same name. Tell them apart, like Sam B. and Sam K.";
  if (g.winner !== null && !g.players[g.winner]) return "Pick who won, or mark it a draw.";
  return null;
}

/** Leave out empty rows, keeping hold of who won and who went first. A winner of -1 is not picked yet. */
export function tidy<T extends Pick<Game, "players" | "winner" | "first">>(g: T): T {
  const keep = g.players.map((p, i) => ({ p, i })).filter(({ p }) => p.name.trim() || p.deck.trim() || p.deckId);
  const now = (i: number | undefined) => { const n = keep.findIndex(k => k.i === i); return n < 0 ? undefined : n; };
  return { ...g, players: keep.map(({ p }) => ({ name: p.name.trim(), deck: p.deck.trim(), ...(p.deckId ? { deckId: p.deckId } : {}) })), winner: g.winner === null ? null : now(g.winner) ?? -1, first: now(g.first) };
}

export interface Tally {
  key: string;
  label: string;
  deckId?: string;
  games: number;
  wins: number;
  /** Wins if everyone at each table were as likely to win: 1 in 4 with four players */
  even: number;
}

function count(games: Game[], of: (p: GamePlayer) => { key: string; label: string; deckId?: string } | null): Tally[] {
  const all = new Map<string, Tally>();
  // Newest first, so a name is written the way it was last
  for (const g of games) g.players.forEach((p, i) => {
    const who = of(p);
    if (!who) return;
    const t = all.get(who.key) ?? { ...who, games: 0, wins: 0, even: 0 };
    all.set(who.key, { ...t, games: t.games + 1, wins: t.wins + (g.winner === i ? 1 : 0), even: t.even + 1 / g.players.length });
  });
  return [...all.values()].sort((a, b) => b.games - a.games || b.wins - a.wins || a.label.localeCompare(b.label));
}

/** A deck goes by its name on the site now, even if it was called something else then */
export const deckName = (p: GamePlayer, decks: SiteDeck[]) => decks.find(d => d.id === p.deckId)?.name ?? p.deck;
export const byPlayer = (games: Game[]) => count(games, p => ({ key: same(p.name), label: p.name }));
export const byDeck = (games: Game[], decks: SiteDeck[]) => count(games, p => {
  // A deck typed by name before it was added to the site is the same deck
  const deck = decks.find(d => (p.deckId ? d.id === p.deckId : same(d.name) === same(p.deck))), label = deck?.name ?? p.deck;
  return label ? { key: deck?.id ?? p.deckId ?? `name:${same(label)}`, label, deckId: deck?.id } : null;
});

/** The pods a game was played in: every deck from the site that was at the table is in it, and there were two or more. */
export function podsOf(g: Game, decks: SiteDeck[]): string[] {
  const used = g.players.map(p => decks.find(d => d.id === p.deckId)).filter(d => d !== undefined);
  return used.length < 2 ? [] : (used[0].pods ?? []).filter(pod => used.every(d => d.pods?.includes(pod)));
}

export const newestFirst = (games: Game[]) => [...games].sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at));
export const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;
