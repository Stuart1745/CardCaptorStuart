// Box results: the cards that came out of opened packs, what they are worth, and how that compares with
// what the packs cost and with an average pack. Kept in users/{uid}/openings, one document per time packs
// were opened, apart from the collection: selling a card later doesn't change what the box gave.

import type { CollectionBinder, CollectionCard } from "@/lib/collection";

/** Cards under this price rarely sell on their own, so a pack's worth leaves them out. */
export const BULK_FLOOR = 1;

export interface Pull {
  /** Scryfall ID, name, set code, collector number and rarity, as in the collection */
  id: string; n: string; s: string; cn: string; r: string; q: number; f?: "foil" | "etched";
  /** What one was worth the day it was recorded */
  each?: number;
}
export interface Opening {
  id: string; boxId: string;
  /** The day the packs were opened, YYYY-MM-DD */
  on: string;
  /** When it was recorded (ISO) */
  at: string;
  packs: number;
  /** What these packs cost, when it isn't this box's price */
  paid?: number;
  /** Packs taken off the box's count for it, to put back if it is removed */
  took: number;
  cards: Pull[];
  /** Days of the collection the cards were taken from (`dayKey`), when they weren't scanned for this */
  days?: string[];
}
/** As it is stored: the cards as one string, so a whole box stays a small document */
export type OpeningDoc = Omit<Opening, "id" | "cards"> & { cards: string };
export const toDoc = (o: Opening): OpeningDoc => JSON.parse(JSON.stringify({ ...o, id: undefined, cards: JSON.stringify(o.cards) }));
export const fromDoc = (id: string, d: OpeningDoc): Opening => ({ ...d, id, cards: JSON.parse(d.cards) as Pull[] });

export const pullOf = (c: CollectionCard, each: number | null): Pull => ({ id: c.id, n: c.n, s: c.s, cn: c.cn, r: c.r, q: c.q, ...(c.f ? { f: c.f } : {}), ...(each === null ? {} : { each }) });

export interface Worth {
  cards: number;
  /** Cards worth BULK_FLOOR or more, like the expected value of a pack */
  worth: number;
  /** The same cards at the prices of the day they were recorded */
  then: number;
  /** Every card, bulk included */
  all: number;
  /** Cards with no price at all */
  unpriced: number;
  /** The cards that count, dearest first; copies of the same thing together */
  best: (Pull & { now: number })[];
}
export function worthOf(openings: Pick<Opening, "cards">[], priceNow: (c: Pull) => number | null): Worth {
  const w: Worth = { cards: 0, worth: 0, then: 0, all: 0, unpriced: 0, best: [] }, best = new Map<string, Pull & { now: number }>();
  for (const c of openings.flatMap(o => o.cards)) {
    // Without a price today, the last one known
    const now = priceNow(c) ?? c.each ?? null;
    w.cards += c.q;
    if ((c.each ?? now ?? 0) >= BULK_FLOOR) w.then += (c.each ?? now)! * c.q;
    if (now === null) { w.unpriced += c.q; continue; }
    w.all += now * c.q;
    if (now < BULK_FLOOR) continue;
    w.worth += now * c.q;
    const key = `${c.id}/${c.f ?? ""}`, had = best.get(key);
    best.set(key, had ? { ...had, q: had.q + c.q } : { ...c, now });
  }
  w.best = [...best.values()].sort((a, b) => b.now - a.now || a.n.localeCompare(b.n));
  return w;
}

export interface Cost {
  /** What the packs cost together; null when nothing is known about it */
  cost: number | null;
  /** Some of it is today's sealed price, because what was paid isn't filled in */
  sealed: boolean;
}
/** What opened packs cost: what was typed for them, or their share of the box. */
export function costOf(openings: Pick<Opening, "packs" | "paid">[], box: { total: number; cost?: number; market?: number | null }): Cost {
  const share = (price?: number | null) => (price && box.total > 0 ? price / box.total : null), paid = share(box.cost), market = share(box.market);
  let cost = 0, sealed = false;
  for (const o of openings) {
    if (o.paid !== undefined) { cost += o.paid; continue; }
    const each = paid ?? market;
    if (each === null) return { cost: null, sealed: false };
    if (paid === null) sealed = true;
    cost += each * o.packs;
  }
  return { cost, sealed };
}

export const packsOf = (openings: Pick<Opening, "packs">[]) => openings.reduce((n, o) => n + o.packs, 0);
export const newestOpening = (openings: Opening[]) => [...openings].sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at));

/** Packs to take off the box now: as many as it has, at most. `took` is what was taken for this opening before. */
export const takeOff = (packs: number, remaining: number, took = 0) => Math.max(0, Math.min(packs, remaining + took));

/** What is wrong with what was filled in, or null. */
export function openingProblem(o: { packs: number; on: string; cards: number }, today: string): string | null {
  if (!o.cards) return "Scan or add the cards first.";
  if (!Number.isInteger(o.packs) || o.packs < 1 || o.packs > 2000) return "Type how many packs these cards came from.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.on) || o.on > today) return "Pick the day the packs were opened.";
  return null;
}
/** More cards than the packs can hold: the pack count is probably too low. */
export const tooMany = (cards: number, packs: number, perPack?: number) => !!perPack && packs > 0 && cards > Math.ceil(perPack * 1.15 * packs);

/** The binder most of a set's cards are in: where new ones most likely belong. */
export function homeOf(binders: CollectionBinder[], set: string): string | undefined {
  let best: string | undefined, most = 0;
  for (const b of binders) if (b.kind === "binder") {
    const n = b.cards.reduce((k, c) => k + (c.s === set ? c.q : 0), 0);
    if (n > most) { most = n; best = b.id; }
  }
  return best;
}

export interface Day { key: string; on: string; binder: string; cards: CollectionCard[]; count: number; /** Rares and mythics: they are often added on another day than the rest */ rares: number }
export const dayKey = (binder: string, on: string) => `${binder}|${on}`;
/** A set's cards already in the collection, by the day they were added and the binder they are in, newest first. Bonus cards (`along`) count on days the set itself came in. */
export function daysOf(binders: CollectionBinder[], set: string, along: string[] = []): Day[] {
  const days = new Map<string, Day>(), sets = new Set([set, ...along]);
  for (const b of binders) if (b.kind !== "list") for (const c of b.cards) {
    if (!sets.has(c.s) || c.proxy) continue;
    const key = dayKey(b.id, c.a), d = days.get(key) ?? { key, on: c.a, binder: b.binder, cards: [], count: 0, rares: 0 };
    d.cards.push(c); d.count += c.q; if (c.r === "R" || c.r === "M") d.rares += c.q;
    days.set(key, d);
  }
  return [...days.values()].filter(d => d.cards.some(c => c.s === set)).sort((a, b) => b.on.localeCompare(a.on) || b.count - a.count);
}
