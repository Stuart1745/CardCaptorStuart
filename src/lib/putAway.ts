// Putting cards away: which binder each one goes in, and which might be worth trading.
//
// Every set has a home: the binder its cards are already in. That is read from the binders themselves,
// so there is nothing to set up. The owner can choose another home for a set, and that is remembered.

import type { SpareRules } from "@/lib/spares";
import { isList, newBinderId, rowKey, type CollectionBinder, type CollectionCard, type CollectionOp } from "@/lib/collection";

/** Name, the set it was made for ("The Hobbit" for "The Hobbit Tokens"), and its symbol */
export interface SetFact { n: string; p?: string; i?: string }
export type SetFacts = Record<string, SetFact>;

/** What the owner chose. Kept in users/{uid}/settings/putaway. */
export interface PutAwayRules {
  /** Set code to binder ID, where that isn't what the binders say */
  homes: Record<string, string>;
  /** A card may be worth trading with more copies than this, each worth at least `over` dollars */
  keep: number; over: number;
  /** The trade binder's ID */
  trade?: string;
  staples?: StapleRules;
  spares?: SpareRules;
}
/** Commander staples (lib/staples.ts) */
export interface StapleRules { /** How many of the list count as staples */ top: number; /** Oracle IDs of the ones the owner doesn't want */ hide: string[]; /** Their binder's ID */ binder?: string; /** Cycles that count as staples too (lib/staples.ts), by key */ cycles?: string[] }
export const START_RULES: PutAwayRules = { homes: {}, keep: 1, over: 2 };

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Binders that cards only wait in */
export const isPile = (b: Pick<CollectionBinder, "binder" | "kind">) => b.kind === "binder" && /unsorted|to sort|^scanned$/i.test(b.binder);
const named = (b: Pick<CollectionBinder, "binder">) => /\btrad(e|es|ing)\b/i.test(b.binder);
export const tradeBinder = (binders: CollectionBinder[], rules: PutAwayRules) =>
  binders.find(b => b.id === rules.trade && !isList(b)) ?? binders.find(b => b.kind === "binder" && named(b));

export const stapleBinder = (binders: CollectionBinder[], r: Pick<StapleRules, "binder"> | undefined) =>
  binders.find(b => b.id === r?.binder && b.kind === "binder") ?? binders.find(b => b.kind === "binder" && /\bstaples?\b/i.test(b.binder));

/** A set, the one it was made for, and so on up */
export function family(set: string, sets: SetFacts): string[] {
  const out: string[] = [];
  for (let s: string | undefined = set; s && !out.includes(s); s = sets[s]?.p) out.push(s);
  return out;
}

const counts = (b: Pick<CollectionBinder, "cards">) => {
  const n = new Map<string, number>();
  for (const c of b.cards) n.set(c.s, (n.get(c.s) ?? 0) + c.q);
  return n;
};
/** The set at least half of a binder is from */
export function mainSet(b: Pick<CollectionBinder, "cards">): string | undefined {
  const n = [...counts(b)].sort((x, y) => y[1] - x[1]), all = n.reduce((t, [, q]) => t + q, 0);
  return n.length && n[0][1] * 2 >= all ? n[0][0] : undefined;
}

/**
 * Which binder a set's cards go in: the one the owner chose, else the one named after the set or mostly
 * made of it, then the same for the set it was made for (tokens, commander decks and bonus sheets go with
 * their set), else the one that already holds most of its cards. Undefined when no binder is right.
 */
export function homes(binders: CollectionBinder[], sets: SetFacts, rules: PutAwayRules, from: string[] = []): (set: string, setName?: string) => string | undefined {
  const trade = tradeBinder(binders, rules)?.id, staples = stapleBinder(binders, rules.staples)?.id;
  const shelf = binders.filter(b => b.kind === "binder" && b.id !== trade && b.id !== staples && !isPile(b) && !from.includes(b.id)).map(b => ({ b, name: plain(b.binder), n: counts(b), main: mainSet(b) }));
  const chosen = (s: string) => { const id = rules.homes[s]; return id && !from.includes(id) && binders.some(b => b.id === id && !isList(b)) ? id : undefined; };
  const of = (s: string, name?: string) => {
    const full = sets[s]?.n ?? name;
    return shelf.find(x => full && x.name === plain(full))?.b.id ?? shelf.filter(x => x.main === s).sort((x, y) => y.n.get(s)! - x.n.get(s)!)[0]?.b.id;
  };
  const known = new Map<string, string | undefined>();
  const find = (set: string, name?: string) => {
    for (const s of family(set, sets)) { const id = chosen(s) ?? of(s, s === set ? name : undefined); if (id) return id; }
    // A few strays say nothing about where a set belongs
    const held = shelf.map(x => ({ id: x.b.id, q: x.n.get(set) ?? 0 })).sort((x, y) => y.q - x.q), all = held.reduce((t, h) => t + h.q, 0);
    return held.length && held[0].q >= 3 && held[0].q >= all * 0.6 ? held[0].id : undefined;
  };
  return (set, name) => { if (!known.has(set)) known.set(set, find(set, name)); return known.get(set); };
}

/** What to call a new binder for a set: the set it was made for */
export const newHomeName = (set: string, setName: string, sets: SetFacts) => { const top = family(set, sets).at(-1)!; return (sets[top]?.n ?? setName ?? set.toUpperCase()).slice(0, 80).trim() || set.toUpperCase(); };

/** A row waiting to be put away */
export type PileRow = CollectionCard & { from: string; rk: string; key: string };
export const rowsOf = (b: CollectionBinder): PileRow[] => b.cards.map(c => { const rk = rowKey(c); return { ...c, from: b.id, rk, key: `${b.id}/${rk}` }; });

/**
 * Copies that could be traded: more than the owner keeps of that card, in any printing and any binder or
 * deck, and worth enough. Only ever a suggestion. Dearest first; by row, how many copies.
 */
export function maybeTrade(rows: PileRow[], binders: CollectionBinder[], rules: PutAwayRules, price: (c: CollectionCard) => number | null): { row: PileRow; q: number }[] {
  const own = new Map<string, number>(), traded = tradeBinder(binders, rules)?.id;
  for (const b of binders) if (!isList(b) && b.id !== traded) for (const c of b.cards) if (!c.proxy) own.set(c.n, (own.get(c.n) ?? 0) + c.q);
  return rows.filter(c => !c.proxy && (price(c) ?? 0) >= Math.max(rules.over, 0.01)).sort((a, b) => price(b)! - price(a)!).flatMap(row => {
    const have = own.get(row.n) ?? 0, q = Math.min(row.q, have - rules.keep);
    if (q <= 0) return [];
    own.set(row.n, have - q);
    return [{ row, q }];
  });
}

/** Where cards go: a binder that is there (`id`), or one still to be made */
export interface Dest { id?: string; name: string; kind?: string }
export interface Pile { key: string; to: Dest; cards: PileRow[]; /** Cards picked out for trade or for the staples binder, or the ones that go with their set */ why: "trade" | "staples" | "set" }
export const destKey = (d: Dest) => d.id ?? `new:${plain(d.name)}`;

/** Copies of some rows, by row, that go somewhere else than with their set */
export interface Picked { why: "trade" | "staples"; to: Dest; q: Record<string, number> }
/** The cards by where they go: what was picked out first, then the biggest pile */
export function pilesOf(rows: PileRow[], to: (c: PileRow) => Dest, picked: Picked[]): Pile[] {
  const piles = new Map<string, Pile>();
  const put = (d: Dest, row: PileRow, q: number, why: Pile["why"]) => {
    if (q <= 0) return;
    // A pile of its own even when the owner sends a whole set to the same binder
    const key = `${why}/${destKey(d)}`, p = piles.get(key) ?? { key, to: d, cards: [], why };
    p.cards.push({ ...row, q });
    piles.set(key, p);
  };
  for (const row of rows) {
    let left = row.q;
    for (const p of picked) { const q = Math.min(left, p.q[row.key] ?? 0); put(p.to, row, q, p.why); left -= q; }
    put(to(row), row, left, "set");
  }
  const rank = { trade: 0, staples: 1, set: 2 }, size = (p: Pile) => p.cards.reduce((n, c) => n + c.q, 0);
  return [...piles.values()].sort((a, b) => rank[a.why] - rank[b.why] || size(b) - size(a) || a.to.name.localeCompare(b.to.name));
}

/** The changes that put piles away, making binders that aren't there yet */
export function putAwayOps(piles: Pile[], binders: CollectionBinder[]): CollectionOp[] {
  const ids = binders.map(b => b.id), made = new Map<string, string>();
  return piles.flatMap((p): CollectionOp[] => {
    const there = p.to.id ?? made.get(destKey(p.to)), id = there ?? newBinderId(p.to.name, ids);
    if (!there) { ids.push(id); made.set(destKey(p.to), id); }
    return [...(there ? [] : [{ op: "create" as const, id, name: p.to.name }]), { op: "move", to: id, picks: p.cards.map(c => ({ from: c.from, key: c.rk, q: c.q })) }];
  });
}

const RARITY = ["M", "R", "S", "B", "U", "C"], COLOR = ["W", "U", "B", "R", "G", "M", "C"];
export const FILE_ORDERS = { number: "Set number", color: "Color", name: "Name", rarity: "Rarity" } as const;
export type FileOrder = keyof typeof FILE_ORDERS;
/** The order cards are filed in, within a set. `colors`: a printing's colors, as in "WU". */
export function fileOrder(order: FileOrder, colors: (id: string) => string | undefined): (a: CollectionCard, b: CollectionCard) => number {
  const number = (a: CollectionCard, b: CollectionCard) => a.cn.localeCompare(b.cn, "en", { numeric: true }) || a.n.localeCompare(b.n);
  const color = (c: CollectionCard) => { const s = colors(c.id) ?? ""; return COLOR.indexOf(s.length > 1 ? "M" : s || "C"); }, rare = (c: CollectionCard) => { const i = RARITY.indexOf(c.r); return i < 0 ? 99 : i; };
  return (a, b) => (order === "name" ? a.n.localeCompare(b.n) : order === "color" ? color(a) - color(b) : order === "rarity" ? rare(a) - rare(b) : 0) || number(a, b);
}
