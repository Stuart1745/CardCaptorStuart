// A pool from a prerelease, a sealed night or a draft (/decks/pools): the cards opened, which of them are in
// the deck, the basics added to it, and how the rounds went. No network and no database here.

import { brewCard, byCost, type BrewCard } from "./brew";
import type { Card } from "./cardSearch";
import type { CollectionCard } from "./collection";
import type { Deck } from "./decks";
import type { Game } from "./poolRounds";
import { shareCost } from "./scan/groups";

export const POOL_KINDS = ["Prerelease", "Sealed", "Draft", "Other"] as const;
export type PoolKind = (typeof POOL_KINDS)[number];
/** A round against someone: games won, lost and drawn */
export interface Round {
  vs: string; won: number; lost: number; drawn: number;
  /** The colors of their deck, and of yours that round */ colors?: string; mine?: string;
  /** Game by game, when it was filled in that way */ games?: Game[];
  /** Cards of theirs that were hard to beat, by name */ hard?: string[]; note?: string;
  /** Share of games the deck was expected to win when the round was first filled in, 0 to 1 */ odds?: number;
}
export type Basics = Partial<Record<"W" | "U" | "B" | "R" | "G", number>>;
/** users/{uid}/pools. The deck is the cards on "main"; the rest of the pool is on "sideboard". */
export interface Pool {
  id: string; name: string; kind: PoolKind; /** The day, YYYY-MM-DD */ on: string;
  /** The sets it is from, as the scanner's set limit has them */
  picks: string[];
  /** What the owner calls the deck */ deck?: string;
  cards: BrewCard[]; /** Basics from the land box, which aren't part of the pool */ basics: Basics;
  rounds: Round[]; note?: string; /** The site's event it was played at */ eventId?: string;
  /** What the kit, or the entry with its packs, cost */ paid?: number;
  /** When its cards were put in the collection, and where */
  kept?: { at: string; to: string };
  made: string; /** Last changed */ at: string;
}
export const DECK_SIZE = 40, LANDS = 17;
export const BASIC_OF = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" } as const;
export const COLORS = ["W", "U", "B", "R", "G"] as const;
const WORDS = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" } as const;

export const newPool = (v: Pick<Pool, "name" | "kind" | "on"> & { eventId?: string; picks?: string[] }, now = new Date().toISOString()): Pool =>
  ({ id: crypto.randomUUID(), ...v, name: v.name.trim() || v.kind, picks: v.picks ?? [], cards: [], basics: {}, rounds: [], made: now, at: now });

export const count = (cards: BrewCard[], board?: BrewCard["board"]) => cards.reduce((n, c) => n + (!board || c.board === board ? c.qty : 0), 0);
export const basicsIn = (b: Basics) => COLORS.reduce((n, c) => n + (b[c] ?? 0), 0);
/** Cards in the deck, basics and all */
export const deckSize = (p: Pick<Pool, "cards" | "basics">) => count(p.cards, "main") + basicsIn(p.basics);
const isLand = (c: Pick<BrewCard, "type">) => /\bLand\b/.test(c.type);
export const landsIn = (p: Pick<Pool, "cards" | "basics">) => p.cards.reduce((n, c) => n + (c.board === "main" && isLand(c) ? c.qty : 0), basicsIn(p.basics));

const like = (a: BrewCard, b: BrewCard) => a.printing === b.printing && !!a.foil === !!b.foil;
/** Put cards together: the same printing in the same place is one entry */
function merged(cards: BrewCard[]): BrewCard[] {
  const out: BrewCard[] = [];
  for (const c of cards) { if (c.qty < 1) continue; const i = out.findIndex(o => o.board === c.board && like(o, c)); if (i < 0) out.push(c); else out[i] = { ...out[i], qty: out[i].qty + c.qty }; }
  return out;
}
/** New cards go in the pool, not the deck */
export const intoPool = (cards: BrewCard[], more: BrewCard[]) => merged([...cards, ...more.map(c => ({ ...c, board: "sideboard" as const }))]);
/** One copy (or `n`) from the pool to the deck, or back */
export function move(cards: BrewCard[], which: BrewCard, n = 1): BrewCard[] {
  const i = cards.findIndex(c => c.board === which.board && like(c, which)); if (i < 0) return cards;
  const q = Math.min(n, cards[i].qty), to = which.board === "main" ? "sideboard" as const : "main" as const;
  return merged([...cards.slice(0, i), { ...cards[i], qty: cards[i].qty - q }, ...cards.slice(i + 1), { ...cards[i], qty: q, board: to }]);
}
/** Take one copy out of the pool, as it was read wrong or belongs to someone else */
export const without = (cards: BrewCard[], which: BrewCard) => cards.flatMap(c => (c.board === which.board && like(c, which) ? (c.qty > 1 ? [{ ...c, qty: c.qty - 1 }] : []) : [c]));
/** One copy turned foil, or not */
export const foiled = (cards: BrewCard[], which: BrewCard) => merged([...without(cards, which), (({ foil, ...c }) => ({ ...c, qty: 1, ...(foil ? {} : { foil: true }) }))(which)]);

/** What a card counts as when sorting a pool: one color, several, none, or a land */
export type Shade = (typeof COLORS)[number] | "M" | "C" | "L";
export const SHADES: [Shade, string][] = [...COLORS.map((c): [Shade, string] => [c, WORDS[c]]), ["M", "Multicolor"], ["C", "Colorless"], ["L", "Lands"]];
export function shadeOf(c: BrewCard): Shade {
  if (isLand(c)) return "L";
  // A cost that can be paid with either color is still that of a card of both
  const own = c.cost ? COLORS.filter(x => c.cost!.includes(x)) : COLORS.filter(x => c.ci.includes(x));
  return own.length > 1 ? "M" : own[0] ?? "C";
}
const order = (a: BrewCard, b: BrewCard) => a.cmc - b.cmc || a.name.localeCompare(b.name);
/** The pool by color, each from cheap to dear. `only`: nothing but cards these colors can cast. */
export const byShade = (cards: BrewCard[], only: string[] = []): { shade: Shade; label: string; cards: BrewCard[]; count: number }[] =>
  SHADES.flatMap(([shade, label]) => {
    const l = cards.filter(c => c.board === "sideboard" && shadeOf(c) === shade && castable(c, only)).sort(order);
    return l.length ? [{ shade, label, cards: l, count: count(l) }] : [];
  });
/** One line of a list to build the deck from in paper: every copy of a card together, whatever its printing or finish */
export interface Line { name: string; qty: number; cost?: string; cmc: number }
export function linesOf(cards: BrewCard[]): Line[] {
  const by = new Map<string, Line>();
  for (const c of cards) { const name = c.name.split(" // ")[0], had = by.get(name); if (had) had.qty += c.qty; else by.set(name, { name, qty: c.qty, cmc: c.cmc, ...(c.cost ? { cost: c.cost } : {}) }); }
  return [...by.values()].sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name));
}
/** A deck by color, each from cheap to dear, with the lands last and the basics after the others */
export const deckLines = (cards: BrewCard[], basics: Basics): { shade: Shade; label: string; count: number; lines: Line[] }[] =>
  SHADES.flatMap(([shade, label]) => {
    const names = new Set<string>(Object.values(BASIC_OF)), lines = linesOf(cards.filter(c => shadeOf(c) === shade));
    if (shade === "L") { for (const c of COLORS) if (basics[c]) { const had = lines.find(l => l.name === BASIC_OF[c]); if (had) had.qty += basics[c]!; else lines.push({ name: BASIC_OF[c], qty: basics[c]!, cmc: 0 }); } lines.sort((a, b) => Number(names.has(a.name)) - Number(names.has(b.name))); }
    return lines.length ? [{ shade, label, count: lines.reduce((n, l) => n + l.qty, 0), lines }] : [];
  });
const front = (c: BrewCard) => c.name.split(" // ")[0];
/** Everything opened, as the same kind of list: each card once, with how many of its copies are in the deck. `only` as above. */
export const poolLines = (cards: BrewCard[], only: string[] = []): { shade: Shade; label: string; count: number; main: number; lines: (Line & { main: number })[] }[] =>
  SHADES.flatMap(([shade, label]) => {
    const own = cards.filter(c => shadeOf(c) === shade && castable(c, only)), lines = linesOf(own).map(l => ({ ...l, main: count(own.filter(c => front(c) === l.name), "main") }));
    return lines.length ? [{ shade, label, count: count(own), main: count(own, "main"), lines }] : [];
  });
/** One more copy of a card into the deck. Once all of them are in, all of them come out. */
export function turn(cards: BrewCard[], name: string): BrewCard[] {
  const next = cards.find(c => c.board === "sideboard" && front(c) === name);
  return next ? move(cards, next) : merged(cards.map(c => (front(c) === name ? { ...c, board: "sideboard" as const } : c)));
}
/**
 * A scan of just the deck. Each card comes out of the pool into the deck; one the pool doesn't have yet is new to
 * both, so the deck and the leftovers can be scanned in either order. Basics the pool doesn't have are from the land
 * box. `others`: what was in the deck before and isn't in the scan.
 */
export function intoDeck(p: Pick<Pool, "cards" | "basics">, scanned: BrewCard[]): { cards: BrewCard[]; basics: Basics; moved: number; fresh: number; land: number; others: BrewCard[] } {
  let cards = p.cards, moved = 0, fresh = 0, land = 0; const basics = { ...p.basics }, want = Map.groupBy(scanned, front);
  for (const [name, l] of want) {
    const basic = COLORS.find(c => BASIC_OF[c] === name); let need = count(l) - count(cards.filter(c => front(c) === name), "main") - (basic ? basics[basic] ?? 0 : 0);
    // The very printing that was scanned first, then any of that name
    const take = (is: (c: BrewCard) => boolean, most: number) => { for (let n = Math.min(most, need); n > 0; n--) { const next = cards.find(c => c.board === "sideboard" && is(c)); if (!next) return; cards = move(cards, next); need--; moved++; } };
    for (const c of l) take(x => like(x, c), c.qty);
    take(x => front(x) === name, need);
    if (need > 0 && basic) { basics[basic] = (basics[basic] ?? 0) + need; land += need; }
    else for (const c of l) { const q = Math.min(need, c.qty); if (q > 0) { cards = merged([...cards, { ...c, board: "main", qty: q }]); need -= q; fresh += q; } }
  }
  return { cards, basics, moved, fresh, land, others: p.cards.filter(c => c.board === "main" && !want.has(front(c))) };
}
/** These out of the deck again, every copy */
export const outOfDeck = (cards: BrewCard[], which: BrewCard[]) => merged(cards.map(c => (c.board === "main" && which.some(w => like(w, c)) ? { ...c, board: "sideboard" as const } : c)));
/** Whether these colors can pay for it. Costs with a choice need only one side of it. */
export function castable(c: Pick<BrewCard, "type" | "ci" | "cost">, only: string[]): boolean {
  if (!only.length) return true;
  if (isLand(c)) return [...c.ci].every(x => only.includes(x));
  const needs = (c.cost ?? "").split(" // ")[0].match(/\{[^}]+\}/g) ?? [];
  return needs.every(s => { const l = COLORS.filter(x => s.includes(x)); return !l.length || l.some(x => only.includes(x)) || /2|P/.test(s); });
}
export const deckByCost = (cards: BrewCard[]) => byCost(cards.filter(c => c.board === "main"));

/** The colored symbols of these cards, each with the colors that pay for it. One that either of two colors can pay asks for no color the deck doesn't need anyway. */
function symbolsOf(cards: BrewCard[], only?: string[]): { c: BrewCard; l: string[] }[] {
  const all = cards.flatMap(c => ((c.cost ?? "").match(/\{[^}]+\}/g) ?? []).map(s => ({ c, l: COLORS.filter(x => s.includes(x)) as string[] }))).filter(x => x.l.length);
  const own = new Set<string>(only ?? all.flatMap(x => (x.l.length === 1 ? x.l : [])));
  return all.map(x => { const mine = x.l.filter(y => own.has(y)); return { c: x.c, l: mine.length ? mine : only ? [] : x.l }; });
}

/** Basics to fill the deck up to 40, shared out by the mana symbols in it. At least 17 lands unless the deck is already fuller. `only`: the deck's colors, if they're known. */
export function suggestBasics(cards: BrewCard[], size = DECK_SIZE, only?: string[]): Basics {
  const main = cards.filter(c => c.board === "main"), need = Math.max(0, size - count(main)), pips: Record<string, number> = {};
  for (const { c, l } of symbolsOf(main, only)) { for (const x of l) pips[x] = (pips[x] ?? 0) + c.qty / l.length; }
  const used = COLORS.filter(c => pips[c]), all = used.reduce((n, c) => n + pips[c], 0);
  if (!need || !all) return {};
  const share = used.map(c => ({ c, exact: (need * pips[c]) / all })), out: Basics = {};
  for (const s of share) out[s.c] = Math.floor(s.exact);
  // The largest leftovers get the lands that are left, and a splash gets at least one
  let left = need - basicsIn(out);
  for (const s of share.sort((a, b) => b.exact % 1 - a.exact % 1)) if (left > 0) { out[s.c]!++; left--; }
  for (const c of used) if (!out[c] && need >= used.length) { const most = used.reduce((a, b) => (out[a]! >= out[b]! ? a : b)); out[most]!--; out[c] = 1; }
  return out;
}

/** The deck as the rest of the site has decks. `lands`: a printing of each basic, to show it. */
export const deckOf = (p: Pool, lands: Partial<Record<keyof typeof BASIC_OF, Card>> = {}): Deck => ({
  id: `pool-${p.id}`, name: p.deck || p.name, format: "Limited", thumbnail: "", createdAt: p.made,
  cards: [...p.cards, ...COLORS.flatMap(c => (p.basics[c] ? [lands[c] ? brewCard(lands[c]!, { qty: p.basics[c] }) : { qty: p.basics[c]!, name: BASIC_OF[c], board: "main" as const, type: `Basic Land — ${BASIC_OF[c]}`, cmc: 0 }] : []))],
} as unknown as Deck);

/** Matches won, lost and drawn */
export function record(rounds: Round[]): { won: number; lost: number; drawn: number } {
  const r = { won: 0, lost: 0, drawn: 0 };
  for (const x of rounds) if (x.won + x.lost + x.drawn) r[x.won > x.lost ? "won" : x.won < x.lost ? "lost" : "drawn"]++;
  return r;
}
/** As players say it: 3-1, or 3-1-1 with a draw */
export const recordText = (rounds: Round[]) => { const r = record(rounds); return `${r.won}-${r.lost}${r.drawn ? `-${r.drawn}` : ""}`; };
/** The colors of the deck, the most used first. A color with three cards or fewer comes with a small letter, as a splash does. */
export function colorsOf(cards: BrewCard[]): string {
  const n: Record<string, number> = {};
  const seen = new Map<BrewCard, Set<string>>();
  for (const { c, l } of symbolsOf(cards.filter(c => c.board === "main" && !isLand(c)))) { const s = seen.get(c) ?? new Set(); for (const x of l) s.add(x); seen.set(c, s); }
  for (const [c, s] of seen) for (const x of s) n[x] = (n[x] ?? 0) + c.qty;
  const l = COLORS.filter(c => n[c]).sort((a, b) => n[b] - n[a]);
  return l.map(c => (n[c] <= 3 && l.length > 2 ? c.toLowerCase() : c)).join("");
}

/** What the scanner and the photo hand over, before Scryfall is asked about the cards */
export interface Opened { id: string; foil?: boolean; qty: number }
export const poolCards = (opened: Opened[], known: Map<string, Card>): { cards: BrewCard[]; lost: number } => {
  const cards = opened.flatMap(o => { const c = known.get(o.id); return c ? [{ ...brewCard(c, { qty: o.qty, foil: o.foil, board: "sideboard" }), tags: undefined }] : []; });
  return { cards: cards.map(c => { const k = { ...c }; delete k.tags; return k; }), lost: opened.reduce((n, o) => n + (known.has(o.id) ? 0 : o.qty), 0) };
};
/** What each card cost when they cost `total` together, by printing and finish: in proportion to what they're worth today */
export function costsOf(cards: BrewCard[], total: number, priceOf: (c: BrewCard) => number | null | undefined): Map<string, number> {
  const l = [...Map.groupBy(cards, costKey).values()], each = shareCost(l.map(g => ({ q: count(g), value: priceOf(g[0]) ?? null })), total);
  return new Map(l.map((g, i) => [costKey(g[0]), each[i]]));
}
export const costKey = (c: Pick<BrewCard, "printing" | "foil">) => `${c.printing}|${c.foil ? 1 : 0}`;
/** The pool as the collection keeps cards. Basics from the land box aren't in it. */
export const forCollection = (cards: BrewCard[], known: Map<string, Card>, today: string, priceOf: (c: BrewCard) => number | null | undefined): CollectionCard[] => {
  const out = new Map<string, CollectionCard>();
  for (const c of cards) {
    const k = known.get(c.printing); if (!k) continue;
    const key = `${c.printing}|${c.foil ? 1 : 0}`, had = out.get(key), p = priceOf(c);
    if (had) { had.q += c.qty; continue; }
    out.set(key, { n: c.name, s: k.set, sn: k.set_name, cn: k.collector_number, r: k.rarity === "mythic" ? "M" : k.rarity === "special" ? "S" : k.rarity === "bonus" ? "B" : k.rarity[0].toUpperCase(), q: c.qty, id: c.printing, a: today, ...(c.foil ? { f: "foil" as const } : {}), ...(p ? { p } : {}) } as CollectionCard);
  }
  return [...out.values()];
};
