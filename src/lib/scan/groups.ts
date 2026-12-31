// Scan groups: cards scanned together, with what they cost all together. One can be put away and
// carried on with later (users/{uid}/scanGroups), and what it cost is shared out over its cards. What a
// group cost and what was in it is noted too (users/{uid}/costGroups), to see how it did since.

import type { CollectionBinder, CollectionCard, CollectionOp } from "@/lib/collection";
import { rowKey } from "@/lib/collection";

export interface GroupInfo {
  /** Set once it has been put away */
  id?: string;
  name: string;
  /** As typed */
  cost: string;
}
export const NO_GROUP: GroupInfo = { name: "", cost: "" };

/** A group that was put away, with its scans */
export interface SavedGroup<T> { id: string; name: string; cost: string; /** When it was put away (ISO) */ at: string; count: number; tray: T[] }

export interface ToShare {
  q: number;
  /** What one is worth today; null when that isn't known */
  value: number | null;
  /** What one cost, when that was filled in by hand: it is left as it is */
  paid?: number;
}

/**
 * What each copy cost, when they cost `total` together: in proportion to what they are worth today, so
 * every card has gained or lost the same share. In dollars, adding up to the total to within a few cents
 * (rows of several copies can't always be split to the cent).
 */
export function shareCost(cards: ToShare[], total: number): number[] {
  const known = cards.reduce((n, c) => n + (c.paid ?? 0) * c.q, 0), cents = Math.max(0, Math.round((total - known) * 100));
  const weight = cards.map(c => (c.paid !== undefined ? 0 : Math.max(c.value ?? 0, 0.01))), sum = cards.reduce((n, c, i) => n + weight[i] * c.q, 0);
  const exact = weight.map(w => (sum ? (cents * w) / sum : 0)), each = exact.map(Math.floor);
  let left = cents - cards.reduce((n, c, i) => n + each[i] * c.q, 0);
  for (const i of cards.map((_, k) => k).filter(k => weight[k] > 0).sort((a, b) => (exact[b] - each[b]) - (exact[a] - each[a]))) if (cards[i].q <= left) { each[i]++; left -= cards[i].q; }
  return cards.map((c, i) => c.paid ?? each[i] / 100);
}

/** Cards added to one binder on one day */
export interface AddedDay { key: string; on: string; from: string; binder: string; cards: CollectionCard[]; count: number; paid: number; /** The sets most of them are from */ sets: string[] }

/** The last days cards were added, newest first */
export function addedDays(binders: CollectionBinder[], most = 20): AddedDay[] {
  const days = new Map<string, AddedDay>();
  for (const b of binders) if (b.kind !== "list") for (const c of b.cards) {
    if (c.proxy || !c.a) continue;
    const key = `${c.a}|${b.id}`, d = days.get(key) ?? { key, on: c.a, from: b.id, binder: b.binder, cards: [], count: 0, paid: 0, sets: [] };
    d.cards.push(c); d.count += c.q; d.paid += (c.p ?? 0) * c.q;
    days.set(key, d);
  }
  return [...days.values()].sort((a, b) => b.on.localeCompare(a.on) || b.count - a.count).slice(0, most).map(d => {
    const n = new Map<string, number>();
    for (const c of d.cards) n.set(c.sn, (n.get(c.sn) ?? 0) + c.q);
    return { ...d, sets: [...n].sort((a, b) => b[1] - a[1]).map(([name]) => name) };
  });
}

/** What each of a day's cards cost, when they cost `total` together */
export const shareDay = (day: AddedDay, total: number, value: (c: CollectionCard) => number | null): number[] => shareCost(day.cards.map(c => ({ q: c.q, value: value(c) })), total);

/** The changes that write those down */
export function costOps(day: AddedDay, each: number[]): CollectionOp[] {
  const by = new Map<number, CollectionCard[]>();
  day.cards.forEach((c, i) => { if (c.p !== each[i]) by.set(each[i], [...(by.get(each[i]) ?? []), c]); });
  return [...by].map(([p, cards]) => ({ op: "change", picks: cards.map(c => ({ from: day.from, key: rowKey(c), q: c.q })), set: { p } }));
}

// --- How a group did ---

/** A card as it was in the group, and what its copy cost (its share) */
export type GroupCard = Pick<CollectionCard, "id" | "n" | "q" | "f" | "p" | "proxy">;
/** Cards that cost an amount together. What was in it stays as it was, whatever happens to the cards. */
export interface CostGroup { id: string; name: string; cost: number; /** The day they came in, YYYY-MM-DD */ on: string; /** The binder they went to */ to: string; /** When it was noted (ISO) */ at: string; count: number; cards: GroupCard[] }

export const costGroup = (g: Omit<CostGroup, "at" | "count" | "cards">, cards: CollectionCard[]): CostGroup => ({
  ...g, at: new Date().toISOString(), count: cards.reduce((n, c) => n + c.q, 0),
  cards: cards.map(({ id, n, q, f, p, proxy }) => ({ id, n, q, ...(f ? { f } : {}), ...(p === undefined ? {} : { p }), ...(proxy ? { proxy } : {}) })),
});

export interface GroupResult { worth: number; gain: number; /** Copies without a price today; they count as nothing */ unpriced: number; /** Worth the most first */ cards: (GroupCard & { worth: number | null })[] }
/** What a group is worth at today's prices, against what it cost */
export function groupResult(g: CostGroup, value: (c: GroupCard) => number | null): GroupResult {
  const cards = g.cards.map(c => ({ ...c, worth: value(c) })), worth = cards.reduce((n, c) => n + (c.worth ?? 0) * c.q, 0);
  return { worth, gain: worth - g.cost, unpriced: cards.reduce((n, c) => n + (c.worth === null ? c.q : 0), 0), cards: cards.sort((a, b) => (b.worth ?? 0) * b.q - (a.worth ?? 0) * a.q) };
}
